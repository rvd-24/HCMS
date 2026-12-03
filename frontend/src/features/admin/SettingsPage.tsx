import {
  Building2,
  CalendarDays,
  KeyRound,
  Mail,
  MessageCircle,
  MessageSquare,
  ScanText,
  Send,
  Users,
  type LucideIcon,
} from "lucide-react";
import type { ReactNode } from "react";
import { useState } from "react";
import { Avatar, Badge, Button, Card, CardHeader, Code, Notice, PageHeader, PageLoader, TechDetails } from "@/components/ui/primitives";
import { ROLE_LABEL } from "@/app/navigation";
import { ChangePasswordModal } from "@/features/account/ChangePasswordModal";
import { useAuth } from "@/lib/auth";
import { doctorName } from "@/lib/format";
import { useDoctors, useSystemStatus } from "@/lib/queries";
import type { Tone } from "@/lib/format";

/** Label / value rows separated by hairlines. */
function KvList({ rows }: { rows: [string, ReactNode][] }) {
  return (
    <dl className="grid">
      {rows.map(([label, value]) => (
        <div key={label} className="grid items-center gap-3 border-t border-line py-3 first:border-t-0 sm:grid-cols-[minmax(120px,180px)_minmax(0,1fr)]">
          <dt className="text-sm text-ink-soft">{label}</dt>
          <dd className="break-words font-semibold text-ink">{value || "—"}</dd>
        </div>
      ))}
    </dl>
  );
}

interface Channel {
  key: string;
  icon: LucideIcon;
  title: string;
  description: string;
  status: { tone: Tone; label: string };
  setup: ReactNode;
}

function ChannelRow({ c }: { c: Channel }) {
  return (
    <li className="grid grid-cols-[44px_minmax(0,1fr)] items-start gap-x-3.5 gap-y-2 rounded-[18px] bg-sunk px-4 py-3.5 sm:grid-cols-[44px_minmax(0,1fr)_auto]">
      <span className="grid h-11 w-11 place-items-center rounded-xl bg-surface text-brand-700 ring-1 ring-inset ring-line">
        <c.icon className="h-[18px] w-[18px]" />
      </span>
      <div className="min-w-0">
        <h3 className="font-display text-base font-semibold text-ink">{c.title}</h3>
        <p className="mt-0.5 text-[13px] text-ink-soft">{c.description}</p>
        <TechDetails summary="Setup">{c.setup}</TechDetails>
      </div>
      <span className="col-start-2 justify-self-start sm:col-start-auto">
        <Badge tone={c.status.tone}>{c.status.label}</Badge>
      </span>
    </li>
  );
}

const on = { tone: "green" as Tone, label: "Connected" };
const off = { tone: "slate" as Tone, label: "Not set up" };

/** Doctor's own view: where bookings and requests reach them. */
function MyNotifications() {
  const { user } = useAuth();
  const { data: doctors } = useDoctors();
  const me = doctors?.find((d) => d.id === user?.doctor?.id);
  if (!user?.doctor) return null;
  return (
    <Card>
      <CardHeader icon={MessageSquare} title="Notifications" subtitle="Where bookings and requests reach you" />
      <div className="grid gap-3 px-[22px] pb-[22px]">
        {me && !me.email && (
          <Notice tone="info">You don’t have an email address on file, so calendar invites can’t reach you. Ask your hospital admin to add one.</Notice>
        )}
        {me && (
          <KvList
            rows={[
              ["Email", me.email],
              ["WhatsApp", me.whatsapp_number],
              ["Phone", me.phone_number],
              ["Slack", me.slack_user_id],
              ["Teams", me.teams_upn],
            ]}
          />
        )}
      </div>
    </Card>
  );
}

