import clsx from "clsx";
import { format } from "date-fns";
import {
  Activity,
  CalendarCheck2,
  CalendarClock,
  FileScan,
  History,
  ShieldCheck,
  Stethoscope,
  UserCheck,
  UserRound,
  Users,
  type LucideIcon,
} from "lucide-react";
import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useQuickActions } from "@/app/QuickActions";
import { AppointmentBadge, Delta, DoctorStatusBadge, StatCard } from "@/components/domain";
import { Avatar, Button, Card, CardHeader, EmptyState, PageLoader, Segmented } from "@/components/ui/primitives";
import { LivePill, QueueGauge, Ring, SERIES_COLORS } from "@/components/viz";
import { AppointmentDrawer } from "@/features/appointments/AppointmentDrawer";
import { doctorName, fmtDateTime, fmtTime } from "@/lib/format";
import { useAdminDashboard } from "@/lib/queries";
import type { Appointment, AuditEvent, DoctorStatus } from "@/lib/types";
import { TrendChart } from "./TrendChart";

export function greeting() {
  const h = new Date().getHours();
  return h < 12 ? "Good morning" : h < 17 ? "Good afternoon" : "Good evening";
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** Split a day's appointments the same way the trend chart does: completed / not yet seen / missed. */
export function queueSegments(today: Appointment[]) {
  const c = { completed: 0, open: 0, missed: 0 };
  today.forEach((a) => {
    if (a.status === "requested") return; // not booked yet
    if (a.status === "completed") c.completed++;
    else if (a.status === "cancelled" || a.status === "no_show") c.missed++;
    else c.open++;
  });
  return [
    { key: "completed", label: "Completed", value: c.completed, color: SERIES_COLORS.completed },
    { key: "open", label: "Not yet seen", value: c.open, color: SERIES_COLORS.open },
    { key: "missed", label: "Cancelled or no-show", value: c.missed, color: SERIES_COLORS.missed },
  ];
}

export function QueueCard({ today, title = "Today’s queue" }: { today: Appointment[]; title?: string }) {
  const segments = queueSegments(today);
  return (
    <Card className="flex flex-col">
      <CardHeader title={title} subtitle={`Where today’s ${plural(today.length, "appointment")} stand`} actions={<LivePill />} />
      <div className="flex flex-1 flex-col px-[22px] pb-[22px]">
        <div className="mx-auto mt-1 w-full max-w-[240px]">
          <QueueGauge
            segments={segments}
            center={
              <>
                <p className="num text-[2.6rem] font-semibold leading-none text-ink">{today.length}</p>
                <p className="text-[13px] text-ink-soft">appointments today</p>
              </>
            }
          />
        </div>
        <ul className="mt-4 grid gap-2 text-sm">
          {segments.map((s) => (
            <li key={s.key} className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-2 text-ink-soft">
                <i className="inline-block h-2.5 w-2.5 rounded-[3px]" style={{ background: s.color }} />
                {s.label}
              </span>
              <b className="font-semibold tabular-nums text-ink">{s.value}</b>
            </li>
          ))}
        </ul>
      </div>
    </Card>
  );
}

const ENTITY_ICON: Record<string, LucideIcon> = {
  appointment: CalendarCheck2,
  document: FileScan,
  patient: UserRound,
  visit: Stethoscope,
  doctor: Stethoscope,
  user: ShieldCheck,
};

export function ActivityTimeline({ events, className }: { events: AuditEvent[]; className?: string }) {
  if (!events.length) return <p className="px-2 py-6 text-center text-sm text-ink-soft">Nothing yet. Bookings, uploads and edits will show up here.</p>;
  return (
    <ol className={clsx("grid", className)}>
      {events.map((e) => {
        const Icon = ENTITY_ICON[e.entity_type] ?? History;
        return (
          <li key={e.id} className="flex gap-3 border-t border-line py-3 first:border-t-0 first:pt-0">
            <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-sunk text-ink-soft">
              <Icon className="h-4 w-4" />
            </span>
            <div className="min-w-0">
              <p className="text-sm text-ink">
                <span className="font-semibold">{e.actor}</span> <span className="text-ink-soft">{e.action.replace(/[._]/g, " ")}</span>
              </p>
              {e.summary && <p className="truncate text-[13px] text-ink-soft">{e.summary}</p>}
              <p className="mt-0.5 text-xs text-ink-faint">{fmtDateTime(e.created_at)}</p>
            </div>
          </li>
        );
      })}
    </ol>
  );
}

export function AdminDashboard() {
  const { data, isLoading } = useAdminDashboard();
  const { openBooking, openUpload } = useQuickActions();
  const navigate = useNavigate();
  const [doctorFilter, setDoctorFilter] = useState<"all" | DoctorStatus>("all");
  const [selected, setSelected] = useState<Appointment | null>(null);
  const [showAll, setShowAll] = useState(false);

  if (isLoading || !data) return <PageLoader label="Loading your clinic" />;
  const { kpis } = data;
  const doctors = data.doctors.filter((d) => doctorFilter === "all" || d.status === doctorFilter);
  const available = data.doctors.filter((d) => d.status === "available").length;
  const donePct = kpis.today_total ? Math.round((kpis.completed_today / kpis.today_total) * 100) : 0;
  const allFree = available === data.doctors.length && available > 0;

  return (
    <div className="flex flex-col gap-4">
      {/* Hero + queue */}
      <section className="grid gap-4 xl:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]" aria-label="Today">
        <div className="relative grid items-end gap-5 overflow-hidden rounded-3xl bg-[linear-gradient(150deg,rgb(var(--deep-a)),rgb(var(--deep-b)))] p-7 text-white md:grid-cols-[minmax(0,1fr)_auto]">
          <div>
            <h1 className="font-display text-[clamp(2rem,3.2vw,2.6rem)] font-medium leading-[1.05] tracking-[-0.025em] text-white">{greeting()}</h1>
            <p className="mt-2.5 flex items-center gap-2.5 text-sm font-semibold">
              {format(new Date(), "EEEE, d MMMM")}
              <span className="inline-flex items-center gap-1.5 rounded-full bg-white/15 px-2.5 py-[5px] text-xs font-semibold text-white">
                <span className="h-[7px] w-[7px] rounded-full bg-lime-300" />
                Live
              </span>
            </p>
            <p className="mt-2.5 max-w-[42ch] text-white/90">
              {kpis.today_total
                ? `${plural(kpis.today_total, "appointment")} today · ${plural(kpis.checked_in, "patient")} checked in · ${
                    allFree ? `all ${available} doctors` : plural(available, "doctor")
                  } free right now.`
                : `A quiet day so far. ${plural(available, "doctor")} free right now.`}
            </p>
            <div className="mt-[22px] flex flex-wrap gap-2">
              <Button icon={CalendarCheck2} className="!bg-white !text-[#121A26] !shadow-none hover:!bg-lime-300" onClick={() => openBooking()}>
                Book appointment
              </Button>
              <Button icon={FileScan} className="!bg-white/15 !text-white !shadow-none ring-1 ring-inset ring-white/30 hover:!bg-white/20" onClick={() => openUpload()}>
                Upload prescription
              </Button>
            </div>
          </div>
          <div className="flex items-center gap-3.5 self-start rounded-[18px] bg-white/10 px-[18px] py-3.5 ring-1 ring-inset ring-white/20 md:self-auto">
            <Ring value={kpis.completed_today} max={kpis.today_total} size={64} stroke={7} color="#e2f58f" />
            <span>
              <span className="block text-[13px] text-white/90">Day progress</span>
              <strong className="block font-display text-xl font-semibold text-white">
                {kpis.completed_today} of {kpis.today_total} seen
              </strong>
              <span className="block text-[13px] text-white/90">{donePct}%</span>
            </span>
          </div>
        </div>
        <QueueCard today={data.today} />
      </section>

      {/* KPI tiles */}
      <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4" aria-label="Key numbers">
        <StatCard
          featured
          icon={Users}
          label="Today’s appointments"
          value={kpis.today_total}
          hint={<Delta value={kpis.today_total - kpis.today_total_yesterday} />}
          onClick={() => navigate("/appointments")}
        />
        <StatCard
          icon={UserCheck}
          label="Checked in now"
          value={kpis.checked_in}
          hint={`${kpis.completed_today} completed today`}
          chart={
            <div className="h-2 overflow-hidden rounded-full bg-sunk ring-1 ring-inset ring-line" role="img" aria-label={`${donePct}% of today’s list seen`}>
              <i className="block h-full rounded-full bg-brand-600" style={{ width: `${donePct}%` }} />
            </div>
          }
        />
        <StatCard icon={CalendarClock} label="Next 7 days" value={kpis.upcoming_7d} hint="Upcoming appointments" onClick={() => navigate("/appointments")} />
        <StatCard
          icon={FileScan}
          label="Awaiting review"
          value={kpis.pending_review}
          hint={kpis.pending_review ? "Prescriptions to confirm" : "Inbox is clear"}
          onClick={() => navigate("/prescriptions")}
          chart={
            <div className="grid grid-cols-2 gap-2 text-xs text-ink-soft">
              <div className="rounded-xl bg-sunk px-2.5 py-2">
                <b className="block font-display text-lg font-semibold text-ink">{kpis.patients_total}</b>
                Patients
              </div>
              <div className="rounded-xl bg-sunk px-2.5 py-2">
                <b className="block font-display text-lg font-semibold text-ink">{kpis.visits_30d}</b>
                Visits · 30 days
              </div>
            </div>
          }
        />
      </section>

      {/* Trends + doctors */}
      <section className="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(0,340px)]" aria-label="Trends and doctors">
        <Card>
          <CardHeader
            title="Appointment trends"
            subtitle={`Last ${Math.max(0, data.trend.length - 8)} days, today, and the week ahead`}
            actions={
              <Link to="/appointments">
                <Button variant="ghost" size="sm">
                  Open schedule
                </Button>
              </Link>
            }
          />
          <div className="px-[22px] pb-[22px]">
            <TrendChart data={data.trend} />
          </div>
        </Card>

        <Card>
          <CardHeader
            title="Doctors"
            subtitle={`${available} of ${data.doctors.length} available`}
            actions={
              <Segmented
                label="Filter doctors"
                value={doctorFilter}
                onChange={setDoctorFilter}
                options={[
                  { value: "all", label: "All" },
                  { value: "available", label: "Free" },
                  { value: "in_session", label: "Busy" },
                ]}
              />
            }
            className="flex-wrap"
          />
          <ul className="grid px-[22px] pb-[22px]">
            {doctors.map((d) => (
              <li key={d.id} className="flex items-center gap-3 border-t border-line py-3 first:border-t-0">
                <span className="flex min-w-0 flex-1 items-center gap-3">
                  <Avatar name={d.full_name} />
                  <span className="min-w-0 leading-snug">
                    <strong className="block truncate font-semibold text-ink">{doctorName(d.full_name)}</strong>
                    <small className="block truncate text-[13px] text-ink-faint">{d.specialty ?? "Specialty not set"}</small>
                  </span>
                </span>
                <span className="grid shrink-0 justify-items-end gap-1.5">
                  <span className="whitespace-nowrap text-[13px] text-ink-faint">
                    <b className="font-display text-base font-semibold text-ink">{d.today_count ?? 0}</b> today
                  </span>
                  <DoctorStatusBadge status={d.status} />
                </span>
              </li>
            ))}
            {!doctors.length && <li className="py-4 text-sm text-ink-faint">No doctors are in session right now.</li>}
          </ul>
        </Card>
      </section>

      {/* Bookings + activity */}
      <section className="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(0,340px)]" aria-label="Bookings and activity">
        <Card>
          <CardHeader
            icon={CalendarCheck2}
            title="Today’s bookings"
            subtitle={plural(data.today.length, "appointment")}
            actions={
              <Link to="/appointments">
                <Button variant="ghost" size="sm">
                  Open schedule
                </Button>
              </Link>
            }
          />
          {data.today.length ? (
            <>
              <div className="overflow-x-auto">
                <table className="table-base min-w-[560px]">
                  <caption className="sr-only">Today’s bookings</caption>
                  <thead>
                    <tr>
                      <th>Time</th>
                      <th>Patient</th>
                      <th>Doctor · reason</th>
                      <th>Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(showAll ? data.today : data.today.slice(0, 8)).map((a) => (
                      <tr key={a.id}>
                        <td className="whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => setSelected(a)}
                            className="font-semibold tabular-nums text-ink hover:underline"
                            aria-label={`${fmtTime(a.start_at)}, details for ${a.patient.full_name}`}
                          >
                            {fmtTime(a.start_at)}
                          </button>
                        </td>
                        <td>
                          <Link to={`/patients/${a.patient.id}`} className="font-semibold text-ink hover:underline">
                            {a.patient.full_name}
                          </Link>
                          {a.patient.mrn && <span className="block text-[13px] text-ink-faint">{a.patient.mrn}</span>}
                        </td>
                        <td className="max-w-[260px]">
                          <span className="block truncate">{doctorName(a.doctor?.full_name)}</span>
                          {a.reason && <span className="block truncate text-[13px] text-ink-faint">{a.reason}</span>}
                        </td>
                        <td>
                          <AppointmentBadge status={a.status} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {data.today.length > 8 && (
                <div className="mx-[22px] mb-3 flex justify-center border-t border-line pt-3">
                  <Button variant="ghost" size="sm" onClick={() => setShowAll((v) => !v)}>
                    {showAll ? "Show fewer" : `Show all ${data.today.length}`}
                  </Button>
                </div>
              )}
            </>
          ) : (
            <EmptyState
              icon={CalendarCheck2}
              title="No appointments today"
              description="Book one, or upload a prescription and the follow-up books itself."
              action={<Button onClick={() => openBooking()}>Book one</Button>}
            />
          )}
        </Card>

        <Card>
          <CardHeader
            icon={Activity}
            title="Recent activity"
            actions={
              <Link to="/activity">
                <Button variant="ghost" size="sm">
                  View all
                </Button>
              </Link>
            }
          />
          <div className="px-[22px] pb-[22px]">
            <ActivityTimeline events={data.activity} />
          </div>
        </Card>
      </section>
      {selected && <AppointmentDrawer appointmentId={selected.id} initial={selected} onClose={() => setSelected(null)} />}
    </div>
  );
}
