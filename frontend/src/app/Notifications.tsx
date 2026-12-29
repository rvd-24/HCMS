// The bell in the top bar: what patients did on WhatsApp, and work waiting for the clinic.
import { useQueryClient } from "@tanstack/react-query";
import clsx from "clsx";
import { Bell, CalendarCheck2, CalendarClock, CalendarPlus, CalendarX2, Clock, FileText, MessageCircle, type LucideIcon } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { AppointmentDrawer } from "@/features/appointments/AppointmentDrawer";
import { when } from "@/features/appointments/schedule";
import { keys, useInbox, useMarkNotificationsSeen, useMessagingSummary, useNotifications } from "@/lib/queries";
import type { Appointment, PatientNotification } from "@/lib/types";

const LOOK: Record<PatientNotification["kind"], { icon: LucideIcon; tone: string; says: string }> = {
  requested: { icon: CalendarPlus, tone: "bg-warn-bg text-warn", says: "asked for an appointment" },
  move_requested: { icon: CalendarClock, tone: "bg-warn-bg text-warn", says: "asked to move their visit" },
  confirmed: { icon: CalendarCheck2, tone: "bg-brand-50 text-brand-700", says: "said they’ll be there" },
  cancelled: { icon: CalendarX2, tone: "bg-danger-bg text-danger", says: "cancelled their visit" },
  running_late: { icon: Clock, tone: "bg-warn-bg text-warn", says: "is running late" },
};

function ago(seconds: number) {
  if (seconds < 60) return "Just now";
  if (seconds < 3600) return `${Math.floor(seconds / 60)} min ago`;
  if (seconds < 86400) return `${Math.floor(seconds / 3600)} h ago`;
  const days = Math.floor(seconds / 86400);
  return days === 1 ? "1 day ago" : `${days} days ago`;
}

function Row({ n, fresh, onOpen }: { n: PatientNotification; fresh: boolean; onOpen: (a: Appointment) => void }) {
  const { icon: Icon, tone, says } = LOOK[n.kind];
  return (
    <li>
      <button type="button" onClick={() => onOpen(n.appointment)} className={clsx("flex w-full items-start gap-3 rounded-2xl p-2.5 text-left hover:bg-sunk", fresh && "bg-brand-50/60")}>
        <span className={clsx("grid h-9 w-9 shrink-0 place-items-center rounded-full", tone)}>
          <Icon className="h-[18px] w-[18px]" strokeWidth={1.9} aria-hidden />
        </span>
        <span className="min-w-0 flex-1 text-sm leading-snug text-ink-soft">
          <strong className="font-semibold text-ink">{n.appointment.patient.full_name}</strong> {says}
          <small className="mt-0.5 block text-[13px] text-ink-faint">
            {when(n.appointment.start_at)} · {ago(n.seconds_ago)}
          </small>
        </span>
        {fresh && (
          <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-danger">
            <span className="sr-only">New</span>
          </span>
        )}
      </button>
    </li>
  );
}

function Waiting({ to, icon: Icon, children, onClick }: { to: string; icon: LucideIcon; children: React.ReactNode; onClick: () => void }) {
  return (
    <Link to={to} onClick={onClick} className="flex min-h-11 items-center gap-3 rounded-2xl bg-sunk px-3.5 py-2 text-sm font-semibold text-ink hover:underline">
      <Icon className="h-[18px] w-[18px] shrink-0 text-ink-soft" strokeWidth={1.9} aria-hidden />
      {children}
    </Link>
  );
}

