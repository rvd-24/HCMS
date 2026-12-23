// WhatsApp messages with patients: turning them on, what the assistant may say, and the templates.
import { ChevronDown, MessageCircle, Pencil, Plus, Trash2 } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { Link, useLocation } from "react-router-dom";
import { toast } from "sonner";
import { DatePicker } from "@/components/ui/DatePicker";
import { DropDown } from "@/components/ui/DropDown";
import { Modal } from "@/components/ui/overlays";
import { Badge, Button, Card, CardHeader, Field, Input, KvList, Notice, Spinner, Textarea, Toggle } from "@/components/ui/primitives";
import { doctorName, fmtDate, type Tone } from "@/lib/format";
import { useDoctors, useMessagingActions, useMessagingSetup } from "@/lib/queries";
import type { MessagingConfig, MessagingSetup, SystemStatus, VisitType } from "@/lib/types";

const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const TEMPLATE_STATUS: Record<string, { label: string; tone: Tone }> = {
  APPROVED: { label: "Approved", tone: "green" },
  PENDING: { label: "In review", tone: "amber" },
  RECEIVED: { label: "In review", tone: "amber" },
  REJECTED: { label: "Rejected", tone: "red" },
  PAUSED: { label: "Paused by WhatsApp", tone: "red" },
  DISABLED: { label: "Disabled by WhatsApp", tone: "red" },
  NOT_SUBMITTED: { label: "Not submitted", tone: "slate" },
};
const templateStatus = (s: string) => TEMPLATE_STATUS[s] ?? { label: s.toLowerCase().replace(/_/g, " "), tone: "slate" as Tone };

/* ---------- Settings form ---------- */
function Part({ title, hint, children }: { title: string; hint?: string; children: ReactNode }) {
  return (
    <fieldset className="border-t border-line pt-5 first:border-t-0 first:pt-0">
      <legend className="float-left w-full font-display text-base font-semibold text-ink">{title}</legend>
      {hint && <p className="clear-both pt-0.5 text-[13px] text-ink-soft">{hint}</p>}
      <div className="clear-both space-y-4 pt-3">{children}</div>
    </fieldset>
  );
}

function RemoveButton({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button type="button" aria-label={label} data-tip={label} onClick={onClick} className="grid h-11 w-11 shrink-0 place-items-center rounded-full text-ink-soft hover:bg-danger-bg hover:text-danger">
      <Trash2 className="h-4 w-4" />
    </button>
  );
}

function VisitTypeFields({ v, onChange, onRemove }: { v: VisitType; onChange: (patch: Partial<VisitType>) => void; onRemove: () => void }) {
  const extras = [v.prep_steps && "preparation", v.aftercare && "aftercare", v.checkin && "check-in"].filter(Boolean).join(", ");
  return (
    <details open={!v.name} className="group/visit rounded-[14px] bg-sunk px-4">
      <summary className="flex min-h-12 cursor-pointer list-none items-center gap-3 [&::-webkit-details-marker]:hidden">
        <span className="min-w-0 flex-1 truncate text-sm font-semibold text-ink">{v.name || "New kind of visit"}</span>
        {extras && <span className="truncate text-xs text-ink-soft">{extras}</span>}
        <ChevronDown className="h-4 w-4 shrink-0 text-ink-faint transition-transform group-open/visit:rotate-180" aria-hidden />
      </summary>
      <div className="space-y-4 pb-4 pt-1">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Name" hint="Patients pick it from a list">
            <Input required maxLength={24} value={v.name} onChange={(e) => onChange({ name: e.target.value })} />
          </Field>
          <Field label="How messages refer to it" hint={`“Your ${v.called || v.name.toLowerCase() || "visit"} with Dr. Rao is booked.” Keep it general.`}>
            <Input maxLength={60} value={v.called} onChange={(e) => onChange({ called: e.target.value })} />
          </Field>
        </div>
        <Field label="Steps before the visit" hint="Offered three days before. Leave empty if there’s nothing to prepare.">
          <Textarea rows={3} maxLength={3000} placeholder={"1. Eat a light meal two hours before.\n2. Bring your earlier X-rays."} value={v.prep_steps} onChange={(e) => onChange({ prep_steps: e.target.value })} />
        </Field>
        <Field label="One-line reminder" hint="Added to the message the day before">
          <Input maxLength={200} value={v.prep_line} onChange={(e) => onChange({ prep_line: e.target.value.replace(/\s+/g, " ") })} />
        </Field>
        <Field label="Care after the visit" hint="Offered when you mark the visit as completed">
          <Textarea rows={3} maxLength={3000} value={v.aftercare} onChange={(e) => onChange({ aftercare: e.target.value })} />
        </Field>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Toggle checked={v.checkin} onChange={(checkin) => onChange({ checkin })} label="Ask how they are two days later" />
          <Button size="sm" variant="ghost" icon={Trash2} onClick={onRemove} type="button">
            Remove
          </Button>
        </div>
      </div>
    </details>
  );
}

