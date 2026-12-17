import { ChevronRight, KeyRound, MessageSquare, ShieldCheck } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router-dom";
import { ADMIN_PAGES } from "@/app/navigation";
import { Avatar, Button, Card, CardHeader, IconBadge, KvList, PageHeader, PageLoader } from "@/components/ui/primitives";
import { ChangePasswordModal } from "@/features/account/ChangePasswordModal";
import { useAuth } from "@/lib/auth";
import { doctorName } from "@/lib/format";
import { useDoctors, useSystemStatus } from "@/lib/queries";
import type { Contact } from "@/lib/types";

const CONTACTS: [string, keyof Contact][] = [
  ["Email", "email"],
  ["WhatsApp", "whatsapp_number"],
  ["Phone", "phone_number"],
];

/** Bookings go to the doctor they're with, so this lists every doctor's contacts. */
function Notifications() {
  const { data } = useDoctors();
  const people = data ?? [];
  return (
    <Card>
      <CardHeader icon={MessageSquare} title="Notifications" subtitle="Where bookings and requests reach the clinic" />
      <div className="px-[22px] pb-[22px]">
        <KvList rows={CONTACTS.map(([label, key]) => [label, [...new Set(people.map((d) => d[key]).filter(Boolean))].join(", ")])} />
      </div>
    </Card>
  );
}

function AdminTools() {
  return (
    <Card className="mt-4">
      <CardHeader icon={ShieldCheck} title="Admin tools" subtitle="Run the clinic" />
      <ul className="grid gap-2.5 px-[22px] pb-[22px] sm:grid-cols-2">
        {ADMIN_PAGES.map((p) => (
          <li key={p.to}>
            <Link to={p.to} className="group flex items-center gap-3 rounded-[18px] bg-sunk px-4 py-3.5 transition-colors hover:bg-brand-50">
              <IconBadge icon={p.icon} className="!bg-surface ring-1 ring-inset ring-line" />
              <span className="min-w-0 flex-1">
                <strong className="block font-semibold text-ink">{p.label}</strong>
                <span className="block text-[13px] text-ink-soft">{p.description}</span>
              </span>
              <ChevronRight className="h-4 w-4 shrink-0 text-ink-faint" aria-hidden />
            </Link>
          </li>
        ))}
      </ul>
    </Card>
  );
}

export function SettingsPage() {
  const { user, isAdmin } = useAuth();
  const { data, isLoading } = useSystemStatus();
  const [changing, setChanging] = useState(false);
  if (isLoading || !data || !user) return <PageLoader />;
  const name = user.role === "doctor" ? doctorName(user.full_name) : user.full_name;

  return (
    <>
      <PageHeader title="Settings" subtitle={`${data.clinic_name} · Your login and notifications`} />
      <div className="grid items-start gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader
            icon={KeyRound}
            title="Your login"
            actions={
              <Button variant="secondary" size="sm" onClick={() => setChanging(true)}>
                {user.has_password ? "Change password" : "Set a password"}
              </Button>
            }
          />
          <div className="px-[22px] pb-[22px]">
            <div className="mb-3 flex items-center gap-3">
              <Avatar name={user.full_name} size="lg" />
              <span className="min-w-0 leading-snug">
                <strong className="block truncate font-semibold text-ink">{name}</strong>
                <small className="block truncate text-[13px] text-ink-faint">{user.email}</small>
              </span>
            </div>
            <KvList
              rows={[
                ["Name", name],
                ["Email", user.email],
              ]}
            />
          </div>
        </Card>
        <Notifications />
      </div>
      {isAdmin && <AdminTools />}
      {changing && <ChangePasswordModal onClose={() => setChanging(false)} />}
    </>
  );
}
