# Architecture

## Layout

```
backend/prescript/
  config.py          settings from .env; all paths anchored to the project root
  pipeline/          domain logic carried over from the original scripts — storage-agnostic
    extraction.py      LLM reads a case sheet → PrescriptionSummary
    history.py         visit grouping + the combined treatment-history PDF
    messages.py        email / calendar bodies
    notify.py          calendar event + multi-channel notification, pharmacy request
    text.py            date/name helpers (OCR name normalisation, filename dates)
  integrations/      notifiers (Gmail, Outlook, Slack, Teams, WhatsApp, SMS) + Google APIs
    dispatch.py        the single exit point for messages — email on/off + redirect live here
  db/                SQLAlchemy models (SQLite by default; PRESCRIPT_DATABASE_URL for Postgres/Supabase —
                       init_db also enables RLS on every table so Supabase's REST API can't read them)
  messaging/         WhatsApp with patients: templates, reminders, the bot, the inbox (see below)
  services/          use-cases joining DB + pipeline: documents, appointments, pharmacy, matching
  api/               FastAPI: deps.py (auth + role scoping), schemas, serializers, routes/
  cli.py, seed.py    `prescript …` commands, setup/import/demo data
frontend/src/
  app/               shell: routes (App.tsx), sidebar config (navigation.ts), layout, quick actions
  components/        ui/ primitives (Button, Card, Modal…) + domain.tsx (badges, stat tiles, pickers)
  features/<area>/   one folder per area: dashboard, appointments, patients, documents, doctors, clinic, admin
  lib/               api client, auth, types (mirror api/serializers.py), react-query hooks, formatters
tools/download_blobs.py   unrelated Azure blob backup utility (not part of the app)
legacy/                   the original scripts, kept for reference
```

## Data model

`Clinic` (name, timezone, slot length, pharmacy contact) owns everything below. `Patient` (MRN from prescriptions) · `Doctor` (+ OCR name aliases) · `User` (every login
has the whole clinic; role is `doctor` when linked to a Doctor, else `admin`) · `Visit` (one per case sheet: diagnosis, meds, summary, next-visit note) ·
`Document` (every image: prescription, extra page, pharmacy receipt; content-hashed) · `Appointment` ·
`PharmacyRequest` · `AuditEvent`. Statuses are strings validated in the API, so adding one needs no migration.

## User flows

**Prescription intake**
Upload (one sheet, or several pages of the same sheet) → background extraction → *Prescriptions* inbox
shows "Ready to review" → Review screen: image beside an editable form, patient/doctor pre-matched, warnings
for anything doubtful → **Confirm** creates the visit, optionally books the follow-up (with notifications)
and sends medicines to the pharmacy → lands on the patient's timeline. If extraction fails or isn't
configured, the same screen is filled by hand.

**Scheduling**
Appointments → Week (days × time) or Day (doctors × time) or List → click an empty slot or *Add appointment*
→ pick patient/doctor/time → clash with the doctor's existing booking is flagged (can override) → invite +
notifications go out in the background → drawer to confirm, check in, reschedule, cancel or resend.

**Doctor's day**
Doctors land on the clinic's schedule (Day view; OPD hours 9 am–1 pm and 4–6 pm, the rest hatched) → Requests
panel: approve at the patient's preferred time, decline with a reason, or drag a request onto the grid to
approve it at that slot (booked appointments can be dragged to reschedule too) → drawer: Check in → Start
consultation → Complete → patient profile with the full cross-doctor history; set own availability
(Available / In session / Off). Anyone can file a request to another doctor from *Add appointment* with "Ask the doctor
to approve" (status `requested`, which holds no slot and sends nothing until approved).