const replaceAt = <T,>(list: T[], i: number, patch: Partial<T>) => list.map((x, n) => (n === i ? { ...x, ...patch } : x));

function MessagingForm({ config, onClose }: { config: MessagingConfig; onClose: () => void }) {
  const { save } = useMessagingActions();
  const { data: doctors } = useDoctors();
  const [form, setForm] = useState(config);
  const [error, setError] = useState<string | null>(null);
  const set = (patch: Partial<MessagingConfig>) => setForm((f) => ({ ...f, ...patch }));
  const text = (k: "phone" | "address" | "maps_url" | "privacy_url" | "facts") => ({ value: form[k], onChange: (e: { target: { value: string } }) => set({ [k]: e.target.value }) });

  return (
    <Modal
      open
      onClose={onClose}
      size="lg"
      title="Patient messaging settings"
      description="The assistant answers with these details, and offers only times that are free."
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="messaging-form" loading={save.isPending}>
            Save
          </Button>
        </>
      }
    >
      <form
        id="messaging-form"
        className="space-y-6"
        onSubmit={(e) => {
          e.preventDefault();
          if (form.time_off.some((t) => !t.start || !t.end)) return setError("Pick both dates for each time away, or remove it.");
          save.mutate(form, { onSuccess: () => (toast.success("Messaging settings saved"), onClose()), onError: (err) => setError(err.message) });
        }}
      >
        {error && <Notice tone="red">{error}</Notice>}
        <Part title="Clinic information" hint="Patients see these in messages.">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Phone for patients to call">
              <Input type="tel" required maxLength={40} placeholder="+91 …" {...text("phone")} />
            </Field>
            <Field label="Google Maps link" hint="Needed for the message on the day of the visit">
              <Input type="url" pattern="https://.*" title="A link that starts with https://" maxLength={500} placeholder="https://maps.app.goo.gl/…" {...text("maps_url")} />
            </Field>
            <Field label="Address" className="sm:col-span-2">
              <Input required maxLength={300} {...text("address")} />
            </Field>
            <Field label="Privacy policy link" hint="Optional. Shown when a patient first writes." className="sm:col-span-2">
              <Input type="url" pattern="https://.*" title="A link that starts with https://" maxLength={500} placeholder="https://…" {...text("privacy_url")} />
            </Field>
          </div>
        </Part>

        <Part title="Opening hours" hint="Patients can book within these.">
          <div className="flex flex-wrap gap-1.5" role="group" aria-label="Open days">
            {DAYS.map((d, i) => {
              const on = form.open_days.includes(i);
              return (
                <button
                  key={d}
                  type="button"
                  aria-pressed={on}
                  onClick={() => set({ open_days: on ? form.open_days.filter((x) => x !== i) : [...form.open_days, i].sort() })}
                  className={`h-10 min-w-12 rounded-full px-3 text-[13px] font-semibold ring-1 ring-inset transition-colors ${on ? "bg-brand-50 text-brand-700 ring-brand-200" : "text-ink-soft ring-line-2 hover:text-ink"}`}
                >
                  {d}
                </button>
              );
            })}
          </div>
          {form.sessions.map((s, i) => (
            <div key={i} className="flex flex-wrap items-center gap-2">
              <Input aria-label="Session name" required maxLength={20} className="min-w-28 flex-1" value={s.label} onChange={(e) => set({ sessions: replaceAt(form.sessions, i, { label: e.target.value }) })} />
              <Input aria-label={`${s.label} opens at`} type="time" required className="!w-32" value={s.start} onChange={(e) => set({ sessions: replaceAt(form.sessions, i, { start: e.target.value }) })} />
              <span className="text-sm text-ink-soft">to</span>
              <Input aria-label={`${s.label} closes at`} type="time" required className="!w-32" value={s.end} onChange={(e) => set({ sessions: replaceAt(form.sessions, i, { end: e.target.value }) })} />
              {form.sessions.length > 1 && <RemoveButton label={`Remove ${s.label || "session"}`} onClick={() => set({ sessions: form.sessions.filter((_, n) => n !== i) })} />}
            </div>
          ))}
          {form.sessions.length < 4 && (
            <Button type="button" size="sm" variant="secondary" icon={Plus} onClick={() => set({ sessions: [...form.sessions, { label: "", start: "18:00", end: "20:00" }] })}>
              Add hours
            </Button>
          )}
        </Part>

        <Part title="Days off" hint="Holidays, and days a doctor is away. Nothing can be booked on WhatsApp on these days.">
          {form.time_off.map((t, i) => (
            <div key={i} className="grid items-center gap-2 sm:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)_minmax(0,1fr)_44px]">
              <DropDown
                aria-label="Who is away"
                value={t.doctor_id ?? ""}
                onChange={(d) => set({ time_off: replaceAt(form.time_off, i, { doctor_id: d || null }) })}
                options={[{ value: "", label: "Whole clinic" }, ...(doctors ?? []).map((d) => ({ value: d.id, label: doctorName(d.full_name) }))]}
              />
              <DatePicker aria-label="First day off" value={t.start} onChange={(start) => set({ time_off: replaceAt(form.time_off, i, { start, end: !t.end || t.end < start ? start : t.end }) })} />
              <DatePicker aria-label="Last day off" value={t.end} min={t.start || undefined} onChange={(end) => set({ time_off: replaceAt(form.time_off, i, { end }) })} />
              <RemoveButton label="Remove days off" onClick={() => set({ time_off: form.time_off.filter((_, n) => n !== i) })} />
            </div>
          ))}
          <Button type="button" size="sm" variant="secondary" icon={Plus} onClick={() => set({ time_off: [...form.time_off, { doctor_id: null, start: "", end: "" }] })}>
            Add days off
          </Button>
        </Part>

        <Part title="Kinds of visit" hint="What a patient can choose when booking, and the instructions you send for each. “Follow-up visit” and “Other” are always offered.">
          <div className="space-y-2">
            {form.visit_types.map((v, i) => (
              <VisitTypeFields
                key={i}
                v={v}
                onChange={(patch) => set({ visit_types: replaceAt(form.visit_types, i, patch) })}
                onRemove={() => set({ visit_types: form.visit_types.filter((_, n) => n !== i) })}
              />
            ))}
          </div>
          {form.visit_types.length < 8 && (
            <Button
              type="button"
              size="sm"
              variant="secondary"
              icon={Plus}
              onClick={() => set({ visit_types: [...form.visit_types, { name: "", called: "", prep_line: "", prep_steps: "", aftercare: "", checkin: false }] })}
            >
              Add a kind of visit
            </Button>
          )}
        </Part>

        <Part title="Assistant">
          <Toggle
            checked={form.auto_reply}
            onChange={(auto_reply) => set({ auto_reply })}
            label="Answer patients automatically"
            description="Off: everything patients write waits for you under Messages. Reminders still go out."
          />
          {form.auto_reply && (
            <>
              <Toggle
                checked={form.ai}
                onChange={(ai) => set({ ai })}
                label="Understand typed messages with AI"
                description="Patient messages are read by OpenAI. Medical questions always come to you. Off: patients use the buttons."
              />
              <Toggle checked={form.choose_doctor} onChange={(choose_doctor) => set({ choose_doctor })} label="Let patients choose the doctor" description="Off: they get whichever doctor is free first." />
              <Field label="Other things the assistant may tell patients" hint="One fact per line, such as parking, consultation fee or payment methods">
                <Textarea rows={4} maxLength={3000} placeholder={"Parking is free behind the building.\nWe accept cards and UPI."} {...text("facts")} />
              </Field>
            </>
          )}
        </Part>
      </form>
    </Modal>
  );
}

