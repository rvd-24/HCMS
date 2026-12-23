// The clinic's own WhatsApp and Google accounts: what each one needs, how to connect it, and
// how it's doing. Messages and bookings only ever go out through the clinic's own accounts.
import { CalendarDays, ChevronDown, ExternalLink, MessageCircle, MessageSquare, RefreshCw, ScanText, type LucideIcon } from "lucide-react";
import { useState, type ReactNode } from "react";
import { toast } from "sonner";
import { Badge, Button, Card, CardHeader, Code, Field, Input, KvList, Notice, PageLoader, Segmented, TechDetails } from "@/components/ui/primitives";
import { requestGoogleCode } from "@/lib/google";
import { useAuth, useAuthConfig } from "@/lib/auth";
import { fmtDateTime, type Tone } from "@/lib/format";
import { useConnections, useWhatsAppTemplates, type WhatsAppForm } from "@/lib/queries";
import type { SystemStatus, WhatsAppConnection, WhatsAppTemplate } from "@/lib/types";

type Status = { tone: Tone; label: string };
const CONNECTED: Status = { tone: "green", label: "Connected" };
const NOT_SET_UP: Status = { tone: "slate", label: "Not set up" };

function Section({ icon: Icon, title, description, status, children }: { icon: LucideIcon; title: string; description: string; status: Status; children?: ReactNode }) {
  return (
    <li className="rounded-[18px] bg-sunk px-4 py-3.5">
      <div className="grid grid-cols-[44px_minmax(0,1fr)] items-start gap-x-3.5 gap-y-2 sm:grid-cols-[44px_minmax(0,1fr)_auto]">
        <span className="grid h-11 w-11 place-items-center rounded-xl bg-surface text-brand-700 ring-1 ring-inset ring-line">
          <Icon className="h-[18px] w-[18px]" />
        </span>
        <div className="min-w-0">
          <h3 className="font-display text-base font-semibold text-ink">{title}</h3>
          <p className="mt-0.5 text-[13px] text-ink-soft">{description}</p>
        </div>
        <span className="col-start-2 justify-self-start sm:col-start-auto">
          <Badge tone={status.tone}>{status.label}</Badge>
        </span>
      </div>
      {children && <div className="mt-3.5 rounded-[14px] bg-surface p-4 ring-1 ring-inset ring-line sm:p-5">{children}</div>}
    </li>
  );
}

function Guide({ steps }: { steps: { title: string; body: ReactNode; link?: [label: string, href: string] }[] }) {
  return (
    <ol className="grid gap-4">
      {steps.map((s, i) => (
        <li key={s.title} className="grid grid-cols-[24px_minmax(0,1fr)] gap-3">
          <span className="grid h-6 w-6 place-items-center rounded-full bg-brand-50 text-xs font-semibold text-brand-700">{i + 1}</span>
          <div className="min-w-0 text-[13px] leading-relaxed text-ink-soft">
            <h4 className="text-sm font-semibold leading-6 text-ink">{s.title}</h4>
            {s.body}
            {s.link && (
              <a href={s.link[1]} target="_blank" rel="noreferrer" className="mt-1 flex w-fit items-center gap-1.5 font-semibold text-brand-700 hover:underline">
                {s.link[0]} <ExternalLink className="h-3.5 w-3.5" aria-label="(opens in a new tab)" />
              </a>
            )}
          </div>
        </li>
      ))}
    </ol>
  );
}

