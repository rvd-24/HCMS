import clsx from "clsx";
import { format } from "date-fns";
import { CalendarPlus, Paperclip, Pencil, Pill, Send, Stethoscope } from "lucide-react";
import { useRef, useState } from "react";
import { toast } from "sonner";
import { useQuickActions } from "@/app/QuickActions";
import { AuthImage, MedicationChips } from "@/components/domain";
import { Modal } from "@/components/ui/overlays";
import { Avatar, Badge, Button, Field, Notice, Textarea } from "@/components/ui/primitives";
import { doctorName } from "@/lib/format";
import { useAttachDocument, usePharmacyRequests, useRequestPharmacy, useUpdateVisit } from "@/lib/queries";
import { TOOTH_STATUS } from "@/lib/teeth";
import type { DocumentRecord, Visit } from "@/lib/types";
import { findingsFrom, TeethFields, toothRows } from "./TeethFields";

const KIND_LABEL: Record<string, string> = { prescription: "Case sheet", extra_page: "Extra page", pharmacy_receipt: "Pharmacy receipt", other: "Other", scan: "Scan" };

export function Lightbox({ doc, onClose }: { doc: DocumentRecord; onClose: () => void }) {
  return (
    <Modal open onClose={onClose} size="lg" title={doc.original_filename} description={KIND_LABEL[doc.kind]}>
      <AuthImage src={`/documents/${doc.id}/file`} alt={doc.original_filename} className="mx-auto max-h-[70vh] w-auto rounded-lg" />
    </Modal>
  );
}

function EditVisitModal({ visit, onClose }: { visit: Visit; onClose: () => void }) {
  const update = useUpdateVisit();
  const [diagnosis, setDiagnosis] = useState(visit.diagnosis ?? "");
  const [meds, setMeds] = useState(visit.medications.join("\n"));
  const [summary, setSummary] = useState(visit.summary ?? "");
  const [rows, setRows] = useState(() => toothRows(visit.findings));
  const [error, setError] = useState<string | null>(null);

  const save = () => {
    let findings;
    try {
      findings = findingsFrom(rows);
    } catch (e) {
      return setError((e as Error).message);
    }
    setError(null);
    update.mutate(
      {
        id: visit.id,
        diagnosis: diagnosis.trim() || null,
        summary: summary.trim() || null,
        medications: meds
          .split("\n")
          .map((m) => m.trim())
          .filter(Boolean),
        findings,
      },
      { onSuccess: () => (toast.success("Visit updated"), onClose()), onError: (e) => setError(e.message) },
    );
  };

  return (
    <Modal
      open
      onClose={onClose}
      size="lg"
      title="Edit visit"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button loading={update.isPending} onClick={save}>
            Save
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        {error && <Notice tone="red">{error}</Notice>}
        <Field label="Diagnosis / findings">
          <Textarea rows={3} value={diagnosis} onChange={(e) => setDiagnosis(e.target.value)} />
        </Field>
        <Field label="Medications" hint="One per line, with dosage">
          <Textarea rows={4} value={meds} onChange={(e) => setMeds(e.target.value)} />
        </Field>
        <Field label="Treatment notes">
          <Textarea rows={3} value={summary} onChange={(e) => setSummary(e.target.value)} />
        </Field>
        <TeethFields rows={rows} onChange={setRows} />
      </div>
    </Modal>
  );
}