/* ---------- Templates ---------- */
function Templates({ setup }: { setup: MessagingSetup }) {
  const { submitTemplates } = useMessagingActions();
  const approved = setup.templates.filter((t) => t.status === "APPROVED").length;
  const missing = setup.templates.some((t) => t.status === "NOT_SUBMITTED");
  return (
    <details className="group/templates border-t border-line pt-2">
      <summary className="flex min-h-11 cursor-pointer list-none items-center gap-3 text-sm font-semibold text-ink [&::-webkit-details-marker]:hidden">
        <span className="flex-1">Automatic messages</span>
        <span className="text-[13px] font-medium text-ink-soft">
          {approved} of {setup.templates.length} approved
        </span>
        <ChevronDown className="h-4 w-4 text-ink-faint transition-transform group-open/templates:rotate-180" aria-hidden />
      </summary>
      <ul className="grid gap-x-6 sm:grid-cols-2">
        {setup.templates.map((t) => {
          const s = templateStatus(t.status);
          return (
            <li key={t.name} className="flex min-h-11 items-center justify-between gap-3 border-t border-line text-sm text-ink">
              <span className="min-w-0 truncate">{t.title}</span>
              <Badge tone={s.tone}>{s.label}</Badge>
            </li>
          );
        })}
      </ul>
      <p className="mt-3 text-[13px] text-ink-soft">
        WhatsApp reviews each message once. One that isn’t approved is skipped.
        {missing && !setup.config.maps_url && " The message on the day of the visit needs your Google Maps link before it can be submitted."}
      </p>
      <Button
        size="sm"
        variant="secondary"
        className="mt-3"
        loading={submitTemplates.isPending}
        onClick={() =>
          submitTemplates.mutate(undefined, {
            onSuccess: ({ problems }) => (problems.length ? toast.error(problems.join(" ")) : toast.success("Up to date")),
            onError: (e) => toast.error(e.message),
          })
        }
      >
        {missing ? "Submit the missing ones" : "Check status"}
      </Button>
    </details>
  );
}