export function SettingsPage() {
  const { user, isAdmin } = useAuth();
  const { data, isLoading } = useSystemStatus();
  const [pw, setPw] = useState(false);
  if (isLoading || !data) return <PageLoader />;

  const emailOn = data.email_enabled;
  const has = (k: string) => !!data.channels[k];
  const channels: Channel[] = [
    {
      key: "extraction",
      icon: ScanText,
      title: "Prescription reading",
      description: "Reads uploaded case sheets so staff only check and confirm.",
      status: data.extraction_configured ? on : off,
      setup: (
        <>
          Set <Code>OPENAI_API_KEY</Code> and <Code>OPENAI_MODEL</Code>, or <Code>AZURE_OPENAI_*</Code> as a fallback.
        </>
      ),
    },
    {
      key: "gmail",
      icon: Mail,
      title: "Gmail",
      description: "Sends booking emails and the treatment-history PDF.",
      status: has("gmail") ? (emailOn ? on : { tone: "amber", label: "Connected · paused" }) : off,
      setup: (
        <>
          Needs <Code>PRESCRIPT_EMAIL_ENABLED=true</Code>, then run <Code>uv run prescript google-auth</Code> once to authorise Gmail and Calendar.
        </>
      ),
    },
    {
      key: "calendar",
      icon: CalendarDays,
      title: "Google Calendar",
      description: "Creates a calendar event with invites for every booking.",
      status: data.google_calendar_configured ? (emailOn ? on : { tone: "amber", label: "Connected · paused" }) : off,
      setup: (
        <>
          Authorised together with Gmail by <Code>uv run prescript google-auth</Code>. Invites only go out while email is on.
        </>
      ),
    },
    {
      key: "outlook",
      icon: Mail,
      title: "Outlook",
      description: "Sends booking emails from a Microsoft 365 mailbox.",
      status: has("outlook") ? on : off,
      setup: (
        <>
          Set <Code>MS_GRAPH_TENANT_ID</Code>, <Code>MS_GRAPH_CLIENT_ID</Code>, <Code>MS_GRAPH_CLIENT_SECRET</Code> and <Code>MS_GRAPH_SENDER_UPN</Code> in <Code>.env</Code>.
        </>
      ),
    },
    {
      key: "slack",
      icon: MessageSquare,
      title: "Slack",
      description: "Direct messages for bookings and requests.",
      status: has("slack") ? on : off,
      setup: (
        <>
          Set <Code>SLACK_BOT_TOKEN</Code> in <Code>.env</Code>, and each person’s Slack member ID on their profile.
        </>
      ),
    },
    {
      key: "teams",
      icon: Users,
      title: "Microsoft Teams",
      description: "Chat messages for bookings and requests.",
      status: has("teams") ? on : off,
      setup: <>Uses the same Microsoft Graph app as Outlook.</>,
    },
    {
      key: "whatsapp",
      icon: MessageCircle,
      title: "WhatsApp",
      description: "Reminders and booking updates to patients’ phones.",
      status: has("whatsapp") ? on : off,
      setup: (
        <>
          Set <Code>WHATSAPP_TOKEN</Code> and <Code>WHATSAPP_PHONE_NUMBER_ID</Code> (and an approved template) in <Code>.env</Code>.
        </>
      ),
    },
  ];
  // Any channel the server reports that isn't described above still gets a row.
  for (const k of Object.keys(data.channels)) {
    if (!channels.some((c) => c.key === k))
      channels.push({ key: k, icon: Send, title: k[0].toUpperCase() + k.slice(1), description: "Notification channel.", status: has(k) ? on : off, setup: <>See the server’s <Code>.env</Code>.</> });
  }

  return (
    <>
      <PageHeader title="Settings" subtitle={`${data.clinic_name} · ${isAdmin ? "Clinic configuration and integrations" : "Your account"}`} />
      <div className="grid items-start gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader icon={KeyRound} title="Your account" actions={<Button variant="secondary" size="sm" onClick={() => setPw(true)}>Change password</Button>} />
          <div className="px-[22px] pb-[22px]">
            <div className="mb-3 flex items-center gap-3">
              <Avatar name={user?.full_name ?? "?"} size="lg" />
              <span className="min-w-0 leading-snug">
                <strong className="block truncate font-semibold text-ink">{user?.role === "doctor" ? doctorName(user.full_name) : user?.full_name}</strong>
                <small className="block truncate text-[13px] text-ink-faint">{user?.email}</small>
              </span>
            </div>
            <KvList
              rows={[
                ["Name", user?.role === "doctor" ? doctorName(user.full_name) : user?.full_name],
                ["Email", user?.email],
                ["Role", user ? ROLE_LABEL[user.role] : ""],
              ]}
            />
          </div>
        </Card>
        {isAdmin ? (
          <Card>
            <CardHeader icon={Building2} title="Clinic" />
            <div className="px-[22px] pb-[22px]">
              <KvList
                rows={[
                  ["Name", data.clinic_name],
                  ["Timezone", data.timezone],
                  ["Default slot", `${data.default_slot_minutes} minutes`],
                ]}
              />
              <TechDetails summary="How to change these">
                They’re set on the server. Update <Code>CLINIC_NAME</Code>, <Code>CLINIC_TIMEZONE</Code> and <Code>DEFAULT_SLOT_MINUTES</Code> in <Code>.env</Code>.
              </TechDetails>
            </div>
          </Card>
        ) : (
          <MyNotifications />
        )}
      </div>

      {isAdmin && (
        <Card className="mt-4">
          <CardHeader icon={MessageSquare} title="Notifications and automation" subtitle="Every channel that’s set up is tried for each recipient." />
          <div className="grid gap-3.5 px-[22px] pb-[22px]">
            {!emailOn ? (
              <Notice tone="amber">
                <strong className="font-bold">Email is off.</strong> No emails or calendar invites are being sent.
                {data.email_redirect && ` When it’s turned on, all email goes to ${data.email_redirect}.`}
                <TechDetails>
                  Set <Code>PRESCRIPT_EMAIL_ENABLED=true</Code> in <Code>.env</Code>.
                </TechDetails>
              </Notice>
            ) : (
              data.email_redirect && (
                <Notice tone="info">
                  <strong className="font-bold">Email is on, but redirected.</strong> Every email and calendar invite goes to {data.email_redirect}.
                </Notice>
              )
            )}
            <ul className="grid gap-2.5">
              {channels.map((c) => (
                <ChannelRow key={c.key} c={c} />
              ))}
            </ul>
          </div>
        </Card>
      )}
      {pw && <ChangePasswordModal onClose={() => setPw(false)} />}
    </>
  );
}