export function VisitCard({ visit, canEdit }: { visit: Visit; canEdit: boolean }) {
  const { openBooking } = useQuickActions();
  const attach = useAttachDocument();
  const pharmacy = useRequestPharmacy();
  const { data: requests } = usePharmacyRequests(visit.medications.length ? visit.id : undefined);
  const fileInput = useRef<HTMLInputElement>(null);
  const [kind, setKind] = useState("extra_page");
  const [lightbox, setLightbox] = useState<DocumentRecord | null>(null);
  const [editing, setEditing] = useState(false);
  const [attachMenu, setAttachMenu] = useState(false);
  const lastRequest = requests?.[0];
  const nv = visit.next_visit_note;
  const today = format(new Date(), "yyyy-MM-dd");
  const followUpBookable = nv && (!nv.date || !/^\d{4}-\d{2}-\d{2}$/.test(nv.date) || nv.date >= today);

  return (
    <article className="grid gap-2 rounded-[18px] bg-sunk p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <span className="flex min-w-0 items-center gap-3">
          {visit.doctor || visit.doctor_name_raw ? (
            <Avatar name={visit.doctor?.full_name ?? visit.doctor_name_raw ?? "?"} size="sm" />
          ) : (
            <span className="grid h-[30px] w-[30px] place-items-center rounded-full bg-surface text-ink-faint">
              <Stethoscope className="h-4 w-4" />
            </span>
          )}
          <span className="min-w-0 leading-snug">
            <strong className="block truncate text-sm font-semibold text-ink">
              {visit.doctor ? doctorName(visit.doctor.full_name) : (visit.doctor_name_raw ?? "Doctor not recorded")}
            </strong>
            {visit.clinic_name && <small className="block truncate text-[13px] text-ink-faint">{visit.clinic_name}</small>}
          </span>
        </span>
        <div className="flex flex-wrap gap-1">
          {canEdit && (
            <Button size="sm" variant="ghost" icon={Pencil} onClick={() => setEditing(true)}>
              Edit
            </Button>
          )}
          <div className="relative">
            <Button size="sm" variant="ghost" icon={Paperclip} onClick={() => setAttachMenu((o) => !o)} loading={attach.isPending} aria-expanded={attachMenu}>
              Attach
            </Button>
            {attachMenu && (
              <div className="absolute right-0 z-20 mt-2 w-52 animate-scale-in rounded-2xl border border-line bg-surface p-1.5 shadow-pop">
                {(["extra_page", "pharmacy_receipt", "other"] as const).map((k) => (
                  <button
                    key={k}
                    type="button"
                    className="block w-full rounded-xl px-3 py-2 text-left text-sm text-ink hover:bg-sunk"
                    onClick={() => {
                      setKind(k);
                      setAttachMenu(false);
                      fileInput.current?.click();
                    }}
                  >
                    {k === "extra_page" ? "Extra page (back side)" : KIND_LABEL[k]}
                  </button>
                ))}
              </div>
            )}
          </div>
          {visit.medications.length > 0 && (
            <Button
              size="sm"
              variant="ghost"
              icon={Send}
              loading={pharmacy.isPending}
              onClick={() =>
                pharmacy.mutate(visit.id, { onSuccess: () => toast.success("Medicines sent to pharmacy"), onError: (e) => toast.error(e.message) })
              }
            >
              Send to pharmacy
            </Button>
          )}
        </div>
      </div>

      {visit.diagnosis && <h4 className="font-display text-base font-semibold leading-snug text-ink">{visit.diagnosis}</h4>}
      {visit.summary && visit.summary !== visit.diagnosis && <p className={clsx("whitespace-pre-line text-sm", visit.diagnosis ? "text-ink-soft" : "text-ink")}>{visit.summary}</p>}
      {!visit.diagnosis && !visit.summary && !visit.findings.length && <p className="text-sm text-ink-faint">No diagnosis recorded.</p>}
      {visit.findings.length > 0 && (
        <ul className="grid gap-1 text-[13px] leading-snug text-ink-soft">
          {visit.findings.map((f, i) => (
            <li key={i}>
              <b className="font-semibold text-ink">
                {f.tooth} {TOOTH_STATUS[f.status].label}
                {f.planned && " (to do)"}
              </b>{" "}
              · {f.text}
            </li>
          ))}
        </ul>
      )}
      {visit.medications.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="mr-0.5 inline-flex items-center gap-1 text-xs text-ink-faint">
            <Pill className="h-3.5 w-3.5" /> Prescribed
          </span>
          <MedicationChips items={visit.medications} />
        </div>
      )}
      {lastRequest && (
        <p className="flex flex-wrap items-center gap-1.5 text-xs text-ink-faint">
          Pharmacy request
          <Badge tone={lastRequest.status === "sent" ? "green" : lastRequest.status === "failed" ? "red" : "slate"}>{lastRequest.status}</Badge>
          {lastRequest.status === "failed" && lastRequest.results?.reason ? ` ${String(lastRequest.results.reason)}` : ""}
        </p>
      )}
      {nv && (nv.date || nv.reason) && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-[14px] bg-surface px-3.5 py-2.5 text-sm ring-1 ring-inset ring-brand-200">
          <span className="text-ink">
            Next visit on prescription: <b>{nv.date || "no date"}</b>
            {nv.time ? ` ${nv.time}` : ""}
            {nv.reason ? ` · ${nv.reason}` : ""}
          </span>
          {followUpBookable && (
            <Button
              size="sm"
              variant="soft"
              icon={CalendarPlus}
              onClick={() =>
                openBooking({
                  patient: visit.patient,
                  doctorId: visit.doctor?.id,
                  date: nv.date && /^\d{4}-\d{2}-\d{2}$/.test(nv.date) ? nv.date : undefined,
                  time: nv.time && /^\d{2}:\d{2}$/.test(nv.time) ? nv.time : undefined,
                  reason: nv.reason ?? "Follow-up",
                  originVisitId: visit.id,
                })
              }
            >
              Book it
            </Button>
          )}
        </div>
      )}

      {visit.documents.length > 0 && (
        <div className="mt-1 flex gap-2 overflow-x-auto pb-1">
          {visit.documents.map((d) => (
            <button key={d.id} onClick={() => setLightbox(d)} className="group shrink-0 text-left">
              <AuthImage
                src={`/documents/${d.id}/file`}
                alt={d.original_filename}
                className="h-24 w-20 rounded-xl object-cover ring-1 ring-line transition-shadow group-hover:ring-2 group-hover:ring-brand-600"
              />
              <span className="mt-1 block w-20 truncate text-[10px] text-ink-faint">{KIND_LABEL[d.kind]}</span>
            </button>
          ))}
        </div>
      )}

      <input
        ref={fileInput}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = "";
          if (!file) return;
          attach.mutate(
            { visitId: visit.id, file, kind },
            { onSuccess: () => toast.success(`${KIND_LABEL[kind]} attached`), onError: (err) => toast.error(err.message) },
          );
        }}
      />
      {lightbox && <Lightbox doc={lightbox} onClose={() => setLightbox(null)} />}
      {editing && <EditVisitModal visit={visit} onClose={() => setEditing(false)} />}
    </article>
  );
}
