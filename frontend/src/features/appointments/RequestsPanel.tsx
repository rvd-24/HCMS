// Cards beside the schedule: appointment requests waiting for an answer, and what's booked next.
// A request can be accepted at the time the patient asked for, moved to a free time, declined,
// or dragged onto the grid.
import { format, isPast, parseISO } from "date-fns";
import clsx from "clsx";
import { CalendarClock, CalendarDays, Check, MessageSquareText, X } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router-dom";
import { toast } from "sonner";
import { AppointmentBadge } from "@/components/domain";
import { DatePicker } from "@/components/ui/DatePicker";
import { DropDown } from "@/components/ui/DropDown";
import { Avatar, Button, Card, CardHeader, CountBadge, EmptyState, Input, Spinner } from "@/components/ui/primitives";
import { ApiError } from "@/lib/api";
import { toLocalIso } from "@/lib/format";
import { useAppointments, useApproveRequest, useDeclineRequest } from "@/lib/queries";
import type { Appointment } from "@/lib/types";
import { appointmentDragProps } from "./ScheduleGrid";
import { clock, dayOf, freeTimes, hhmm, lengthMin, solid, startMin, when, ymd, type ScheduleDoctor } from "./schedule";

/** Accept a request (optionally at another start time); on a clash, offer to double-book. */
export function useApprove() {
  const approve = useApproveRequest();
  const run = (a: Appointment, startAt?: string, allowOverlap = false) =>
    approve.mutate(
      { id: a.id, start_at: startAt, allow_overlap: allowOverlap },
      {
        onSuccess: (done) =>
          toast.success(
            done.start_at === a.start_at
              ? `Accepted ${done.patient.full_name} for ${when(done.start_at)}`
              : `Rescheduled ${done.patient.full_name} to ${when(done.start_at)}`,
          ),
        onError: (err) =>
          err instanceof ApiError && err.status === 409 && !err.message.includes("already been handled")
            ? toast.error(err.message, { duration: 8000, action: { label: "Accept anyway", onClick: () => run(a, startAt, true) } })
            : toast.error(err.message),
      },
    );
  return { run, pending: approve.isPending, pendingId: approve.isPending ? approve.variables?.id : undefined };
}

function DoctorDot({ doctor }: { doctor: ScheduleDoctor }) {
  return (
    <>
      <span data-tip={doctor.label} className="mr-1.5 inline-block h-[9px] w-[9px] rounded-full" style={{ background: solid(doctor) }} />
      <span className="sr-only">{doctor.label}, </span>
    </>
  );
}

function RescheduleForm({ a, onMove, pending, onBack }: { a: Appointment; onMove: (startAt: string) => void; pending: boolean; onBack: () => void }) {
  const today = ymd(new Date());
  const [day, setDay] = useState(isPast(parseISO(a.start_at)) ? today : dayOf(a));
  const [picked, setPicked] = useState(startMin(a));
  const { data: booked } = useAppointments({ start: day, end: day, doctor_id: a.doctor?.id });
  // With no doctor on the request nothing can clash.
  const free = booked ? freeTimes(day, lengthMin(a), a.doctor ? booked : []) : [];
  const time = free.includes(picked) ? picked : free[0];

  return (
    <form
      className="grid gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        if (time !== undefined) onMove(toLocalIso(day, hhmm(time)));
      }}
    >
      <div className="ps-move">
        <DatePicker className="ps-date" aria-label="New date" today min={today} value={day} onChange={setDay} />
        <span className="block">
          <DropDown
            className="ps-date"
            aria-label="New time"
            value={time === undefined ? "" : String(time)}
            onChange={(v) => v && setPicked(Number(v))}
            options={free.length ? free.map((m) => ({ value: String(m), label: clock(m) })) : [{ value: "", label: booked ? "No free times" : "Checking…" }]}
          />
        </span>
      </div>
      <div className="flex gap-2">
        <Button type="submit" size="sm" className="flex-1 !shadow-none" loading={pending} disabled={time === undefined}>
          Reschedule
        </Button>
        <Button size="sm" variant="ghost" type="button" onClick={onBack}>
          Back
        </Button>
      </div>
    </form>
  );
}