export function Notifications({ buttonClass }: { buttonClass: string }) {
  const qc = useQueryClient();
  const { pathname } = useLocation();
  const { data } = useNotifications();
  const { data: inbox } = useInbox();
  const { data: messages } = useMessagingSummary();
  const seen = useMarkNotificationsSeen();
  const [open, setOpen] = useState(false);
  const [fresh, setFresh] = useState<number[]>([]); // unread when the panel opened: stay marked while it's open
  const [selected, setSelected] = useState<Appointment | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);

  const unread = data?.unread ?? 0;
  const newest = data && (data.items[0]?.id ?? 0); // 0: loaded, nothing yet
  const toReview = inbox?.filter((d) => d.status === "extracted" || d.status === "failed").length ?? 0;
  const toAnswer = messages?.unread ?? 0;

  // A new one means the schedule and dashboard on screen are out of date too.
  const last = useRef(newest);
  useEffect(() => {
    if (last.current !== undefined && newest !== last.current) {
      qc.invalidateQueries({ queryKey: keys.appointments });
      qc.invalidateQueries({ queryKey: keys.dashboard });
    }
    last.current = newest;
  }, [newest, qc]);

  // Whatever is on screen while the panel is open counts as read.
  const { mutate: markSeen } = seen;
  useEffect(() => {
    if (!open || !unread || newest === undefined) return;
    const ids = data!.items.filter((n) => n.unread).map((n) => n.id);
    setFresh((old) => [...new Set([...old, ...ids])]);
    markSeen(newest, { onSuccess: () => qc.invalidateQueries({ queryKey: keys.notifications }) });
  }, [open, unread, newest, data, markSeen, qc]);

  useEffect(() => setOpen(false), [pathname]);
  useEffect(() => {
    if (!open) return setFresh([]);
    const outside = (e: PointerEvent) => !box.current?.contains(e.target as Node) && setOpen(false);
    const escape = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      setOpen(false);
      button.current?.focus();
    };
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("keydown", escape);
    };
  }, [open]);

  const close = () => setOpen(false);
  return (
    <div ref={box} className="relative">
      <button
        ref={button}
        type="button"
        className={buttonClass}
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        aria-controls="notifications"
        aria-label={unread ? `Notifications, ${unread} new` : "Notifications"}
        data-tip={open ? undefined : "Notifications"}
      >
        <Bell className="h-5 w-5" />
        {unread > 0 ? (
          <span className="absolute -right-0.5 -top-0.5 grid h-5 min-w-5 place-items-center rounded-full bg-danger px-1 text-[11px] font-bold text-surface ring-2 ring-surface">
            {unread > 99 ? "99+" : unread}
          </span>
        ) : (
          toReview > 0 && <span className="absolute right-[11px] top-2.5 h-2 w-2 rounded-full bg-danger ring-2 ring-surface" />
        )}
      </button>
      {open && (
        <section
          id="notifications"
          aria-label="Notifications"
          className="fixed inset-x-3 top-[68px] z-30 max-h-[min(560px,calc(100vh-84px))] overflow-y-auto rounded-3xl border border-line bg-surface p-3 shadow-pop sm:absolute sm:inset-x-auto sm:right-0 sm:top-[52px] sm:w-[380px]"
        >
          <h2 className="px-2.5 pb-2 pt-1 font-display text-lg font-semibold text-ink">Notifications</h2>
          {(toReview > 0 || toAnswer > 0) && (
            <div className="mb-2 grid gap-1.5">
              {toAnswer > 0 && (
                <Waiting to="/messages" icon={MessageCircle} onClick={close}>
                  {toAnswer === 1 ? "1 patient is waiting for a reply" : `${toAnswer} patients are waiting for a reply`}
                </Waiting>
              )}
              {toReview > 0 && (
                <Waiting to="/prescriptions" icon={FileText} onClick={close}>
                  {toReview === 1 ? "1 prescription to review" : `${toReview} prescriptions to review`}
                </Waiting>
              )}
            </div>
          )}
          {data?.items.length ? (
            <ul className="grid gap-0.5">
              {data.items.map((n) => (
                <Row key={n.id} n={n} fresh={n.unread || fresh.includes(n.id)} onOpen={(a) => (setSelected(a), close())} />
              ))}
            </ul>
          ) : (
            <p className="px-2.5 pb-3 text-sm text-ink-soft">Nothing yet. Requests, confirmations and cancellations from patients show up here.</p>
          )}
        </section>
      )}
      {selected && <AppointmentDrawer appointmentId={selected.id} initial={selected} onClose={() => setSelected(null)} />}
    </div>
  );
}
