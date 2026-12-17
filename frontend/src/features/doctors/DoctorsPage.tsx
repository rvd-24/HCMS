import clsx from "clsx";
import { AlertCircle, CalendarDays, Mail, Pencil, Stethoscope, UserPlus } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router-dom";
import { DoctorStatusBadge } from "@/components/domain";
import { Avatar, Badge, Button, Card, EmptyState, Notice, PageHeader, PageLoader } from "@/components/ui/primitives";
import { DOCTOR_STATUS, doctorName } from "@/lib/format";
import { useDoctors } from "@/lib/queries";
import type { Doctor, DoctorStatus } from "@/lib/types";
import { DoctorFormModal } from "./DoctorFormModal";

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
      {editing && <DoctorFormModal withLogin doctor={editing === "new" ? undefined : editing} onClose={() => setEditing(null)} />}
    </>
  );
}
