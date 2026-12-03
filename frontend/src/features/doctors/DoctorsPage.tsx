import clsx from "clsx";
import { AlertCircle, CalendarDays, Mail, Pencil, Stethoscope, UserPlus } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router-dom";
import { toast } from "sonner";
import { DoctorStatusBadge } from "@/components/domain";
import { Modal } from "@/components/ui/overlays";
import { Avatar, Badge, Button, Card, EmptyState, Field, Input, Notice, PageHeader, PageLoader, Select, Toggle } from "@/components/ui/primitives";
import { DOCTOR_STATUS, doctorName } from "@/lib/format";
import { useDoctors, useSaveDoctor } from "@/lib/queries";
import type { Doctor, DoctorStatus } from "@/lib/types";

function DoctorFormModal({ doctor, onClose }: { doctor?: Doctor; onClose: () => void }) {
  const save = useSaveDoctor();
  const [form, setForm] = useState({
    full_name: doctor?.full_name ?? "",
    specialty: doctor?.specialty ?? "",
    department: doctor?.department ?? "",
    email: doctor?.email ?? "",
    phone_number: doctor?.phone_number ?? "",
    whatsapp_number: doctor?.whatsapp_number ?? "",
    slack_user_id: doctor?.slack_user_id ?? "",
    teams_upn: doctor?.teams_upn ?? "",
    aliases: (doctor?.aliases ?? []).join("\n"),
    status: doctor?.status ?? "available",
  });
  const [createLogin, setCreateLogin] = useState(!doctor);
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) =>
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
      slack_user_id: clean(form.slack_user_id),
      teams_upn: clean(form.teams_upn),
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
              <Select value={form.status} onChange={set("status")}>
                {(Object.keys(DOCTOR_STATUS) as DoctorStatus[]).map((s) => (
                  <option key={s} value={s}>
                    {DOCTOR_STATUS[s].label}
                  </option>
                ))}
              </Select>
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
          <Field label="Slack member ID">
            <Input value={form.slack_user_id} onChange={set("slack_user_id")} />
          </Field>
          <Field label="Teams UPN" className="sm:col-span-2">
            <Input value={form.teams_upn} onChange={set("teams_upn")} />
          </Field>
        </div>
        <Field
          label="Name variants on prescriptions"
          hint="One per line. Extracted names matching any of these link to this doctor; confirmed reviews add new ones automatically."
        >
          <textarea
            rows={3}
            className="w-full rounded-xl border border-line px-3.5 py-2.5 text-sm focus:border-brand-400 focus:outline-none focus:ring-4 focus:ring-brand-100"
            value={form.aliases}
            onChange={set("aliases")}
          />
        </Field>
        {!doctor && (
          <div className="space-y-3 rounded-[18px] bg-sunk p-4">
            <Toggle
              checked={createLogin}
              onChange={setCreateLogin}
              label="Create a doctor login"
              description="Signs in with the email above to see their own schedule and patients."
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

function DoctorCard({ d, onEdit }: { d: Doctor; onEdit: () => void }) {
  return (
    <Card className={clsx("flex flex-col gap-3.5 p-[22px]", !d.is_active && "opacity-60")}>
      <div className="flex items-start justify-between gap-2.5">
        <span className="flex min-w-0 items-center gap-3">
          <Avatar name={d.full_name} />
          <span className="min-w-0 leading-snug">
            <strong className="block truncate font-semibold text-ink">{doctorName(d.full_name)}</strong>
            <small className="block truncate text-[13px] text-ink-faint">{d.specialty ?? d.department ?? "Specialty not set"}</small>
          </span>
        </span>
        {d.is_active ? <DoctorStatusBadge status={d.status} /> : <Badge tone="gray">Inactive</Badge>}
      </div>
      <dl className="grid grid-cols-2 gap-2">
        <div className="rounded-xl bg-sunk px-3 py-2">
          <dt className="text-xs text-ink-faint">Today</dt>
          <dd className="font-semibold text-ink">
            {d.today_count ?? 0} appointment{d.today_count === 1 ? "" : "s"}
          </dd>
        </div>
        <div className="rounded-xl bg-sunk px-3 py-2">
          <dt className="text-xs text-ink-faint">Login</dt>
          <dd className="font-semibold text-ink">{d.has_login ? "Active" : "None"}</dd>
        </div>
      </dl>
      {d.email ? (
        <p className="flex min-w-0 items-center gap-2 text-[13px] text-ink-soft">
          <Mail className="h-4 w-4 shrink-0 text-ink-faint" />
          <span className="truncate">{d.email}</span>
        </p>
      ) : (
        <p className="flex items-center gap-2 rounded-xl bg-warn-bg px-2.5 py-2 text-[13px] text-warn">
          <AlertCircle className="h-4 w-4 shrink-0" />
          No email, so no calendar invites
          <button type="button" onClick={onEdit} className="ml-auto font-semibold underline underline-offset-[3px]">
            Add email
          </button>
        </p>
      )}
      <div className="mt-auto flex flex-wrap gap-2">
        <Button size="sm" variant="secondary" icon={Pencil} onClick={onEdit}>
          Edit profile
        </Button>
        <Link to={`/appointments?doctor=${d.id}`}>
          <Button size="sm" variant="ghost" icon={CalendarDays}>
            View schedule
          </Button>
        </Link>
      </div>
    </Card>
  );
}

export function DoctorsPage() {
  const { data, isLoading } = useDoctors(true);
  const [editing, setEditing] = useState<Doctor | "new" | null>(null);
  const count = (s: DoctorStatus) => data?.filter((d) => d.is_active && d.status === s).length ?? 0;
  const noEmail = !!data?.length && data.filter((d) => d.is_active).every((d) => !d.email);

  return (
    <>
      <PageHeader
        title="Doctors"
        subtitle="Profiles, availability and where their notifications go"
        actions={
          <Button icon={UserPlus} onClick={() => setEditing("new")}>
            Add doctor
          </Button>
        }
      />
      {!!data?.length && (
        <div className="mb-4 flex flex-wrap gap-2.5" aria-label="Availability right now">
          {(Object.keys(DOCTOR_STATUS) as DoctorStatus[]).map((s) => (
            <span key={s} className="flex items-center gap-2.5 rounded-full bg-surface py-2 pl-3 pr-4 text-sm shadow-card">
              <DoctorStatusBadge status={s} />
              <b className="font-display text-lg font-semibold text-ink">{count(s)}</b>
            </span>
          ))}
        </div>
      )}
      {noEmail && (
        <div className="mb-4">
          <Notice tone="info">
            None of your doctors has an email address yet, so no one gets calendar invites or the treatment-history PDF. Add an email to each profile to turn
            these on.
          </Notice>
        </div>
      )}
      {isLoading ? (
        <PageLoader />
      ) : data?.length ? (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {data.map((d) => (
            <DoctorCard key={d.id} d={d} onEdit={() => setEditing(d)} />
          ))}
        </div>
      ) : (
        <Card>
          <EmptyState icon={Stethoscope} title="No doctors yet" action={<Button onClick={() => setEditing("new")}>Add doctor</Button>} />
        </Card>
      )}
      {editing && <DoctorFormModal doctor={editing === "new" ? undefined : editing} onClose={() => setEditing(null)} />}
    </>
  );
}
