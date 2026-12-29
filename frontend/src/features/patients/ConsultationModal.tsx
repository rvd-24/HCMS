// Records a consultation typed in by the doctor: treatment notes, teeth details and the day's scans.
import { format } from "date-fns";
import { ImagePlus, Trash2 } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { DatePicker } from "@/components/ui/DatePicker";
import { DropDown } from "@/components/ui/DropDown";
import { Modal } from "@/components/ui/overlays";
import { Button, Field, Input, Notice, Segmented, Textarea } from "@/components/ui/primitives";
import { useAuth } from "@/lib/auth";
import { doctorName } from "@/lib/format";
import { useCreateVisit, useDoctors, useUploadScan } from "@/lib/queries";
import { parseTeeth } from "@/lib/teeth";
import type { Patient, ScanKind, VisitFinding } from "@/lib/types";
import { findingsFrom, TeethFields, toothRows } from "./TeethFields";

interface NewScan {
  id: number;
  file: File;
  kind: ScanKind;
  /** Null until typed: then it's the tooth of the consultation, if there's only one. */
  teeth: string | null;
}
let lastId = 0;

function ScanRow({ scan, teeth, onChange, onRemove }: { scan: NewScan; teeth: string; onChange: (change: Partial<NewScan>) => void; onRemove: () => void }) {
  const [preview, setPreview] = useState<string>();
  useEffect(() => {
    const url = URL.createObjectURL(scan.file);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [scan.file]);
  return (
    <li className="flex gap-3 rounded-[14px] bg-sunk p-2.5">
      <img src={preview} alt={scan.file.name} className="h-24 w-24 shrink-0 rounded-xl bg-black object-contain" />
      <div className="grid min-w-0 flex-1 content-start gap-2">
        <Segmented
          label="Scan type"
          value={scan.kind}
          onChange={(kind) => onChange({ kind })}
          options={[
            { value: "xray", label: "X-ray" },
            { value: "opg", label: "OPG" },
          ]}
        />
        {scan.kind === "xray" ? (
          <Input aria-label="Teeth shown" value={teeth} onChange={(e) => onChange({ teeth: e.target.value })} placeholder="Teeth shown, e.g. 36, 37" />
        ) : (
          <p className="text-xs text-ink-faint">Shows the full mouth</p>
        )}
      </div>
      <button
        type="button"
        aria-label={`Remove ${scan.file.name}`}
        onClick={onRemove}
        className="grid h-11 w-11 shrink-0 place-items-center rounded-full text-ink-faint hover:bg-danger-bg hover:text-danger"
      >
        <Trash2 className="h-4 w-4" />
      </button>
    </li>
  );
}

export function ConsultationModal({ patient, onClose }: { patient: Patient; onClose: () => void }) {
  const { user } = useAuth();
  const { data: doctors } = useDoctors();
  const create = useCreateVisit();
  const upload = useUploadScan();
  const today = format(new Date(), "yyyy-MM-dd");
  const [date, setDate] = useState(today);
  const [pickedDoctor, setPickedDoctor] = useState(user?.doctor?.id ?? "");
  const doctorId = pickedDoctor || (doctors?.length === 1 ? doctors[0].id : "");
  const [notes, setNotes] = useState("");
  const [rows, setRows] = useState(() => toothRows([]));
  const [scans, setScans] = useState<NewScan[]>([]);
  // Set once the consultation is on the record: after a failed upload only the scans left are tried again.
  const [saved, setSaved] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const typedTeeth = [...new Set(rows.map((r) => r.tooth.trim()).filter(Boolean))];
  const teethOf = (s: NewScan) => s.teeth ?? (typedTeeth.length === 1 ? typedTeeth[0] : "");

  const submit = async () => {
    let findings: VisitFinding[];
    let ready: { scan: NewScan; teeth: number[] }[];
    try {
      findings = findingsFrom(rows);
      if (!notes.trim() && !findings.length) throw new Error("Write the treatment notes or add a tooth");
      ready = scans.map((scan) => {
        const teeth = scan.kind === "opg" ? [] : parseTeeth(teethOf(scan));
        if (scan.kind === "xray" && !teeth.length) throw new Error(`Say which teeth ${scan.file.name} shows`);
        return { scan, teeth };
      });
    } catch (e) {
      return setError((e as Error).message);
    }
    setError(null);
    setSaving(true);
    try {
      if (!saved) await create.mutateAsync({ patient_id: patient.id, doctor_id: doctorId || null, visit_date: date, summary: notes.trim() || null, findings });
      setSaved(true);
      for (const { scan, teeth } of ready) {
        await upload.mutateAsync({ patientId: patient.id, file: scan.file, kind: scan.kind, teeth, takenOn: date });
        setScans((all) => all.filter((s) => s.id !== scan.id));
      }
      toast.success("Consultation added");
      onClose();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open
      onClose={onClose}
      size="lg"
      title={date === today ? "Today’s consultation" : "Add consultation"}
      description={patient.full_name}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {saved ? "Close" : "Cancel"}
          </Button>
          <Button loading={saving} disabled={saved && !scans.length} onClick={submit}>
            {saved ? "Try the scans again" : "Save consultation"}
          </Button>
        </>
      }
    >
      <div className="space-y-5">
        {error && (
          <Notice tone="red">
            {saved && <strong className="font-bold">The consultation is saved, but not every scan. </strong>}
            {error}
          </Notice>
        )}
        {!saved && (
          <>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Date">
                <DatePicker value={date} max={today} today onChange={setDate} />
              </Field>
              {(doctors?.length ?? 0) > 1 && (
                <Field label="Doctor">
                  <DropDown value={doctorId} onChange={setPickedDoctor} placeholder="Choose a doctor" options={doctors!.map((d) => ({ value: d.id, label: doctorName(d.full_name) }))} />
                </Field>
              )}
            </div>
            <Field label="Treatment notes">
              <Textarea rows={4} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Complaint, findings, treatment done and advice" />
            </Field>
            <TeethFields rows={rows} onChange={setRows} />
          </>
        )}
        <div>
          <p className="mb-2 text-[13px] font-semibold text-ink">Scans</p>
          {scans.length > 0 && (
            <ul className="mb-2 grid gap-2">
              {scans.map((s) => (
                <ScanRow
                  key={s.id}
                  scan={s}
                  teeth={teethOf(s)}
                  onChange={(change) => setScans((all) => all.map((x) => (x.id === s.id ? { ...x, ...change } : x)))}
                  onRemove={() => setScans((all) => all.filter((x) => x.id !== s.id))}
                />
              ))}
            </ul>
          )}
          <label className="flex cursor-pointer flex-col items-center gap-1.5 rounded-[18px] border-2 border-dashed border-brand-200 bg-raise p-4 text-center transition-colors focus-within:border-brand-600 hover:border-brand-600">
            <ImagePlus className="h-6 w-6 text-brand-700" />
            <span className="text-sm font-medium text-ink">{scans.length ? "Add another X-ray or OPG" : "Add X-rays or an OPG"}</span>
            <span className="text-xs text-ink-faint">JPG, PNG or WebP, up to 20 MB each</span>
            <input
              type="file"
              multiple
              accept=".jpg,.jpeg,.png,.webp"
              className="sr-only"
              onChange={(e) => {
                const added = [...(e.target.files ?? [])].map((file): NewScan => ({ id: ++lastId, file, kind: "xray", teeth: null }));
                setScans((all) => [...all, ...added]);
                e.target.value = "";
              }}
            />
          </label>
        </div>
      </div>
    </Modal>
  );
}
