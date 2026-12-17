// A month at a glance: for each day, one bar per doctor and session (morning, then evening)
// with a status dot per booking. Click a day to open it.
import { endOfWeek, parseISO, startOfWeek } from "date-fns";
import { useMemo } from "react";
import type { Appointment } from "@/lib/types";
import { count, dayOf, fmtDay, plusDays, solid, startMin, tint, ymd, type ScheduleDoctor } from "./schedule";
import { StatusDot } from "./StatusDot";

const MIDDAY = 14 * 60;

interface Props {
  from: string;
  to: string;
  appointments: Appointment[];
  requests: Appointment[];
  /** In display order. */
  doctors: ScheduleDoctor[];
  doctorOf: (a: Appointment) => ScheduleDoctor;
  onOpenDay: (day: string) => void;
}

export function MonthView({ from, to, appointments, requests, doctors, doctorOf, onOpenDay }: Props) {
  const today = ymd(new Date());
  const days = useMemo(() => {
    const first = ymd(startOfWeek(parseISO(from), { weekStartsOn: 1 }));
    const last = ymd(endOfWeek(parseISO(to), { weekStartsOn: 1 }));
    const out: string[] = [];
    for (let d = first; d <= last; d = plusDays(d, 1)) out.push(d);
    return out;
  }, [from, to]);

  return (
    <div className="overflow-x-auto">
      <div className="min-w-[560px]">
        <div className="ps-month">
          {["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((w) => (
            <span key={w} className="pb-1 text-xs font-semibold uppercase text-ink-soft">
              {w}
            </span>
          ))}
          {days.map((day) => {
            const inside = day >= from && day <= to;
            const booked = inside ? appointments.filter((a) => dayOf(a) === day) : [];
            const waiting = inside ? requests.filter((a) => dayOf(a) === day).length : 0;
            const sessions = [booked.filter((a) => startMin(a) < MIDDAY), booked.filter((a) => startMin(a) >= MIDDAY)];
            const bars = sessions.flatMap((list, session) =>
              doctors
                .map((doctor) => ({ doctor, session, items: list.filter((a) => doctorOf(a).id === doctor.id) }))
                .filter((b) => b.items.length)
                .map((b, i) => ({ ...b, gap: session === 1 && i === 0 && sessions[0].length > 0 })),
            );
            const who = doctors.map((d) => ({ label: d.label, n: booked.filter((a) => doctorOf(a).id === d.id).length })).filter((x) => x.n);
            const name = fmtDay(day, "EEEE d MMMM");
            const bookings = count(booked.length, "booking");
            const asking = waiting ? `${count(waiting, "request")} waiting` : "";
            return (
              <button
                key={day}
                type="button"
                onClick={() => onOpenDay(day)}
                aria-current={day === today ? "date" : undefined}
                aria-label={`${name}: ${bookings}${who.length ? ` (${who.map((x) => `${x.label} ${x.n}`).join(", ")})` : ""}${asking && `, ${asking}`}. Open this day`}
                data-tip={[name, bookings, ...who.map((x) => `${x.label} ${x.n}`), asking].filter(Boolean).join("\n")}
                className="ps-day"
                style={{ borderTop: `4px solid rgb(var(${day === today ? "--ink" : "--line"}))` }}
              >
                <span className="flex items-center justify-between gap-1">
                  <span
                    className="font-display text-[22px] font-bold leading-[1.2] tabular-nums"
                    style={{ color: inside ? "rgb(var(--ink))" : "rgb(var(--ink-3) / 0.4)" }}
                  >
                    {day.slice(8)}
                  </span>
                  <span className="text-xs tabular-nums text-ink-faint">{booked.length || ""}</span>
                </span>
                <span className="mt-2 grid gap-0.5">
                  {bars.map((b) => (
                    <span
                      key={`${b.session}-${b.doctor.id}`}
                      className="ps-line"
                      style={{ background: tint(b.doctor, "--tint-bar"), borderLeftColor: solid(b.doctor), marginTop: b.gap ? 5 : 0 }}
                    >
                      {b.items.map((a) => (
                        <StatusDot key={a.id} status={a.status} />
                      ))}
                    </span>
                  ))}
                </span>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