/* ---------- Card ---------- */
export function MessagingCard({ data }: { data: SystemStatus }) {
  const { data: setup, error } = useMessagingSetup();
  const { turnOn, turnOff } = useMessagingActions();
  const [editing, setEditing] = useState(false);
  const [usedBy, setUsedBy] = useState<string | null>(null);
  const [stopping, setStopping] = useState(false);
  const [problems, setProblems] = useState<string[]>([]);
  const whatsapp = data.connections.whatsapp;
  const { hash } = useLocation();
  useEffect(() => {
    if (hash === "#messaging") document.getElementById("messaging")?.scrollIntoView();
  }, [hash]);

  const start = (replace: boolean) =>
    turnOn.mutate(replace, {
      onSuccess: (r) => {
        setUsedBy(r.used_by);
        setProblems(r.problems);
        if (r.on) toast.success("Patient messaging is on");
      },
      onError: (e) => toast.error(e.message),
    });

  const c = setup?.config;
  const ready = !!(c?.phone && c.address);
  return (
    <Card id="messaging">
      <CardHeader
        icon={MessageCircle}
        title="Patient messaging"
        subtitle="Confirmations, reminders and booking on WhatsApp"
        actions={setup && <Badge tone={setup.on ? "green" : "slate"}>{setup.on ? "On" : "Off"}</Badge>}
      />
      <div className="space-y-4 px-[22px] pb-[22px]">
        {error && <Notice tone="red">{error.message}</Notice>}
        {!setup && !error && <Spinner />}
        {setup && c && (
          <>
            {whatsapp?.via === "meta" ? (
              <Notice tone="slate">This works with a WhatsApp number connected through Twilio. Yours is connected through Meta, so patients keep getting the general booking message.</Notice>
            ) : !whatsapp ? (
              <Notice tone="slate">Connect the clinic’s WhatsApp number under Notifications and automation first. You can fill in the settings now.</Notice>
            ) : null}
            {problems.length > 0 && (
              <Notice tone="amber">
                It’s on, but some messages couldn’t be submitted for approval:
                <ul className="mt-1 list-disc pl-4">
                  {problems.map((p) => (
                    <li key={p}>{p}</li>
                  ))}
                </ul>
              </Notice>
            )}
            <KvList
              rows={[
                ["Phone", c.phone || "Not set"],
                ["Address", c.address || "Not set"],
                ["Open", c.open_days.length ? `${c.open_days.map((d) => DAYS[d]).join(", ")} · ${c.sessions.map((s) => `${s.start}–${s.end}`).join(", ")}` : "No open days"],
                ["Next days off", nextOff(c)],
                ["Assistant", !c.auto_reply ? "Off, your team answers" : c.ai ? "Answers patients, with AI" : "Answers patients, buttons only"],
              ]}
            />
            {setup.templates.length > 0 && <Templates setup={setup} />}
            {usedBy ? (
              <Notice tone="amber">
                <p>Messages to this number already go to another system: <span className="break-all font-medium">{usedBy}</span></p>
                <p className="mt-1">If you continue, they come here instead and that system stops getting them.</p>
                <div className="mt-3 flex flex-wrap gap-2">
                  <Button size="sm" loading={turnOn.isPending} onClick={() => start(true)}>
                    Receive them here
                  </Button>
                  <Button size="sm" variant="ghost" onClick={() => setUsedBy(null)}>
                    Leave it as it is
                  </Button>
                </div>
              </Notice>
            ) : stopping ? (
              <div className="flex flex-wrap items-center gap-2 text-[13px] text-ink-soft">
                <span>Reminders stop, and nobody answers patients on WhatsApp.</span>
                <Button
                  size="sm"
                  variant="danger"
                  loading={turnOff.isPending}
                  onClick={() => turnOff.mutate(undefined, { onSuccess: () => (setStopping(false), toast.success("Patient messaging is off")), onError: (e) => toast.error(e.message) })}
                >
                  Turn off messaging
                </Button>
                <Button size="sm" variant="ghost" onClick={() => setStopping(false)}>
                  Keep it on
                </Button>
              </div>
            ) : (
              <div className="flex flex-wrap items-center gap-2">
                {!setup.on && whatsapp?.via === "twilio" && (
                  <Button loading={turnOn.isPending} disabled={!ready} onClick={() => start(false)}>
                    Turn on
                  </Button>
                )}
                <Button variant="secondary" icon={Pencil} onClick={() => setEditing(true)}>
                  Edit settings
                </Button>
                {setup.on && (
                  <>
                    <Link to="/messages" className="px-3 text-sm font-semibold text-brand-700 hover:underline">
                      Open Messages
                    </Link>
                    <Button variant="ghost" onClick={() => setStopping(true)}>
                      Turn off
                    </Button>
                  </>
                )}
                {!setup.on && whatsapp?.via === "twilio" && !ready && <span className="text-[13px] text-ink-soft">Add the phone and address first.</span>}
              </div>
            )}
          </>
        )}
      </div>
      {editing && c && <MessagingForm config={c} onClose={() => setEditing(false)} />}
    </Card>
  );
}

function nextOff(c: MessagingConfig) {
  const today = new Date().toLocaleDateString("en-CA"); // yyyy-mm-dd
  const next = c.time_off.filter((t) => t.end >= today).sort((a, b) => a.start.localeCompare(b.start))[0];
  if (!next) return "None planned";
  return `${next.doctor_id ? "A doctor is away" : "Clinic closed"}, ${fmtDate(next.start, "d MMM")}${next.end !== next.start ? ` to ${fmtDate(next.end, "d MMM")}` : ""}`;
}
