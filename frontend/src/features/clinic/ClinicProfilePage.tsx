// The clinic's details, its doctors, and the accounts its messages go through.
// Every login can edit; one linked to a doctor also sets their own availability.
import { Building2, Mail, Pencil, Stethoscope, UserPlus } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { TopbarSlot } from "@/app/TopbarSlot";
import { DoctorStatusBadge } from "@/components/domain";
import { DropDown } from "@/components/ui/DropDown";
import { Modal } from "@/components/ui/overlays";
import { Avatar, Button, Card, CardHeader, EmptyState, Field, Input, KvList, Notice, PageLoader } from "@/components/ui/primitives";
import { solid, useScheduleDoctors } from "@/features/appointments/schedule";
import { DOCTOR_STATUS_OPTIONS, DoctorFormModal } from "@/features/doctors/DoctorFormModal";
import { useAuth } from "@/lib/auth";
import { doctorName } from "@/lib/format";
import { useDoctors, useSaveClinic, useSetMyStatus, useSystemStatus } from "@/lib/queries";
import type { Doctor, DoctorStatus, SystemStatus } from "@/lib/types";
import { ConnectionsCard } from "./ConnectionsCard";
import { MessagingCard } from "./MessagingCard";
import { slotOptions, timezoneOptions } from "./options";

/* ---------- Clinic details ---------- */
function ClinicFormModal({ clinic, onClose }: { clinic: SystemStatus; onClose: () => void }) {
  const save = useSaveClinic();
  const [name, setName] = useState(clinic.clinic_name);
  const [timezone, setTimezone] = useState(clinic.timezone);
  const [slot, setSlot] = useState(clinic.default_slot_minutes);
  const [pharmacyEmail, setPharmacyEmail] = useState(clinic.pharmacy_email ?? "");
  const [pharmacyWhatsapp, setPharmacyWhatsapp] = useState(clinic.pharmacy_whatsapp ?? "");
  const [error, setError] = useState<string | null>(null);

  return (
    <Modal
      open
      onClose={onClose}
      size="lg"
      title="Edit clinic details"
      description="New bookings use this name as their location, and this length by default."
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="clinic-form" loading={save.isPending}>
            Save
          </Button>
        </>
      }
    >
      <form
        id="clinic-form"
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          save.mutate(
            { name: name.trim(), timezone, default_slot_minutes: slot, pharmacy_email: pharmacyEmail, pharmacy_whatsapp: pharmacyWhatsapp },
            { onSuccess: () => (toast.success("Clinic details updated"), onClose()), onError: (err) => setError(err.message) },
          );
        }}
      >
        {error && <Notice tone="red">{error}</Notice>}
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Clinic name" className="sm:col-span-2">
            <Input required maxLength={200} value={name} onChange={(e) => setName(e.target.value)} />
          </Field>
          <Field label="Timezone">
            <DropDown value={timezone} onChange={setTimezone} options={timezoneOptions(clinic.timezone)} />
          </Field>
          <Field label="Default appointment length">
            <DropDown value={String(slot)} onChange={(m) => setSlot(Number(m))} options={slotOptions(clinic.default_slot_minutes)} />
          </Field>
          <Field label="Pharmacy email" hint="Medicine requests go here">
            <Input type="email" maxLength={200} value={pharmacyEmail} onChange={(e) => setPharmacyEmail(e.target.value)} />
          </Field>
          <Field label="Pharmacy WhatsApp" hint="With the country code">
            <Input type="tel" maxLength={30} placeholder="+91 …" value={pharmacyWhatsapp} onChange={(e) => setPharmacyWhatsapp(e.target.value)} />
          </Field>
        </div>
      </form>
    </Modal>
  );
}