function DeclineForm({ a, onBack }: { a: Appointment; onBack: () => void }) {
  const decline = useDeclineRequest();
  const [reason, setReason] = useState("");
  return (
    <form
      className="grid gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        decline.mutate(
          { id: a.id, reason: reason.trim() || undefined },
          { onSuccess: () => toast(`Declined ${a.patient.full_name}'s request`), onError: (err) => toast.error(err.message) },
        );
      }}
    >
      <Input autoFocus aria-label="Reason for declining" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Reason (shared with the patient)" />
      <div className="flex gap-2">
        <Button type="submit" size="sm" variant="danger" className="flex-1" loading={decline.isPending}>
          Decline request
        </Button>
        <Button size="sm" variant="ghost" type="button" onClick={onBack}>
          Back
        </Button>
      </div>
    </form>
  );
}

function RequestCard({ a, doctor, onOpen }: { a: Appointment; doctor?: ScheduleDoctor; onOpen: (a: Appointment) => void }) {
  const approve = useApprove();
  const [form, setForm] = useState<"decline" | "reschedule" | null>(null);
  const passed = isPast(parseISO(a.start_at));
  const name = a.patient.full_name;
  const toggle = (f: "decline" | "reschedule") => setForm((open) => (open === f ? null : f));

  return (
    <li {...appointmentDragProps(a)} className="relative grid gap-2.5 rounded-[18px] bg-sunk p-3.5">
      <span className="flex min-w-0 items-center gap-3">
        <Avatar name={name} />
        <span className="min-w-0 leading-snug">
          <Link to={`/patients/${a.patient.id}`} className="ps-link block truncate font-semibold text-ink" draggable={false} data-tip={name} data-tip-cut>
            {name}
          </Link>
          <small className="block truncate text-[13px] text-ink-faint">
            {doctor && <DoctorDot doctor={doctor} />}
            {a.patient.mrn ?? "No patient ID"}
          </small>
        </span>
        <span className="ps-acts">
          <button
            type="button"
            className="ps-act ps-yes"
            aria-label={`Accept ${name}`}
            data-tip={passed ? "This time has passed, so reschedule it" : "Accept"}
            aria-disabled={passed || approve.pending}
            onClick={() => !passed && !approve.pending && approve.run(a)}
          >
            {approve.pending && form !== "reschedule" ? <Spinner className="h-4 w-4" /> : <Check className="h-4 w-4" strokeWidth={1.9} aria-hidden />}
          </button>
          <button
            type="button"
            className="ps-act"
            aria-label={`Reschedule ${name}`}
            data-tip="Reschedule"
            aria-expanded={form === "reschedule"}
            onClick={() => toggle("reschedule")}
          >
            <CalendarClock className="h-4 w-4" strokeWidth={1.9} aria-hidden />
          </button>
          <button type="button" className="ps-act ps-no" aria-label={`Decline ${name}`} data-tip="Decline" aria-expanded={form === "decline"} onClick={() => toggle("decline")}>
            <X className="h-4 w-4" strokeWidth={1.9} aria-hidden />
          </button>
        </span>
      </span>

      <button type="button" onClick={() => onOpen(a)} className="grid gap-1 text-left text-[13px] text-ink-soft">
        <span className="sr-only">Open request: </span>
        <span className="flex items-start gap-2 font-semibold text-ink">
          <MessageSquareText className="mt-0.5 h-[15px] w-[15px] shrink-0 text-ink-faint" aria-hidden />
          <span className="line-clamp-2">{a.reason || "No reason given"}</span>
        </span>
        <span className={clsx("flex items-start gap-2", passed && "font-semibold text-warn")}>
          <CalendarClock className="mt-0.5 h-[15px] w-[15px] shrink-0 text-ink-faint" aria-hidden />
          {passed ? `Asked for ${when(a.start_at)} (passed)` : a.moving_from ? `Move to ${when(a.start_at)}` : `Prefers ${when(a.start_at)}`}
        </span>
        {a.moving_from && <span className="pl-[23px] text-ink-faint">Now booked for {when(a.moving_from)}</span>}
      </button>

      {form === "decline" && <DeclineForm a={a} onBack={() => setForm(null)} />}
      {form === "reschedule" && <RescheduleForm a={a} pending={approve.pending} onMove={(startAt) => approve.run(a, startAt)} onBack={() => setForm(null)} />}
    </li>
  );
}