**Patient profile**
Details and a 3D mouth (Bite / Teeth / Upper / Lower, FDI numbering) in the centre; the Scans card
lists all the patient's radiographs, and picking a tooth opens its own. Scans live in the `scans` table (the image is a `Document` of kind
`scan`): an intraoral X-ray lists the teeth it shows, an OPG shows every tooth. Below: timeline,
appointments, medications and documents tabs. *Add consultation* records a visit without a prescription photo:
treatment notes, teeth details and the day's scans (`ConsultationModal.tsx`). Teeth details, typed there, in *Edit visit*
or imported, are saved as `tooth_findings` and drive the tooth chart; for a visit without any, the chart is read from its
notes (`frontend/src/lib/teeth.ts`). The age comes from the birth date, or else from the age in the patient's notes
plus the years since (`age_on` in `services/patients.py`).

**Patient IDs**
A patient saved without an ID gets `<clinic's initials>_<6 random digits>`, e.g. `DC_482913`
(`db/patient_id.py`, on every flush). An ID that was typed or read off a prescription is kept.

**Bringing in a clinic's existing patients** (command line only, `services/patient_import.py`)
1. `prescript --clinic "Name" import-patients "<folder>"`: one subfolder per patient, holding the case sheet
   (PDF or photos) and X-rays. The AI reads each patient's files together and writes a draft to
   `data/imports/<folder>/<patient>.json`. Nothing is saved to the database.
2. Someone compares each draft with the paper, corrects it, and sets `"status": "ready"`. `check` lists what the
   record contradicts itself on. The AI misses marks now and then, so no draft is ready by itself.
3. The same command with `--load` saves the ready ones: patient, visits, tooth findings, X-rays and case sheet
   pages. It messages nobody, books nothing, and won't add a patient twice.

Naming an X-ray after its teeth (`36.jpeg`) files it there. The number on the paper record is kept in
`patient_paper_ids`, so later uploads and searches with it still find the patient.

**File storage**
With `PRESCRIPT_SUPABASE_URL` / `_SERVICE_KEY` / `PRESCRIPT_STORAGE_BUCKET` set, uploads go to a private
Supabase Storage bucket and the document's `stored_path` is `storage://<key>`; otherwise they stay under
`data/uploads`. `services.records.resolve_path` hides the difference (bucket files are cached under
`data/storage-cache` on first use), so the file route, extraction, pharmacy and PDF code read local paths
either way. Files are only ever served through `GET /api/documents/{id}/file`, after the access check.

**Admin housekeeping**
Doctors (profiles, contact for notifications, name variants, logins) · Users & access · Activity log ·
Settings (integration + email-mode status).

## Access rules

**Clinics are kept apart by the database session, not by each query** (`db/scope.py`). `current_user` ties the
request's session to the login's clinic; from then on every read, count, bulk update and delete is filtered to
that clinic and new rows are stamped with it. A session with no clinic set raises an error, so forgetting it
fails instead of leaking. Background jobs get an ID only, so they start with `open_record(db, Model, id)`, which
sets the clinic from the record. `all_clinics(db)` lifts the filter: only login and registration use it. Raw SQL
(`text(...)`) is **not** filtered. An email address is one login at one clinic.

An admin sees everything in their clinic. A doctor sees appointments booked with them, and any patient they've treated or
have booked — including that patient's full history across other doctors (the whole case travels together,
as the original emails did). Enforced server-side in `api/deps.py`; the UI only hides what the API refuses.

## Each clinic's own accounts

Gmail, Google Calendar and WhatsApp are connected per clinic under Clinic Profile (`services/connections.py`,
table `clinic_connections`). Google: a popup gives a one-time code, swapped for a refresh token. WhatsApp: the
clinic picks Twilio (Account SID, Auth Token, sender number; the default, since Meta declines many Indian cards) or
Meta's Cloud API (account ID, phone number ID, system user token). Both implement `integrations/whatsapp.py`.
Connecting submits the one general template. Once patient messaging is on, patients get its own templates instead (next section).
WhatsApp text to patients never holds a diagnosis or medicine (`short` in `send_to_recipient`). Tokens are encrypted with a key derived from
`PRESCRIPT_JWT_SECRET`, so changing that secret disconnects every clinic. `accounts_for(db)` gives the session
clinic's accounts, and everything in `integrations/` that sends takes them as an argument: there is no shared
fallback. Outlook, Slack, Teams and SMS are paused (`integrations/dispatch.py`) because they were shared.