/* ---------- Doctors ---------- */
function DoctorTile({ d, color, onEdit, mine }: { d: Doctor; color?: string; onEdit?: () => void; mine: boolean }) {
  const setStatus = useSetMyStatus();
  return (
    <div className="flex min-w-0 flex-col gap-3.5 rounded-[18px] bg-sunk p-4">
      <div className="flex items-start justify-between gap-2.5">
        <span className="flex min-w-0 items-center gap-3">
          <Avatar name={d.full_name} color={color} />
          <span className="min-w-0 leading-snug">
            <strong className="block truncate font-semibold text-ink">{doctorName(d.full_name)}</strong>
            <small className="block truncate text-[13px] text-ink-faint">{d.specialty ?? d.department ?? "Specialty not set"}</small>
          </span>
        </span>
        {mine ? (
          <span className="shrink-0">
            <DropDown
              className="ps-date"
              aria-label="Your availability"
              value={d.status}
              onChange={(s) => setStatus.mutate(s as DoctorStatus, { onError: (e) => toast.error(e.message) })}
              options={DOCTOR_STATUS_OPTIONS}
            />
          </span>
        ) : (
          <DoctorStatusBadge status={d.status} />
        )}
      </div>
      <p className="flex min-w-0 items-center gap-2 text-[13px] text-ink-soft">
        <Mail className="h-4 w-4 shrink-0 text-ink-faint" />
        <span className="truncate">{d.email ?? "No email, so no calendar invites"}</span>
      </p>
      {onEdit && (
        <div className="mt-auto flex flex-wrap gap-2">
          <Button size="sm" variant="secondary" icon={Pencil} onClick={onEdit}>
            Edit profile
          </Button>
        </div>
      )}
    </div>
  );
}

/* ---------- Page ---------- */
export function ClinicProfilePage() {
  const { user, isAdmin } = useAuth();
  const { data } = useSystemStatus();
  const { data: doctors } = useDoctors();
  const { doctors: coloured } = useScheduleDoctors();
  /** The doctor's colour on the schedule. */
  const colorOf = (id: string) => {
    const found = coloured.find((c) => c.id === id);
    return found && solid(found);
  };
  const [editingClinic, setEditingClinic] = useState(false);
  const [doctor, setDoctor] = useState<Doctor | "new" | null>(null);

  return (
    <>
      <TopbarSlot>
        <div className="min-w-0 flex-1 px-1">
          <h1 className="truncate font-display text-[28px] font-medium leading-[1.15] tracking-[-0.02em] text-ink">Clinic Profile</h1>
          <p className="truncate text-[13px] text-ink-soft">{data ? `${data.clinic_name} · ` : ""}Clinic details, doctors and integrations</p>
        </div>
      </TopbarSlot>
      {!data || !doctors ? (
        <PageLoader />
      ) : (
        <div className="grid gap-4">
          <Card>
            <CardHeader
              icon={Building2}
              title="Clinic details"
              actions={
                isAdmin && (
                  <Button size="sm" variant="secondary" icon={Pencil} onClick={() => setEditingClinic(true)}>
                    Edit
                  </Button>
                )
              }
            />
            <div className="px-[22px] pb-[22px]">
              <KvList
                rows={[
                  ["Name", data.clinic_name],
                  ["Timezone", data.timezone],
                  ["Default slot", `${data.default_slot_minutes} minutes`],
                  ["Pharmacy", [data.pharmacy_email, data.pharmacy_whatsapp].filter(Boolean).join(", ")],
                ]}
              />
            </div>
          </Card>

          <Card>
            <CardHeader
              icon={Stethoscope}
              title="Doctors"
              subtitle="Everyone who sees patients here"
              actions={
                isAdmin && (
                  <Button size="sm" icon={UserPlus} onClick={() => setDoctor("new")}>
                    Add doctor
                  </Button>
                )
              }
            />
            {doctors.length ? (
              <div className="grid gap-3.5 px-[22px] pb-[22px] sm:grid-cols-2">
                {doctors.map((d) => (
                  <DoctorTile key={d.id} d={d} color={colorOf(d.id)} mine={user?.doctor?.id === d.id} onEdit={isAdmin ? () => setDoctor(d) : undefined} />
                ))}
              </div>
            ) : (
              <EmptyState icon={Stethoscope} title="No doctors yet" />
            )}
          </Card>

          <ConnectionsCard data={data} />

          <MessagingCard data={data} />
        </div>
      )}
      {editingClinic && data && <ClinicFormModal clinic={data} onClose={() => setEditingClinic(false)} />}
      {doctor && <DoctorFormModal doctor={doctor === "new" ? undefined : doctor} onClose={() => setDoctor(null)} />}
    </>
  );
}