const SHOW_REQUESTS = 4;
const SHOW_UPCOMING = 6;

function CardFoot({ children }: { children: React.ReactNode }) {
  return <div className="mt-1 flex justify-center border-t border-line pt-3">{children}</div>;
}

interface PanelProps {
  /** Set when several doctors are mixed together: marks each row with its doctor. */
  doctorOf?: (a: Appointment) => ScheduleDoctor;
  onOpen: (a: Appointment) => void;
}

export function RequestsCard({ requests, loading, doctorOf, onOpen }: PanelProps & { requests: Appointment[]; loading: boolean }) {
  const [all, setAll] = useState(false);
  const shown = all ? requests : requests.slice(0, SHOW_REQUESTS);
  return (
    <Card>
      <CardHeader title="Requests" subtitle="Patients asking to see you" actions={<CountBadge tone="warn">{requests.length} pending</CountBadge>} />
      <div className="px-[22px] pb-[22px]">
        {loading ? (
          <div className="flex justify-center py-8">
            <Spinner />
          </div>
        ) : requests.length ? (
          <>
            <ul className="grid gap-3">
              {shown.map((a) => (
                <RequestCard key={a.id} a={a} doctor={doctorOf?.(a)} onOpen={onOpen} />
              ))}
            </ul>
            {requests.length > SHOW_REQUESTS && (
              <CardFoot>
                <Button variant="ghost" size="sm" onClick={() => setAll((v) => !v)}>
                  {all ? "Show fewer" : `Show all ${requests.length}`}
                </Button>
              </CardFoot>
            )}
          </>
        ) : (
          <p className="rounded-[18px] bg-sunk px-4 py-3 text-center text-sm text-ink-soft">No pending requests. New ones from patients show up here.</p>
        )}
      </div>
    </Card>
  );
}

/** Booked appointments coming up, one row each; click opens the appointment. */
export function UpcomingCard({ upcoming, doctorOf, onOpen }: PanelProps & { upcoming: Appointment[] }) {
  const [more, setMore] = useState(false);
  const shown = more ? upcoming : upcoming.slice(0, SHOW_UPCOMING);
  return (
    <Card>
      <CardHeader title="Upcoming" subtitle={upcoming.length ? `${upcoming.length} booked from now on` : "Next two weeks"} />
      <div className="px-[22px] pb-[22px]">
        {upcoming.length ? (
          <>
            <ul className="grid">
              {shown.map((a) => (
                <li key={a.id} className="border-t border-line first:border-t-0">
                  <button type="button" onClick={() => onOpen(a)} className="grid w-full grid-cols-[52px_minmax(0,1fr)_auto] items-center gap-3 py-3 text-left">
                    <span className="grid h-14 w-[52px] place-items-center content-center rounded-[14px] bg-sunk leading-tight" aria-hidden>
                      <small className="text-[11px] font-bold uppercase text-ink-faint">{format(parseISO(a.start_at), "EEE")}</small>
                      <b className="font-display text-xl font-semibold text-ink">{format(parseISO(a.start_at), "d")}</b>
                    </span>
                    <span className="min-w-0">
                      <strong className="block truncate font-semibold text-ink">{a.patient.full_name}</strong>
                      <span className="block truncate text-[13px] text-ink-soft">
                        <span className="sr-only">{format(parseISO(a.start_at), "EEE d MMM")}, </span>
                        {doctorOf && <DoctorDot doctor={doctorOf(a)} />}
                        {format(parseISO(a.start_at), "h:mm a")} · {a.reason ?? "Appointment"}
                      </span>
                    </span>
                    <AppointmentBadge status={a.status} />
                  </button>
                </li>
              ))}
            </ul>
            {upcoming.length > SHOW_UPCOMING && (
              <CardFoot>
                <Button variant="ghost" size="sm" onClick={() => setMore((v) => !v)}>
                  {more ? "Show fewer" : "Show more"}
                </Button>
              </CardFoot>
            )}
          </>
        ) : (
          <EmptyState icon={CalendarDays} title="Nothing booked ahead" description="Booked appointments for the next two weeks show up here." />
        )}
      </div>
    </Card>
  );
}
