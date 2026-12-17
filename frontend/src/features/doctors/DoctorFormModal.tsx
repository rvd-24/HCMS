import { useState } from "react";
import { toast } from "sonner";
import { DropDown } from "@/components/ui/DropDown";
import { Modal } from "@/components/ui/overlays";
import { Button, Field, Input, Notice, Textarea, Toggle } from "@/components/ui/primitives";
import { DOCTOR_STATUS, doctorName } from "@/lib/format";
import { useSaveDoctor } from "@/lib/queries";
import type { Doctor, DoctorStatus } from "@/lib/types";

export const DOCTOR_STATUS_OPTIONS = (Object.keys(DOCTOR_STATUS) as DoctorStatus[]).map((s) => ({ value: s, label: DOCTOR_STATUS[s].label }));

export function DoctorFormModal({
  doctor,
  withLogin = false,
  onClose,
}: {
  doctor?: Doctor;
  /** Offer to create a login along with a new doctor. */
  withLogin?: boolean;
  onClose: () => void;
}) {
  const save = useSaveDoctor();
  const [form, setForm] = useState({
    full_name: doctor?.full_name ?? "",
    specialty: doctor?.specialty ?? "",
    department: doctor?.department ?? "",
    email: doctor?.email ?? "",
    phone_number: doctor?.phone_number ?? "",
    whatsapp_number: doctor?.whatsapp_number ?? "",
    aliases: (doctor?.aliases ?? []).join("\n"),
    status: doctor?.status ?? "available",
  });
  const [createLogin, setCreateLogin] = useState(withLogin && !doctor);
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
    setForm((f) => ({ ...f, [k]: e.target.value }));

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = (v: string) => v.trim() || null;
    const body: Record<string, unknown> = {
      full_name: form.full_name.trim().replace(/^dr\.?\s+/i, ""),
      specialty: clean(form.specialty),
      department: clean(form.department),
      email: clean(form.email),
      phone_number: clean(form.phone_number),
      whatsapp_number: clean(form.whatsapp_number),
      aliases: form.aliases
        .split("\n")
        .map((a) => a.trim())
        .filter(Boolean),
    };
    if (doctor) body.status = form.status;
    else if (createLogin) Object.assign(body, { create_login: true, login_email: clean(form.email), login_password: password });
    save.mutate(
      { id: doctor?.id, ...body },
      { onSuccess: () => (toast.success(doctor ? "Doctor updated" : "Doctor added"), onClose()), onError: (err) => setError(err.message) },
    );
  };

  return (
    <Modal
      open
      onClose={onClose}
      size="lg"
      title={doctor ? `Edit ${doctorName(doctor.full_name)}` : "Add doctor"}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="doctor-form" loading={save.isPending}>
            Save
          </Button>
        </>
      }
    >
      <form id="doctor-form" onSubmit={submit} className="space-y-4">
        {error && <Notice tone="red">{error}</Notice>}
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Full name" hint="Without the Dr. prefix">
            <Input required value={form.full_name} onChange={set("full_name")} />
          </Field>
          <Field label="Specialty">
            <Input value={form.specialty} onChange={set("specialty")} placeholder="e.g. Orthodontics" />
          </Field>
          <Field label="Department">
            <Input value={form.department} onChange={set("department")} />
          </Field>
          {doctor && (
            <Field label="Availability">
              <DropDown value={form.status} onChange={(s) => setForm((f) => ({ ...f, status: s as DoctorStatus }))} options={DOCTOR_STATUS_OPTIONS} />
            </Field>
          )}
        </div>
        <p className="pt-2 text-sm font-semibold text-ink">Contact & notifications</p>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Email" hint="Receives appointment invites">
            <Input type="email" value={form.email} onChange={set("email")} />
          </Field>
          <Field label="Phone">
            <Input value={form.phone_number} onChange={set("phone_number")} />
          </Field>
          <Field label="WhatsApp number">
            <Input value={form.whatsapp_number} onChange={set("whatsapp_number")} />
          </Field>
        </div>
        <Field
          label="Name variants on prescriptions"
          hint="One per line. Extracted names matching any of these link to this doctor; confirmed reviews add new ones automatically."
        >
          <Textarea rows={3} value={form.aliases} onChange={set("aliases")} />
        </Field>
        {withLogin && !doctor && (
          <div className="space-y-3 rounded-[18px] bg-sunk p-4">
            <Toggle
              checked={createLogin}
              onChange={setCreateLogin}
              label="Create a login"
              description="They log in with the email above and can manage the whole clinic."
            />
            {createLogin && (
              <Field label="Temporary password" hint="At least 8 characters — share it securely; they can change it after signing in.">
                <Input type="text" minLength={8} required value={password} onChange={(e) => setPassword(e.target.value)} />
              </Field>
            )}
          </div>
        )}
      </form>
    </Modal>
  );
}
