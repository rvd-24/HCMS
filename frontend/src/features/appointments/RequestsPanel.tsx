// Cards beside the schedule: appointment requests waiting for a slot, and what's booked next.
// A request can be approved at the time the patient asked for, declined, or dragged onto the
// grid to set a time.
import { format, isPast, parseISO } from "date-fns";
import clsx from "clsx";
import { CalendarClock, CalendarDays, Check, GripVertical, MessageSquareText, Stethoscope } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router-dom";
import { toast } from "sonner";
import { AppointmentBadge } from "@/components/domain";
import { Avatar, Button, Card, CardHeader, CountBadge, EmptyState, Input, Spinner } from "@/components/ui/primitives";
import { ApiError } from "@/lib/api";
import { doctorName } from "@/lib/format";
import { useApproveRequest, useDeclineRequest } from "@/lib/queries";
import type { Appointment } from "@/lib/types";
import { appointmentDragProps } from "./ScheduleGrid";

const when = (iso: string) => format(parseISO(iso), "EEE d MMM, h:mm a");

/** Approve a request (optionally at another start time); on a clash, offer to double-book. */
export function useApprove() {
  const approve = useApproveRequest();
  const run = (a: Appointment, startAt?: string, allowOverlap = false) =>
    approve.mutate(
      { id: a.id, start_at: startAt, allow_overlap: allowOverlap },
      {
        onSuccess: (done) =>
          toast.success(`Approved ${done.patient.full_name} for ${when(done.start_at)}`, { description: "The patient is being notified." }),
        onError: (err) =>
          err instanceof ApiError && err.status === 409 && !err.message.includes("already been handled")
            ? toast.error(err.message, { action: { label: "Approve anyway", onClick: () => run(a, startAt, true) } })
            : toast.error(err.message),
      },
    );
  return { run, pending: approve.isPending, pendingId: approve.isPending ? approve.variables?.id : undefined };
}

function RequestCard({ a, showDoctor, onOpen }: { a: Appointment; showDoctor: boolean; onOpen: (a: Appointment) => void }) {
  const approve = useApprove();
  const decline = useDeclineRequest();
  const [declining, setDeclining] = useState(false);
  const [reason, setReason] = useState("");
  const overdue = isPast(parseISO(a.start_at));

  return (
    <li {...appointmentDragProps(a)} className="group relative grid cursor-grab gap-2.5 rounded-[18px] bg-sunk p-3.5 active:cursor-grabbing">
      <GripVertical className="absolute right-3 top-4 h-4 w-4 text-ink-faint/60 group-hover:text-ink-faint" aria-hidden />
      <span className="flex min-w-0 items-center gap-3 pr-5">
        <Avatar name={a.patient.full_name} />
        <span className="min-w-0 leading-snug">
          <Link to={`/patients/${a.patient.id}`} className="block truncate font-semibold text-ink hover:underline" draggable={false}>
            {a.patient.full_name}
          </Link>
          <small className="block truncate text-[13px] text-ink-faint">{a.patient.mrn ?? "No patient ID"}</small>
        </span>
      </span>

      <button type="button" onClick={() => onOpen(a)} className="grid gap-1 text-left text-[13px] text-ink-soft">
        <span className="sr-only">Open request: </span>
        <span className="flex items-start gap-2 font-semibold text-ink">
          <MessageSquareText className="mt-0.5 h-[15px] w-[15px] shrink-0 text-ink-faint" aria-hidden />
          <span className="line-clamp-2">{a.reason || "No reason given"}</span>
        </span>
        <span className={clsx("flex items-start gap-2", overdue && "font-semibold text-warn")}>
          <CalendarClock className="mt-0.5 h-[15px] w-[15px] shrink-0 text-ink-faint" aria-hidden />
          {overdue ? `Asked for ${when(a.start_at)} (passed)` : `Prefers ${when(a.start_at)}`}
        </span>
        {showDoctor && (
          <span className="flex items-start gap-2">
            <Stethoscope className="mt-0.5 h-[15px] w-[15px] shrink-0 text-ink-faint" aria-hidden />
            {doctorName(a.doctor?.full_name)}
          </span>
        )}
      </button>

      {declining ? (
        <div className="grid gap-2">
          <Input autoFocus value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Reason (shared with the patient)" />
          <div className="flex gap-2">
            <Button
              size="sm"
              variant="danger"
              className="flex-1"
              loading={decline.isPending}
              onClick={() =>
                decline.mutate(
                  { id: a.id, reason: reason || undefined },
                  { onSuccess: () => toast(`Declined ${a.patient.full_name}'s request`), onError: (e) => toast.error(e.message) },
                )
              }
            >
              Decline request
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setDeclining(false)}>
              Back
            </Button>
          </div>
        </div>
      ) : (
        <div className="flex gap-2">
          <Button size="sm" icon={Check} className="flex-1" loading={approve.pendingId === a.id} disabled={overdue} onClick={() => approve.run(a)}>
            Approve
          </Button>
          <Button size="sm" variant="secondary" className="flex-1" onClick={() => setDeclining(true)}>
            Decline
          </Button>
        </div>
      )}
    </li>
  );
}

const SHOW_REQUESTS = 4;
const SHOW_UPCOMING = 6;

function CardFoot({ children }: { children: React.ReactNode }) {
  return <div className="mt-1 flex justify-center border-t border-line pt-3">{children}</div>;
}

export function RequestsCard({
  requests,
  loading,
  showDoctor,
  onOpen,
  subtitle = "Doctors and patients asking for a slot",
}: {
  requests: Appointment[];
  loading: boolean;
  showDoctor: boolean;
  onOpen: (a: Appointment) => void;
  subtitle?: string;
}) {
  const [all, setAll] = useState(false);
  const shown = all ? requests : requests.slice(0, SHOW_REQUESTS);
  return (
    <Card>
      <CardHeader title="Requests" subtitle={subtitle} actions={requests.length > 0 && <CountBadge tone="warn">{requests.length} pending</CountBadge>} />
      <div className="px-[22px] pb-[22px]">
        {loading ? (
          <div className="flex justify-center py-8">
            <Spinner />
          </div>
        ) : requests.length ? (
          <>
            <ul className="grid gap-3">
              {shown.map((a) => (
                <RequestCard key={a.id} a={a} showDoctor={showDoctor} onOpen={onOpen} />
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
export function UpcomingCard({ upcoming, showDoctor, onOpen }: { upcoming: Appointment[]; showDoctor: boolean; onOpen: (a: Appointment) => void }) {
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
                        {format(parseISO(a.start_at), "h:mm a")} · {a.reason ?? "Appointment"}
                        {showDoctor && a.doctor ? ` · ${doctorName(a.doctor.full_name)}` : ""}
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