const Items = ({ children }: { children: ReactNode }) => <ul className="my-1 list-disc space-y-0.5 pl-4">{children}</ul>;
/** A heading that opens and closes what's under it. */
function Fold({ title, aside, open, onToggle, small, children }: { title: ReactNode; aside?: ReactNode; open?: boolean; onToggle?: (open: boolean) => void; small?: boolean; children: ReactNode }) {
  return (
    <details className="group/fold" open={open} onToggle={(e) => e.target === e.currentTarget && onToggle?.(e.currentTarget.open)}>
      <summary
        className={`flex min-h-10 cursor-pointer list-none items-center gap-3 rounded-lg [&::-webkit-details-marker]:hidden ${
          small ? "px-3.5 py-2 text-sm font-semibold text-ink" : "font-display text-[15px] font-semibold text-ink"
        }`}
      >
        <span className="min-w-0 flex-1">{title}</span>
        {aside}
        {/* Only this fold's own chevron turns, not those of folds inside it. */}
        <ChevronDown className="h-4 w-4 shrink-0 text-ink-faint transition-transform [details[open]>summary>&]:rotate-180" aria-hidden />
      </summary>
      <div className={small ? "px-3.5 pb-3.5" : "pb-1 pt-2.5"}>{children}</div>
    </details>
  );
}
const Heading = ({ children }: { children: ReactNode }) => <h4 className="mb-3.5 font-display text-[15px] font-semibold text-ink">{children}</h4>;

/* ---------- WhatsApp ---------- */
type Via = "twilio" | "meta";
type Step = Parameters<typeof Guide>[0]["steps"][number];

const VERIFICATION = (
  <>
    Meta asks for an official document showing the same legal name and address. In India these are commonly accepted:
    <Items>
      <li>GST registration certificate</li>
      <li>Udyam (MSME) registration certificate</li>
      <li>Shop and Establishment licence</li>
      <li>Certificate of incorporation, for a company</li>
    </Items>
  </>
);
const BUSINESS_ACCOUNT: Step = {
  title: "Meta business account",
  body: (
    <>
      Create one for the clinic, or use the one it already has. Enter these exactly as they appear on your documents:
      <Items>
        <li>Legal business name</li>
        <li>Business address and phone number</li>
        <li>Business email and website</li>
      </Items>
    </>
  ),
  link: ["Open Meta Business Settings", "https://business.facebook.com/latest/settings"],
};
const NUMBER: Step = {
  title: "Phone number and display name",
  body: "Use a number the clinic owns that can receive an SMS or a call, and that isn’t already in use on WhatsApp. Patients see the display name, so use the clinic’s name. Meta reviews it.",
};

const STEPS: Record<Via, Step[]> = {
  twilio: [
    {
      title: "Twilio account",
      body: "Use a paid account, not a trial. Twilio’s bill includes Meta’s message fees. Each clinic needs its own Twilio account or subaccount, because one account holds one WhatsApp business.",
      link: ["Open Twilio Console", "https://console.twilio.com"],
    },
    BUSINESS_ACCOUNT,
    {
      title: "Business verification",
      body: <>In Business Settings, open Security Centre and start verification. It can take several weeks. {VERIFICATION}</>,
    },
    NUMBER,
    {
      title: "WhatsApp sender",
      body: "In Twilio Console, open Messaging, then Senders, then WhatsApp senders, and create one. Twilio opens Meta’s sign-up window, where you choose the business account and number. The sender has to show as online.",
    },
    { title: "Account SID and Auth Token", body: "Both are on the home page of Twilio Console, under Account Info." },
  ],
  meta: [
    BUSINESS_ACCOUNT,
    {
      title: "Business verification",
      body: (
        <>
          In Business Settings, open Security Centre and start verification. {VERIFICATION}
          New accounts can message 250 people a day. Verification is one way to raise that to 2,000.
        </>
      ),
    },
    NUMBER,
    {
      title: "Meta app with WhatsApp",
      body: "Create an app, add WhatsApp to it and add your phone number. Its API Setup page shows the WhatsApp Business Account ID and the Phone number ID you need below.",
      link: ["Open Meta for Developers", "https://developers.facebook.com/apps"],
    },
    {
      title: "Permanent access token",
      body: (
        <>
          In Business Settings, open System users and add one. Assign it your app and your WhatsApp account with full control, then generate a token that never
          expires with these permissions:
          <Items>
            <li>
              <Code>whatsapp_business_messaging</Code>
            </li>
            <li>
              <Code>whatsapp_business_management</Code>
            </li>
          </Items>
        </>
      ),
    },
    {
      title: "Payment method",
      body: "Meta charges the clinic directly. Add a card in WhatsApp Manager so messages aren’t stopped. Many Indian credit cards are declined; if yours is, connect through Twilio instead.",
      link: ["Open WhatsApp Manager", "https://business.facebook.com/latest/whatsapp_manager"],
    },
  ],
};

