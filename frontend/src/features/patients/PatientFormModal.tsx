import { format } from "date-fns";
import { Trash2 } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { DatePicker } from "@/components/ui/DatePicker";
import { DropDown } from "@/components/ui/DropDown";
import { Modal } from "@/components/ui/overlays";
import { Button, Field, Input, Notice, Textarea, Toggle } from "@/components/ui/primitives";
import { useDeletePatient, useSavePatient } from "@/lib/queries";
import type { Patient } from "@/lib/types";

const FIELDS = ["full_name", "mrn", "email", "phone_number", "whatsapp_number", "date_of_birth", "sex", "address", "notes"] as const;
const SEX = [
  { value: "", label: "—" },
  { value: "F", label: "Female" },
  { value: "M", label: "Male" },
  { value: "Other", label: "Other" },
];
type Form = Record<(typeof FIELDS)[number], string>;

/** Deleting is offered only with `onDeleted`, i.e. where the caller can leave the patient's page. */
export function PatientFormModal({
  patient,
  onClose,
  onSaved,
  onDeleted,
}: {
  patient?: Patient;
  onClose: () => void;
  onSaved?: (p: Patient) => void;
  onDeleted?: () => void;
}) {
  const [deleting, setDeleting] = useState(false);
  if (patient && onDeleted && deleting) return <DeletePatientModal patient={patient} onBack={() => setDeleting(false)} onDeleted={onDeleted} />;
  return <PatientForm patient={patient} onClose={onClose} onSaved={onSaved} onDelete={patient && onDeleted && (() => setDeleting(true))} />;
}

function DeletePatientModal({ patient, onBack, onDeleted }: { patient: Patient; onBack: () => void; onDeleted: () => void }) {
  const remove = useDeletePatient();
  const [typed, setTyped] = useState("");
  const matches = typed.trim().toLowerCase() === patient.full_name.trim().toLowerCase();
  const visits = patient.visit_count ?? 0;

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!matches) return;
    remove.mutate(patient.id, {
      onSuccess: () => {
        toast.success(`${patient.full_name} deleted`);
        onDeleted();
      },
    });
  };

  return (
    <Modal
      open
      onClose={onBack}
      size="sm"
      title="Delete patient?"
      footer={
        <>
          <Button variant="secondary" onClick={onBack}>
            Cancel
          </Button>
          <Button type="submit" form="delete-patient-form" variant="danger" icon={Trash2} disabled={!matches} loading={remove.isPending}>
            Delete for good
          </Button>
        </>
      }
    >
      <form id="delete-patient-form" onSubmit={submit} className="space-y-4">
        {remove.error && <Notice tone="red">{remove.error.message}</Notice>}
        <p className="text-sm text-ink">
          This deletes <span className="font-semibold">{patient.full_name}</span>
          {patient.mrn && ` (${patient.mrn})`} and everything recorded about them:{" "}
          {visits > 0 ? `${visits} ${visits === 1 ? "visit" : "visits"}, ` : ""}appointments, uploaded prescriptions and scans. It can’t be undone.
        </p>
        <Field label={`Type the patient’s name to confirm`}>
          <Input autoFocus value={typed} onChange={(e) => setTyped(e.target.value)} placeholder={patient.full_name} />
        </Field>
      </form>
    </Modal>
  );
}

function PatientForm({ patient, onClose, onSaved, onDelete }: { patient?: Patient; onClose: () => void; onSaved?: (p: Patient) => void; onDelete?: () => void }) {
  const save = useSavePatient();
  const [form, setForm] = useState<Form>(() => Object.fromEntries(FIELDS.map((f) => [f, (patient?.[f] as string | null) ?? ""])) as Form);
  const [agreed, setAgreed] = useState(patient?.whatsapp_consent === "granted");
  const stopped = patient?.whatsapp_consent === "stopped" && form.whatsapp_number.trim() === patient.whatsapp_number;
  const [error, setError] = useState<string | null>(null);
  const set = (k: keyof Form) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setForm((f) => ({ ...f, [k]: e.target.value }));

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const body = Object.fromEntries(Object.entries(form).map(([k, v]) => [k, v.trim() === "" ? null : v.trim()]));
    save.mutate(
      { id: patient?.id, ...body, ...(body.whatsapp_number && !stopped && { whatsapp_consent: agreed }) },
      {
        onSuccess: (p) => {
          toast.success(patient ? "Patient updated" : "Patient added");
          onSaved?.(p);
          onClose();
        },
        onError: (err) => setError(err.message),
      },
    );
  };

  return (
    <Modal
      open
      onClose={onClose}
      size="lg"
      title={patient ? "Edit patient" : "Add patient"}
      description="Contact details are what appointment invites and reminders are sent to."
      footer={
        <>
          {onDelete && (
            <Button variant="ghost" icon={Trash2} onClick={onDelete} className="mr-auto text-danger hover:bg-danger-bg hover:text-danger">
              Delete patient
            </Button>
          )}
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="patient-form" loading={save.isPending}>
            Save
          </Button>
        </>
      }
    >
      <form id="patient-form" onSubmit={submit} className="space-y-4">
        {error && <Notice tone="red">{error}</Notice>}
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Full name">
            <Input required value={form.full_name} onChange={set("full_name")} />
          </Field>
          <Field label="Patient ID / MRN" hint={patient ? undefined : "Leave blank and one is made for you"}>
            <Input value={form.mrn} onChange={set("mrn")} placeholder="e.g. KIMS22512260127" />
          </Field>
          <Field label="Date of birth">
            <DatePicker value={form.date_of_birth} max={format(new Date(), "yyyy-MM-dd")} clearable onChange={(d) => setForm((f) => ({ ...f, date_of_birth: d }))} />
          </Field>
          <Field label="Sex">
            <DropDown value={form.sex} onChange={(sex) => setForm((f) => ({ ...f, sex }))} options={SEX} />
          </Field>
        </div>
        <p className="pt-2 text-sm font-semibold text-ink">Contact & notifications</p>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Email">
            <Input type="email" value={form.email} onChange={set("email")} />
          </Field>
          <Field label="Phone (SMS)">
            <Input value={form.phone_number} onChange={set("phone_number")} placeholder="+91…" />
          </Field>
          <Field label="WhatsApp number">
            <Input value={form.whatsapp_number} onChange={set("whatsapp_number")} placeholder="91XXXXXXXXXX" />
          </Field>
        </div>
        {form.whatsapp_number.trim() &&
          (stopped ? (
            <Notice tone="slate">This patient replied STOP on WhatsApp, so we don’t message them. They can turn it back on by sending START to the clinic’s number.</Notice>
          ) : (
            <Toggle
              checked={agreed}
              onChange={setAgreed}
              label="The patient agreed to WhatsApp updates"
              description="Ask them first. Without this they get no confirmations or reminders on WhatsApp."
            />
          ))}
        <Field label="Address">
          <Textarea rows={2} value={form.address} onChange={set("address")} />
        </Field>
        <Field label="Notes">
          <Textarea rows={2} value={form.notes} onChange={set("notes")} />
        </Field>
      </form>
    </Modal>
  );
}