## Patient messaging (WhatsApp)

Package `messaging/`, Twilio only. Turned on per clinic under Clinic Profile > Patient messaging, from the live `https`
app: its address becomes the number's webhook. The wording lives in `messaging/templates.json` (T1–T15, what the clinic
sends first) and `messaging/chat.py` (C1–C11, replies within 24 hours); both are explained in `docs/whatsapp/`.

- **Incoming:** `POST /api/webhooks/whatsapp/{connection_id}` checks Twilio's signature, stores the message and answers
  in the background (`worker.answer`). A chat is locked while one of its messages is handled, also across instances.
- **The bot** (`chat.py`) moves by buttons and lists: `on_<action>` for a tap, `answer_<step>` for a typed answer.
  `brain.py` uses the LLM only to understand typed text and to answer from the clinic's facts. It never books: the patient
  confirms a real free slot, checked again under a lock on the doctor, and that files a request (`status="requested"`,
  holding the time) for the clinic to accept under Requests. Accepting sends T3; declining tells the patient in the chat
  (`notices.declined`), or through the general template after 24 hours. Medical questions, two misunderstandings in a
  row and urgent words go to the clinic (`chat.mode = "staff"`), shown as waiting on the Messages page.
  Rescheduling in the chat files a request too (`svc.request_move`, linked by `notification_results["moves"]`): the
  visit stays booked until the clinic accepts, which cancels it in favour of the request. A clinic-side move or
  cancellation drops the pending request.
- **The web form** (`links.py`, `form.py`, `/f` in the frontend): where a booking or move starts, the bot sends a link
  instead of asking question by question. The code after the `#` is a `form_links` row, which names the chat, lasts 2 hours
  and works once. Submitting makes the same request the chat would, and the bot
  replies in the chat. "Answer here instead", or typing, carries on with the questions. The address comes from the webhook URL.
- **The bell** (`api/routes/notifications.py`) lists what patients did in the chat: requests, moves, "I'll be there",
  cancellations, running late. It reads `audit_events` rows without an actor; `notifications_seen` holds how far each login read.
- **Notices** (`notices.py`) return `sent`, `skipped (why)` or `error: why`, shown in the appointment drawer. Only patients with
  consent `granted` get them. A patient's STOP can only be undone by their START. None go out between 11 pm and 8 am.
- **Reminders:** a thread in each instance looks every 3 minutes (`worker.tick`). Every message claims a unique
  `dedupe_key` first, so several instances never send one twice. On by default only on Cloud Run; `PRESCRIPT_REMINDERS_ENABLED`
  overrides that. It needs a CPU that stays on between requests.
- **Staff replies** after 24 hours are held: template T15 tells the patient, and the text goes out once they tap.

## Adding a feature

1. Backend: model fields in `db/models.py` (a new table must inherit `ClinicOwned`), a route module in `api/routes/`, register it in `api/__init__.py`;
   use `require_role(...)` / `doctor_scope(...)` from `deps.py` for access.
2. Frontend: types in `lib/types.ts`, hooks in `lib/queries.ts`, a folder under `features/`, one `<Route>` in
   `app/App.tsx` and one entry in `app/navigation.ts`.
3. Build screens from `components/ui` and `components/domain` so they match the rest.

A limited role (e.g. reception, pharmacy) = add it to `ROLES` but not to `FULL_ACCESS` in `deps.py`, give routes
`require_role(...)`, and narrow `isAdmin` in the frontend's `lib/auth.tsx`.

## Not done yet

- Schema migrations (Alembic) — tables are created with `create_all`; a change to an
  existing table needs a SQL script in `deploy/sql/`, run on the live DB with
  `deploy/run_sql.py` before the deploy.
- Background jobs run in-process (FastAPI BackgroundTasks); move to a queue before running multiple workers.
- Backfill of null diagnoses (`process_visits.py --backfill-null-diagnoses`) has no UI yet.