function WhatsAppSetup({ template }: { template: string }) {
  const [via, setVia] = useState<Via>("twilio");
  return (
    <div className="grid grid-cols-1 gap-5">
      <div>
        <Heading>How will the clinic connect?</Heading>
        <Segmented
          label="Connect WhatsApp through"
          value={via}
          onChange={setVia}
          options={[
            { value: "twilio", label: "Through Twilio" },
            { value: "meta", label: "Directly with Meta" },
          ]}
        />
        <p className="mt-2.5 text-[13px] text-ink-soft">
          {via === "twilio"
            ? "The clinic pays Twilio, so it doesn’t need a card on file with Meta. Twilio adds a small fee to each message."
            : "The clinic pays Meta, with no fee on top. Meta needs a card it accepts."}
        </p>
      </div>
      <div className="border-t border-line pt-4">
        <Fold key={via} title="What you need" open>
          <Guide steps={STEPS[via]} />
        </Fold>
      </div>
      <div className="border-t border-line pt-4">
        <Fold title="The message Meta has to approve">
          <p className="mb-3 text-[13px] text-ink-soft">
            WhatsApp only lets a clinic write first with approved wording. Connecting submits this message, and Prescript fills in the details each time:
          </p>
          <Bubble text={template} />
        </Fold>
      </div>
      <div className="border-t border-line pt-5">
        <WhatsAppFields key={via} via={via} />
      </div>
    </div>
  );
}

function WhatsAppFields({ via }: { via: Via }) {
  const { connectWhatsApp } = useConnections();
  const [form, setForm] = useState({ account_sid: "", number: "", account_id: "", phone_number_id: "", token: "", pin: "" });
  const field = (key: keyof typeof form) => ({
    value: form[key],
    onChange: (e: React.ChangeEvent<HTMLInputElement>) => setForm((f) => ({ ...f, [key]: e.target.value })),
    autoComplete: "off",
  });
  const ids = { inputMode: "numeric" as const, pattern: "\\s*\\d{5,25}\\s*", title: "Digits only" };
  const body = (): WhatsAppForm =>
    via === "twilio"
      ? { via, account_sid: form.account_sid, token: form.token, number: form.number }
      : { via, account_id: form.account_id, phone_number_id: form.phone_number_id, token: form.token, pin: form.pin || null };
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        connectWhatsApp.mutate(body(), { onSuccess: () => toast.success("WhatsApp connected") });
      }}
    >
      <Heading>Connection details</Heading>
      {connectWhatsApp.error && (
        <div className="mb-4">
          <Notice tone="red">{connectWhatsApp.error.message}</Notice>
        </div>
      )}
      <div className="grid gap-4 sm:grid-cols-2">
        {via === "twilio" ? (
          <>
            <Field label="Account SID" hint="Starts with AC">
              <Input required pattern="\s*AC[0-9a-fA-F]{32}\s*" title="AC followed by 32 letters and digits" {...field("account_sid")} />
            </Field>
            <Field label="Auth Token" hint="Stored encrypted and never shown again">
              <Input required type="password" minLength={20} {...field("token")} />
            </Field>
            <Field label="WhatsApp number" hint="The sender’s number, with + and the country code">
              <Input required type="tel" placeholder="+91 98765 43210" pattern="\s*\+[\d\s\(\)\-]{8,22}" title="+ and the country code, then the number" {...field("number")} />
            </Field>
          </>
        ) : (
          <>
            <Field label="WhatsApp Business Account ID" hint="From step 4">
              <Input required {...ids} {...field("account_id")} />
            </Field>
            <Field label="Phone number ID" hint="From step 4. This isn’t the phone number itself.">
              <Input required {...ids} {...field("phone_number_id")} />
            </Field>
            <Field label="Access token" hint="From step 5. Stored encrypted and never shown again.">
              <Input required type="password" minLength={20} {...field("token")} />
            </Field>
            <Field label="Two-step PIN" hint="6 digits. The number’s existing PIN, or choose a new one and note it down.">
              <Input inputMode="numeric" pattern="\d{6}" title="6 digits" maxLength={6} {...field("pin")} />
            </Field>
          </>
        )}
      </div>
      <div className="mt-5 flex flex-wrap items-center gap-x-4 gap-y-2">
        <Button type="submit" loading={connectWhatsApp.isPending}>
          Connect WhatsApp
        </Button>
        <p className="min-w-0 flex-1 basis-64 text-[13px] text-ink-soft">
          {via === "twilio" ? "This submits the message above for approval." : "This switches the number on and submits the message above for approval."}
        </p>
      </div>
    </form>
  );
}

