// The form a patient opens from WhatsApp: their details, the visit and the time, all at once.
// Public: the code after the # in the link says who it is (messaging/links.py).
import { keepPreviousData, useMutation, useQuery } from "@tanstack/react-query";
import clsx from "clsx";
import { format, parseISO } from "date-fns";
import { CalendarCheck2 } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { useLocation } from "react-router-dom";
import { Button, Card, Field, Input, Notice, PageLoader } from "@/components/ui/primitives";
import { api } from "@/lib/api";

interface Slot {
  start: string;
  session: string;
}

interface FormData {
  clinic: string;
  kind: "book" | "move";
  moving_from: string | null;
  patients: { id: string; name: string }[];
  patient_id: string | null;
  reasons: string[];
  reason: string | null;
  doctors: { id: string; name: string; specialty: string | null }[];
  doctor: string;
  day: string | null;
  days: Record<string, Slot[]>;
  whatsapp: string;
}

interface Done {
  when: string;
  doctor: string;
  whatsapp: string;
}

const NEW = "new";
const SEXES = [
  { value: "male", label: "Male" },
  { value: "female", label: "Female" },
  { value: "other", label: "Other" },
  { value: "none", label: "Prefer not to say" },
];

function Choices({ label, value, onChange, options }: { label: string; value: string; onChange: (v: string) => void; options: { value: string; label: ReactNode }[] }) {
  return (
    <fieldset>
      <legend className="mb-1.5 text-[13px] font-semibold text-ink">{label}</legend>
      <div className="flex flex-wrap gap-2">
        {options.map((o) => (
          <button
            key={o.value}
            type="button"
            aria-pressed={value === o.value}
            onClick={() => onChange(o.value)}
            className={clsx(
              "min-h-11 rounded-xl border-[1.5px] px-3.5 py-2 text-sm font-semibold",
              value === o.value ? "border-brand-600 bg-brand-600 text-white" : "border-field bg-surface text-ink",
            )}
          >
            {o.label}
          </button>
        ))}
      </div>
    </fieldset>
  );
}

function Shell({ children }: { children: ReactNode }) {
  return (
    <main className="app-backdrop min-h-screen px-3 py-6">
      <Card className="mx-auto max-w-lg p-5">{children}</Card>
    </main>
  );
}

