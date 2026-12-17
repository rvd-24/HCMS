import { format } from "date-fns";
import { AlertTriangle, BellRing } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { PatientPicker } from "@/components/domain";
import { DatePicker } from "@/components/ui/DatePicker";
import { DropDown } from "@/components/ui/DropDown";
import { Modal } from "@/components/ui/overlays";
import { Button, Field, Input, Notice, Toggle } from "@/components/ui/primitives";
import { ApiError } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { doctorName, toLocalIso } from "@/lib/format";
import { useBookAppointment, useDoctors, useSystemStatus } from "@/lib/queries";
import type { PatientBrief } from "@/lib/types";

export interface BookingPrefill {
  patient?: PatientBrief;
  doctorId?: string;
  date?: string;
  time?: string;
  reason?: string;
  location?: string;
  originVisitId?: string;
}

export function BookAppointmentModal({ prefill, onClose }: { prefill: BookingPrefill; onClose: () => void }) {
  const { user } = useAuth();
  const { data: doctors } = useDoctors();
  const { data: system } = useSystemStatus();
  const book = useBookAppointment();
  const [patient, setPatient] = useState<PatientBrief | null>(prefill.patient ?? null);
  const [doctorId, setDoctorId] = useState(prefill.doctorId ?? user?.doctor?.id ?? "");
  const [date, setDate] = useState(prefill.date ?? format(new Date(), "yyyy-MM-dd"));
  const [time, setTime] = useState(prefill.time ?? "10:00");
  const [duration, setDuration] = useState(system?.default_slot_minutes ?? 30);
  const [reason, setReason] = useState(prefill.reason ?? "Follow-up");
  const [location, setLocation] = useState(prefill.location ?? "");
  const [notify, setNotify] = useState(true);
  // A patient's ask can go to another doctor to approve instead of being booked outright.
  const [request, setRequest] = useState(false);
  const canRequest = !!doctorId && doctorId !== user?.doctor?.id;
  const asRequest = request && canRequest;
  const [conflict, setConflict] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const submit = (allowOverlap = false) => {
    if (!patient) return setError("Choose a patient");
    setError(null);
    book.mutate(
      {
        patient_id: patient.id,
        doctor_id: doctorId || null,
        start_at: toLocalIso(date, time),
        duration_minutes: Number(duration),
        reason,
        location: location || undefined,
        notify,
        allow_overlap: allowOverlap,
        origin_visit_id: prefill.originVisitId ?? null,
        request: asRequest,
      },
      {
        onSuccess: (a) => {
          if (asRequest)
            toast.success(`Request sent to ${doctorName(a.doctor?.full_name)}`, {
              description: `${a.patient.full_name} prefers ${format(new Date(a.start_at), "EEE d MMM, h:mm a")}. They're notified once it's approved.`,
            });
          else
            toast.success(`Booked ${a.patient.full_name} for ${format(new Date(a.start_at), "EEE d MMM, h:mm a")}`, {
              description: notify ? "Invites and notifications are being sent." : undefined,
            });
          onClose();
        },
        onError: (err) => {
          if (err instanceof ApiError && err.status === 409) setConflict(err.message);
          else setError(err.message);
        },
      },
    );
  };

  return (
    <Modal
      open
      onClose={onClose}
      title={asRequest ? "Request appointment" : "Book appointment"}
      description={prefill.originVisitId ? "Follow-up requested on a prescription" : undefined}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          {conflict ? (
            <Button variant="danger" loading={book.isPending} onClick={() => submit(true)}>
              Book anyway
            </Button>
          ) : (
            <Button loading={book.isPending} onClick={() => submit()}>
              {asRequest ? "Send request" : "Book appointment"}
            </Button>
          )}
        </>
      }
    >
      <div className="space-y-4">
        {error && <Notice tone="red">{error}</Notice>}
        {conflict && (
          <Notice tone="amber" icon={AlertTriangle}>
            {conflict}. Pick another time, or book anyway to double-book.
          </Notice>
        )}
        <Field label="Patient">
          <PatientPicker value={patient} onChange={setPatient} autoFocus={!patient} />
        </Field>
        <Field label="Doctor">
          <DropDown
            value={doctorId}
            onChange={(id) => {
              setDoctorId(id);
              setConflict(null);
            }}
            options={[
              { value: "", label: "Unassigned" },
              ...(doctors ?? []).map((d) => ({ value: d.id, label: `${doctorName(d.full_name)}${d.specialty ? ` — ${d.specialty}` : ""}` })),
            ]}
          />
        </Field>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          <Field label="Date">
            <DatePicker value={date} onChange={(d) => (setDate(d), setConflict(null))} today required />
          </Field>
          <Field label="Time">
            <Input type="time" value={time} step={300} onChange={(e) => (setTime(e.target.value), setConflict(null))} required />
          </Field>
          <Field label="Duration" className="col-span-2 sm:col-span-1">
            <DropDown
              value={String(duration)}
              onChange={(m) => (setDuration(Number(m)), setConflict(null))}
              options={[...new Set([15, 20, 30, 45, 60, 90, duration])].sort((a, b) => a - b).map((m) => ({ value: String(m), label: `${m} min` }))}
            />
          </Field>
        </div>
        <Field label="Reason">
          <Input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Follow-up, dressing change, review…" />
        </Field>
        <Field label="Location" hint={`Defaults to ${system?.clinic_name ?? "the clinic"}`}>
          <Input value={location} onChange={(e) => setLocation(e.target.value)} placeholder="OPD, department or room" />
        </Field>
        {canRequest && (
          <div className="rounded-xl border border-line p-3.5">
            <Toggle
              checked={request}
              onChange={(v) => (setRequest(v), setConflict(null))}
              label="Ask the doctor to approve"
              description="Goes to the doctor's request queue at this preferred time instead of being booked now. The patient is notified once it's approved."
            />
          </div>
        )}
        {!asRequest && <div className="rounded-xl border border-line p-3.5">
          <Toggle
            checked={notify}
            onChange={setNotify}
            label="Send invites & notifications"
            description="Calendar invite plus email and WhatsApp to the patient and doctor, with the full treatment history PDF attached."
          />
          {notify && system && !system.email_enabled && (
            <p className="mt-2 flex items-center gap-1.5 pl-12 text-xs font-medium text-warn">
              <BellRing className="h-3.5 w-3.5" /> Email is switched off — no emails or calendar invites will be sent.
            </p>
          )}
          {notify && system?.email_enabled && system.email_redirect && (
            <p className="mt-2 flex items-center gap-1.5 pl-12 text-xs text-ink-faint">
              <BellRing className="h-3.5 w-3.5" /> Test mode: emails go to {system.email_redirect}.
            </p>
          )}
          {notify && system?.email_enabled && !system.connections.google && (
            <p className="mt-2 flex items-center gap-1.5 pl-12 text-xs font-medium text-warn">
              <BellRing className="h-3.5 w-3.5" /> Google isn't connected, so no emails or calendar invites will be sent. Connect it under Clinic Profile.
            </p>
          )}
        </div>}
      </div>
    </Modal>
  );
}