/** A template's text as WhatsApp shows it: *bold* and line breaks. */
function Bubble({ text, buttons = [] }: { text: string; buttons?: string[] }) {
  return (
    <div className="max-w-md">
      <p className="whitespace-pre-line rounded-2xl rounded-tl-md bg-brand-50 px-4 py-3 text-[13px] leading-relaxed text-ink">
        {text.split(/\*([^*\n]+)\*/).map((part, i) => (i % 2 ? <strong key={i}>{part}</strong> : part))}
      </p>
      {buttons.length > 0 && (
        <ul aria-label="Buttons" className="mt-1.5 flex flex-wrap gap-1.5">
          {buttons.map((b) => (
            <li key={b} className="rounded-full bg-surface px-3 py-1 text-xs font-semibold text-brand-700 ring-1 ring-inset ring-line-2">
              {b}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

const words = (code: string | null) => (code ? code[0].toUpperCase() + code.slice(1).toLowerCase().replace(/[_:]/g, " ") : "Unknown");
const good = (label: string): Status => ({ tone: "green", label });
const wait = (label: string): Status => ({ tone: "amber", label });
const bad = (label: string): Status => ({ tone: "red", label });
const review = (code: string | null): Status =>
  code === "APPROVED" || code === "AVAILABLE_WITHOUT_REVIEW" ? good("Approved") : code?.startsWith("PENDING") ? wait("In review") : code === "REJECTED" || code === "DECLINED" ? bad("Turned down") : wait(words(code));
const verification = (code: string): Status =>
  code === "verified" ? good("Verified") : code === "not_verified" || code === "pending_submission" ? wait("Not verified yet") : code === "pending" ? wait("In review") : code === "failed" || code === "rejected" ? bad(words(code)) : wait(words(code));
const Pill = ({ status }: { status: Status }) => <Badge tone={status.tone}>{status.label}</Badge>;

function TemplateRow({ t }: { t: WhatsAppTemplate }) {
  return (
    <li className="rounded-[14px] bg-sunk">
      <Fold
        small
        title={
          <span className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
            {t.used ? "Clinic update" : words(t.name)}
            {t.used && <Badge tone="blue" dot={false}>Sent by Prescript</Badge>}
          </span>
        }
        aside={<Pill status={review(t.status)} />}
      >
        <Bubble text={t.example} buttons={t.buttons} />
        {t.reason && <p className="mt-2.5 break-words text-[13px] text-danger">{t.reason}</p>}
      </Fold>
    </li>
  );
}

function Templates({ via }: { via: Via }) {
  const [open, setOpen] = useState(false);
  const { data, error, isLoading } = useWhatsAppTemplates(open);
  return (
    <Fold
      title="Message templates"
      aside={data && <span className="text-[13px] font-medium text-ink-faint">{data.length}</span>}
      onToggle={setOpen}
    >
      {isLoading ? (
        <PageLoader />
      ) : error ? (
        <Notice tone="red">{error.message}</Notice>
      ) : (
        data && (
          <>
            <p className="mb-3 text-[13px] text-ink-soft">
              Everything in the clinic’s {via === "twilio" ? "Twilio" : "WhatsApp"} account, shown with sample details. Clinic Profile, Patient messaging shows the ones Prescript sends to patients.
            </p>
            <ul className="grid grid-cols-1 gap-2">
              {data.map((t) => (
                <TemplateRow key={t.name} t={t} />
              ))}
            </ul>
          </>
        )
      )}
    </Fold>
  );
}

function WhatsAppDetails({ w, isAdmin }: { w: WhatsAppConnection; isAdmin: boolean }) {
  const { checkWhatsApp } = useConnections();
  const provider = w.via === "twilio" ? "Twilio" : "Meta";
  return (
    <>
      {!w.ready && (
        <div className="mb-3">
          <Notice tone="amber">
            {w.template_problem
              ? `The message template couldn’t be submitted for approval. ${w.template_problem}`
              : w.template === "REJECTED"
                ? "Meta turned down the message template, so messages can’t go out. The reason is under Message templates."
                : !w.on
                  ? `The number isn’t online yet, so messages can’t go out. Finish setting it up in ${provider}.`
                  : "Messages start going out once Meta approves the message template."}
          </Notice>
        </div>
      )}
      <KvList
        rows={[
          ["Connected through", provider],
          ["Number", w.number],
          [
            "Display name",
            <span className="flex flex-wrap items-center gap-2">
              {w.display_name ?? "—"} {w.name_status && <Pill status={review(w.name_status)} />}
            </span>,
          ],
          ["Number status", <Pill status={w.on ? good("Online") : wait(words(w.number_status))} />],
          ...(w.verification ? ([["Business verification", <Pill status={verification(w.verification)} />]] as [string, ReactNode][]) : []),
          ["Message template", <Pill status={review(w.template)} />],
          ["Last checked", fmtDateTime(w.checked_at)],
        ]}
      />
      {isAdmin && (
        <>
          <div className="mt-2 border-t border-line pt-3">
            <Templates via={w.via} />
          </div>
          <div className="mt-4 flex flex-wrap gap-2">
            <Button
              size="sm"
              variant="secondary"
              icon={RefreshCw}
              loading={checkWhatsApp.isPending}
              onClick={() => checkWhatsApp.mutate(undefined, { onSuccess: () => toast.success("Status updated"), onError: (e) => toast.error(e.message) })}
            >
              Check status
            </Button>
            <Disconnect provider="whatsapp" name="WhatsApp" effect={`Patients stop getting WhatsApp messages. Your ${provider} account stays as it is.`} />
          </div>
        </>
      )}
    </>
  );
}

/* ---------- Google ---------- */
const GOOGLE_STEPS = [
  {
    title: "The clinic’s Google account",
    body: "Gmail or Google Workspace. Bookings are added to its main calendar, and emails are sent from its address.",
  },
  {
    title: "Two permissions",
    body: (
      <>
        Google’s window asks for both. Tick each box:
        <Items>
          <li>See and change events on calendars you own, to add bookings and invite the patient and doctor</li>
          <li>Send email on your behalf, for booking emails and the treatment-history PDF</li>
        </Items>
        Prescript can’t read the clinic’s emails.
      </>
    ),
  },
];

function GoogleConnect({ available }: { available: boolean }) {
  const { user } = useAuth();
  const { data: config } = useAuthConfig();
  const { connectGoogle } = useConnections();
  const [error, setError] = useState<string | null>(null);
  const [waiting, setWaiting] = useState(false);
  const clientId = config?.google_client_id;

  if (!available)
    return (
      <Notice tone="slate">
        Connecting Google isn’t available yet.
        <TechDetails>
          Set <Code>GOOGLE_SIGNIN_CLIENT_SECRET</Code> on the server.
        </TechDetails>
      </Notice>
    );

  const connect = async () => {
    setError(null);
    setWaiting(true);
    try {
      const code = await requestGoogleCode(clientId!, user?.email);
      if (!code) return; // they closed the window
      await connectGoogle.mutateAsync(code);
      toast.success("Google connected");
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setWaiting(false);
    }
  };
  return (
    <>
      {error && (
        <div className="mb-4">
          <Notice tone="red">{error}</Notice>
        </div>
      )}
      <Button onClick={() => void connect()} loading={waiting} disabled={!clientId}>
        Connect Google
      </Button>
    </>
  );
}

function Disconnect({ provider, name, effect }: { provider: "google" | "whatsapp"; name: string; effect: string }) {
  const { disconnect } = useConnections();
  const [asking, setAsking] = useState(false);
  if (!asking)
    return (
      <Button size="sm" variant="ghost" onClick={() => setAsking(true)}>
        Disconnect
      </Button>
    );
  return (
    <div className="flex flex-wrap items-center gap-2 text-[13px] text-ink-soft">
      <span>{effect}</span>
      <Button
        size="sm"
        variant="danger"
        loading={disconnect.isPending}
        onClick={() => disconnect.mutate(provider, { onSuccess: () => toast.success(`${name} disconnected`), onError: (e) => toast.error(e.message) })}
      >
        Disconnect {name}
      </Button>
      <Button size="sm" variant="ghost" onClick={() => setAsking(false)}>
        Keep it
      </Button>
    </div>
  );
}

/* ---------- Card ---------- */
export function ConnectionsCard({ data }: { data: SystemStatus }) {
  const { isAdmin } = useAuth();
  const { whatsapp, google } = data.connections;
  return (
    <Card>
      <CardHeader icon={MessageSquare} title="Notifications and automation" subtitle="Messages and bookings go out from the clinic’s own accounts." />
      <div className="grid grid-cols-1 gap-3.5 px-[22px] pb-[22px]">
        {!data.email_enabled ? (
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
        <ul className="grid grid-cols-1 gap-3.5">
          <Section
            icon={MessageCircle}
            title="WhatsApp"
            description="Booking updates to patients and doctors, from the clinic’s own WhatsApp number."
            status={!whatsapp ? NOT_SET_UP : whatsapp.ready ? CONNECTED : { tone: "amber", label: whatsapp.on ? "Waiting for approval" : "Not online yet" }}
          >
            {whatsapp ? (
              <WhatsAppDetails w={whatsapp} isAdmin={isAdmin} />
            ) : (
              isAdmin && <WhatsAppSetup template={data.whatsapp_template} />
            )}
          </Section>
          <Section
            icon={CalendarDays}
            title="Google Calendar and Gmail"
            description="A calendar event with invites for every booking, and booking emails from the clinic’s address."
            status={!google ? NOT_SET_UP : data.email_enabled ? CONNECTED : { tone: "amber", label: "Connected · paused" }}
          >
            {google ? (
              <>
                <KvList
                  rows={[
                    ["Account", google.email],
                    ["Connected", fmtDateTime(google.connected_at)],
                  ]}
                />
                {isAdmin && (
                  <div className="mt-4">
                    <Disconnect provider="google" name="Google" effect="Booking emails and calendar events stop." />
                  </div>
                )}
              </>
            ) : isAdmin && (
              <div className="grid grid-cols-1 gap-6">
                <div>
                  <Heading>What you need from Google</Heading>
                  <Guide steps={GOOGLE_STEPS} />
                </div>
                <div>
                  <GoogleConnect available={data.google_connect_available} />
                </div>
              </div>
            )}
          </Section>
          <Section
            icon={ScanText}
            title="Prescription reading"
            description="Reads uploaded case sheets so you only check and confirm. Included, nothing to set up."
            status={data.extraction_configured ? CONNECTED : { tone: "slate", label: "Off" }}
          />
        </ul>
      </div>
    </Card>
  );
}