export function PatientFormPage() {
  const token = useLocation().hash.slice(1);
  const [doctor, setDoctor] = useState<string>();
  const [who, setWho] = useState<string>();
  const [details, setDetails] = useState({ name: "", age: "", sex: "", email: "" });
  const [reason, setReason] = useState<string>();
  const [other, setOther] = useState("");
  const [day, setDay] = useState<string>();
  const [start, setStart] = useState("");

  const form = useQuery({
    queryKey: ["patient-form", token, doctor],
    queryFn: () => api.post<FormData>("/forms/open", { token, doctor }),
    placeholderData: keepPreviousData,
    retry: false,
  });
  const submit = useMutation({
    mutationFn: (body: Record<string, unknown>) => api.post<Done>("/forms/submit", body),
    onError: () => {
      setStart("");
      form.refetch(); // the time may have just been taken
    },
  });

  // Back to the chat, where the bot has already answered.
  useEffect(() => {
    if (!submit.data) return;
    const timer = setTimeout(() => window.location.assign(submit.data.whatsapp), 2500);
    return () => clearTimeout(timer);
  }, [submit.data]);

  if (submit.data) {
    return (
      <Shell>
        <div className="space-y-4 text-center">
          <CalendarCheck2 className="mx-auto h-10 w-10 text-brand-600" />
          <h1 className="font-display text-2xl font-semibold text-ink">Request sent</h1>
          <p className="text-ink-soft">
            {submit.data.when} with {submit.data.doctor}. The clinic will confirm it on WhatsApp.
          </p>
          <a href={submit.data.whatsapp} className="inline-block rounded-full bg-brand-600 px-5 py-3 text-sm font-semibold text-white">
            Back to WhatsApp
          </a>
        </div>
      </Shell>
    );
  }

  const data = form.data;
  if (!data) {
    return <Shell>{form.isError ? <Notice tone="amber">{form.error.message}</Notice> : <PageLoader />}</Shell>;
  }

  const move = data.kind === "move";
  const person = who ?? data.patient_id ?? (data.patients.length ? "" : NEW);
  const visit = reason ?? data.reason ?? "";
  // A reason typed in the chat that isn't in the list stays as one more choice.
  const reasons = visit && !data.reasons.includes(visit) ? [visit, ...data.reasons] : data.reasons;
  const days = Object.keys(data.days);
  // The day asked for, or the first free one from then on.
  const wanted = day ?? data.day;
  const chosenDay = (wanted && days.find((d) => d >= wanted)) || days[0];
  const slots = (chosenDay && data.days[chosenDay]) || [];
  const sessions = [...new Set(slots.map((s) => s.session))];

  const isNew = !move && person === NEW;
  const reasonText = visit === "Other" ? other.trim() : visit;
  const ready =
    slots.some((s) => s.start === start) &&
    (move || (Boolean(reasonText) && Boolean(person) && (!isNew || (details.name.trim().length > 1 && Number(details.age) > 0 && Boolean(details.sex)))));

  return (
    <Shell>
      <form
        className="space-y-5"
        onSubmit={(e) => {
          e.preventDefault();
          if (!ready) return;
          submit.mutate({
            token,
            start,
            doctor: data.doctor,
            reason: reasonText,
            ...(isNew ? { ...details, age: Number(details.age) } : { patient_id: person || null }),
          });
        }}
      >
        <header>
          <p className="text-[13px] font-semibold text-ink-faint">{data.clinic}</p>
          <h1 className="font-display text-2xl font-semibold text-ink">{move ? "Pick a new time" : "Book an appointment"}</h1>
          {data.moving_from && <p className="mt-1 text-sm text-ink-soft">Your visit is booked for {data.moving_from}.</p>}
        </header>

        {!move && data.patients.length > 0 && (
          <Choices
            label="Who is this for?"
            value={person}
            onChange={setWho}
            options={[...data.patients.map((p) => ({ value: p.id, label: p.name })), { value: NEW, label: "Add a new patient" }]}
          />
        )}

        {isNew && (
          <>
            <Field label="Patient's full name">
              <Input value={details.name} maxLength={80} autoComplete="name" onChange={(e) => setDetails({ ...details, name: e.target.value })} />
            </Field>
            <Field label="Age">
              <Input type="number" inputMode="numeric" min={1} max={120} value={details.age} onChange={(e) => setDetails({ ...details, age: e.target.value })} />
            </Field>
            <Choices label="Gender" value={details.sex} onChange={(sex) => setDetails({ ...details, sex })} options={SEXES} />
            <Field label="Email (optional)" hint="Used only for appointment details.">
              <Input type="email" autoComplete="email" value={details.email} onChange={(e) => setDetails({ ...details, email: e.target.value })} />
            </Field>
          </>
        )}

        {!move && <Choices label="What's the visit for?" value={visit} onChange={setReason} options={reasons.map((r) => ({ value: r, label: r }))} />}
        {visit === "Other" && !move && (
          <Field label="Describe it in a few words">
            <Input value={other} maxLength={200} onChange={(e) => setOther(e.target.value)} />
          </Field>
        )}

        {data.doctors.length > 0 && (
          <Choices
            label="Doctor"
            value={data.doctor}
            onChange={setDoctor}
            options={[{ value: "any", label: "First available" }, ...data.doctors.map((d) => ({ value: d.id, label: d.name }))]}
          />
        )}

        {days.length ? (
          <>
            <fieldset className="min-w-0">
              <legend className="mb-1.5 text-[13px] font-semibold text-ink">Day</legend>
              <div className="flex gap-2 overflow-x-auto pb-2">
                {days.map((d) => (
                  <button
                    key={d}
                    type="button"
                    aria-pressed={d === chosenDay}
                    onClick={() => setDay(d)}
                    className={clsx(
                      "grid w-16 shrink-0 rounded-xl border-[1.5px] py-2 text-center leading-tight",
                      d === chosenDay ? "border-brand-600 bg-brand-600 text-white" : "border-field bg-surface text-ink",
                    )}
                  >
                    <small className="text-[11px] font-bold uppercase">{format(parseISO(d), "EEE")}</small>
                    <b className="font-display text-lg">{format(parseISO(d), "d")}</b>
                    <small className="text-[11px]">{format(parseISO(d), "MMM")}</small>
                  </button>
                ))}
              </div>
            </fieldset>
            {sessions.map((session) => (
              <Choices
                key={session}
                label={session}
                value={start}
                onChange={setStart}
                options={slots.filter((s) => s.session === session).map((s) => ({ value: s.start, label: format(parseISO(s.start), "h:mm a") }))}
              />
            ))}
          </>
        ) : (
          <Notice tone="amber">There are no free times in the coming weeks. Please message the clinic on WhatsApp.</Notice>
        )}

        {submit.isError && <Notice tone="amber">{submit.error.message}</Notice>}
        <Button type="submit" className="w-full" loading={submit.isPending} disabled={!ready}>
          {move ? "Ask to move my visit" : "Request appointment"}
        </Button>
      </form>
    </Shell>
  );
}
