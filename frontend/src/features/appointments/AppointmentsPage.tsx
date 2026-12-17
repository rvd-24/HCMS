import { addDays, addMonths, differenceInCalendarDays, endOfMonth, parseISO, startOfMonth, startOfWeek } from "date-fns";
import clsx from "clsx";
import { ChevronLeft, ChevronRight, List } from "lucide-react";
import { useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { toast } from "sonner";
import { useQuickActions } from "@/app/QuickActions";
import { TopbarSlot } from "@/app/TopbarSlot";
import { Button, Card, PageLoader, Segmented } from "@/components/ui/primitives";
import { ApiError } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { doctorName, toLocalIso } from "@/lib/format";
import { useAppointments, useUpdateAppointment } from "@/lib/queries";
import type { Appointment, AppointmentStatus } from "@/lib/types";
import { AppointmentDrawer } from "./AppointmentDrawer";
import { LIMIT, ListView, passesFilters, type Filters, type View } from "./ListView";
import { MonthView } from "./MonthView";
import { RequestsCard, UpcomingCard, useApprove } from "./RequestsPanel";
import { ScheduleGrid, type DropTarget, type GridColumn } from "./ScheduleGrid";
import { CALENDAR_STATUSES, dayOf, fmtDay, onCalendar, plusDays, solid, STATUS, tint, UNASSIGNED, useScheduleDoctors, when, ymd, type ScheduleDoctor } from "./schedule";

type Range = [from: string, to: string];
const NONE: Appointment[] = [];
const navBtn = "inline-grid h-10 w-10 place-items-center rounded-full bg-surface text-ink-soft shadow-card hover:text-ink";

function rangeLabel([from, to]: Range) {
  if (from === to) return fmtDay(from, "d MMMM yyyy");
  if (from.endsWith("-01") && to === ymd(endOfMonth(parseISO(from)))) return fmtDay(from, "MMMM yyyy");
  const start = from.slice(0, 7) === to.slice(0, 7) ? "d" : from.slice(0, 4) === to.slice(0, 4) ? "d MMM" : "d MMM yyyy";
  return `${fmtDay(from, start)} – ${fmtDay(to, "d MMM yyyy")}`;
}

/** Doctor filter in the top bar; the numbers are bookings in the dates on show. */
function DoctorPills({ doctors, value, onChange, appointments }: { doctors: ScheduleDoctor[]; value: string; onChange: (id: string) => void; appointments: Appointment[] }) {
  const pill = "inline-flex min-h-11 items-center gap-2 whitespace-nowrap rounded-full px-3.5 text-[13px] font-semibold text-ink";
  const ring = (on: boolean, color: string) => `inset 0 0 0 ${on ? `2px ${color}` : "1px rgb(var(--line-2))"}`;
  return (
    <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2" role="group" aria-label="Filter calendar by doctor">
      {doctors.length > 1 && (
        <button type="button" aria-pressed={!value} onClick={() => onChange("")} className={clsx(pill, "bg-surface")} style={{ boxShadow: ring(!value, "rgb(var(--brand-600))") }}>
          All doctors
          <b className="font-bold">{appointments.length}</b>
        </button>
      )}
      {doctors.map((d) => {
        const on = value === d.id;
        return (
          <button
            key={d.id}
            type="button"
            aria-pressed={on}
            onClick={() => onChange(on ? "" : d.id)}
            className={pill}
            style={{ background: on ? tint(d) : "rgb(var(--surface))", boxShadow: ring(on, solid(d)), opacity: value && !on ? 0.65 : 1 }}
          >
            <span className="h-3 w-3 shrink-0 rounded-full" style={{ background: solid(d) }} />
            {d.label}
            <b className="font-bold">{appointments.filter((a) => a.doctor?.id === d.id).length}</b>
          </button>
        );
      })}
    </div>
  );
}

export function AppointmentsPage() {
  const { isAdmin } = useAuth();
  const { openBooking } = useQuickActions();
  const today = ymd(new Date());
  const [view, setView] = useState<View>("day");
  const [list, setList] = useState(false);
  const [date, setDate] = useState(today);
  // Dates picked by hand in the list; otherwise the day, week or month around `date`.
  const [range, setRange] = useState<Range | null>(null);
  // "View schedule" on a doctor's card links here with ?doctor=<id>.
  const [params] = useSearchParams();
  const [doctorId, setDoctorId] = useState(() => params.get("doctor") ?? "");
  const [statuses, setStatuses] = useState<AppointmentStatus[]>([]);
  const [filters, setFilters] = useState<Filters>({});
  const [selected, setSelected] = useState<Appointment | null>(null);

  const [from, to] = useMemo((): Range => {
    if (list && range) return range;
    const d = parseISO(date);
    if (view === "day") return [date, date];
    if (view === "month") return [ymd(startOfMonth(d)), ymd(endOfMonth(d))];
    const monday = startOfWeek(d, { weekStartsOn: 1 });
    return [ymd(monday), ymd(addDays(monday, 6))];
  }, [view, list, range, date]);

  const { data, isLoading } = useAppointments({ start: from, end: to, limit: 2000 });
  const booked = useMemo(() => data?.filter(onCalendar) ?? NONE, [data]);
  const { data: requestData, isLoading: requestsLoading } = useAppointments({ status: "requested" });
  // Next two weeks of booked work, for the side panel (independent of the dates being viewed).
  const { data: aheadData } = useAppointments({ start: today, end: plusDays(today, 14), status: "scheduled,confirmed,checked_in" });
  const onScreen = useMemo(() => [...booked, ...(requestData ?? NONE), ...(aheadData ?? NONE)], [booked, requestData, aheadData]);
  const { doctors, doctorOf } = useScheduleDoctors(onScreen);

  const mine = (a: Appointment) => !doctorId || a.doctor?.id === doctorId;
  const requests = (requestData ?? NONE).filter(mine);
  const upcoming = (aheadData ?? NONE).filter((a) => mine(a) && parseISO(a.end_at) >= new Date());
  const ofDoctor = booked.filter(mine);
  // In the list, the status pills count what the column filters leave.
  const counted = list ? ofDoctor.filter((a) => passesFilters(a, filters)) : ofDoctor;
  const okStatus = (a: Appointment) => !statuses.length || statuses.includes(a.status);
  const shown = ofDoctor.filter(okStatus);
  const mixed = !doctorId && doctors.length > 1;

  /* ---------- Moving through time ---------- */
  const step = (n: number) => {
    if (list && range) {
      const length = differenceInCalendarDays(parseISO(range[1]), parseISO(range[0])) + 1;
      const next: Range = [plusDays(range[0], n * length), plusDays(range[1], n * length)];
      setRange(next);
      setDate(next[0]);
    } else setDate(view === "month" ? ymd(addMonths(parseISO(date), n)) : plusDays(date, n * LIMIT[view]));
  };
  const pickRange = (which: "from" | "to", day: string) => {
    const max = LIMIT[view] - 1;
    const keep = Math.min(differenceInCalendarDays(parseISO(to), parseISO(from)), max);
    let next: Range = which === "from" ? [day, to] : [from, day];
    const length = differenceInCalendarDays(parseISO(next[1]), parseISO(next[0]));
    if (length < 0 || length > max) next = which === "from" ? [day, plusDays(day, keep)] : [plusDays(day, -keep), day];
    setRange(next);
    setDate(next[0]);
  };
  const show = (v: View, day = date) => {
    setView(v);
    setDate(day);
    setRange(null);
  };

  /* ---------- Drag and drop ---------- */
  const approve = useApprove();
  const update = useUpdateAppointment();
  const moveTo = (a: Appointment, startAt: string, toDoctor: string | undefined, allowOverlap = false) =>
    update.mutate(
      { id: a.id, start_at: startAt, doctor_id: toDoctor, allow_overlap: allowOverlap },
      {
        onSuccess: (m) => toast.success(`Moved ${m.patient.full_name} to ${when(m.start_at)}`),
        onError: (err) =>
          err instanceof ApiError && err.status === 409
            ? toast.error(err.message, { duration: 8000, action: { label: "Move anyway", onClick: () => moveTo(a, startAt, toDoctor, true) } })
            : toast.error(err.message),
      },
    );
  // A request dropped on the grid is accepted at that slot; a booked appointment is moved there.
  const onDrop = ({ appointment: a, date: day, time, doctorId: column }: DropTarget) => {
    const startAt = toLocalIso(day, time);
    if (a.status === "requested") {
      if (column && a.doctor && column !== a.doctor.id) return toast.error(`This request is for ${doctorName(a.doctor.full_name)}, so drop it in their column`);
      return approve.run(a, startAt);
    }
    if (parseISO(a.start_at).getTime() === parseISO(startAt).getTime() && (!column || column === a.doctor?.id)) return;
    moveTo(a, startAt, isAdmin && column !== a.doctor?.id ? column : undefined);
  };

  /* ---------- Calendar ---------- */
  const doctorsWithUnassigned = shown.some((a) => !a.doctor) ? [...doctors, UNASSIGNED] : doctors;
  const columns: GridColumn[] =
    view === "day"
      ? doctorsWithUnassigned
          .filter((d) => !doctorId || d.id === doctorId)
          .map((d) => ({
            key: d.id,
            title: d.label,
            doctor: d,
            slotSuffix: `with ${d.label}`,
            items: shown.filter((a) => doctorOf(a).id === d.id),
            slotContext: { date, doctorId: d.id || undefined },
          }))
      : Array.from({ length: 7 }, (_, i) => {
          const day = plusDays(from, i);
          return {
            key: day,
            title: fmtDay(day, "EEE d"),
            today: day === today,
            slotSuffix: `on ${fmtDay(day, "EEEE")}`,
            items: shown.filter((a) => dayOf(a) === day),
            slotContext: { date: day, doctorId: doctorId || undefined },
          };
        });
  const doctorOrder = (a: Appointment) => doctorsWithUnassigned.findIndex((d) => d.id === doctorOf(a).id);

  return (
    <>
      <TopbarSlot>
        <DoctorPills doctors={doctors} value={doctorId} onChange={setDoctorId} appointments={booked} />
      </TopbarSlot>
      <h1 className="sr-only">Schedule</h1>
      <div className="ps-withside grid items-start gap-4">
        <Card className="p-[22px]">
          <div className="flex flex-wrap items-center gap-2">
            <Segmented
              label="Calendar view"
              value={view}
              onChange={(v) => show(v)}
              options={[
                { value: "day", label: "Day" },
                { value: "week", label: "Week" },
                { value: "month", label: "Month" },
              ]}
            />
            <span className="inline-flex items-center gap-2">
              <button type="button" onClick={() => step(-1)} aria-label="Previous" className={navBtn}>
                <ChevronLeft className="h-5 w-5" />
              </button>
              <Button variant="secondary" onClick={() => show(view, today)} data-tip="Back to today" aria-live="polite" className="!h-10 min-w-[164px] !px-3">
                {rangeLabel([from, to])}
              </Button>
              <button type="button" onClick={() => step(1)} aria-label="Next" className={navBtn}>
                <ChevronRight className="h-5 w-5" />
              </button>
            </span>
          </div>

          <div className="mt-3.5 flex items-center gap-2">
            <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5">
              {CALENDAR_STATUSES.map((s) => {
                const on = statuses.includes(s);
                return (
                  <button
                    key={s}
                    type="button"
                    aria-pressed={on}
                    onClick={() => setStatuses(on ? statuses.filter((x) => x !== s) : [...statuses, s])}
                    className={clsx("ps-pill inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2 py-1.5 text-xs font-semibold leading-none", STATUS[s].pill)}
                    style={{ opacity: statuses.length && !on ? 0.5 : 1, boxShadow: on ? "inset 0 0 0 1.5px currentColor" : "none" }}
                  >
                    <span className={clsx("h-[7px] w-[7px] shrink-0 rounded-full", STATUS[s].dot)} />
                    {STATUS[s].label}
                    <b className="ml-0.5 font-bold">{counted.filter((a) => a.status === s).length}</b>
                  </button>
                );
              })}
            </div>
            <button
              type="button"
              aria-label="List view"
              aria-pressed={list}
              data-tip={list ? "Back to calendar" : "Show as list"}
              onClick={() => {
                setList(!list);
                setRange(null);
              }}
              className={clsx("inline-grid h-10 w-10 shrink-0 place-items-center rounded-full shadow-card", list ? "bg-brand-50 text-brand-700" : "bg-surface text-ink-soft hover:text-ink")}
            >
              <List className="h-5 w-5" strokeWidth={1.9} aria-hidden />
            </button>
          </div>

          <div className="mt-4">
            {list ? (
              <ListView
                view={view}
                from={from}
                to={to}
                onRange={pickRange}
                appointments={shown}
                filters={filters}
                onFilters={setFilters}
                statusFiltered={statuses.length > 0}
                onClear={() => {
                  setStatuses([]);
                  setFilters({});
                }}
                loading={isLoading}
                doctorOf={doctorOf}
                onOpen={setSelected}
              />
            ) : isLoading ? (
              <PageLoader />
            ) : view === "month" ? (
              <MonthView from={from} to={to} appointments={shown} requests={requests} doctors={doctorsWithUnassigned} doctorOf={doctorOf} onOpenDay={(day) => show("day", day)} />
            ) : (
              <ScheduleGrid
                columns={columns}
                view={view}
                doctorOf={doctorOf}
                doctorOrder={doctorOrder}
                onSelect={setSelected}
                onSlot={({ date: day, time, doctorId: d }) => openBooking({ date: day, time, doctorId: d })}
                onDrop={onDrop}
              />
            )}
          </div>
        </Card>
        <div className="ps-aside grid content-start gap-4">
          <RequestsCard requests={requests} loading={requestsLoading} doctorOf={mixed ? doctorOf : undefined} onOpen={setSelected} />
          <UpcomingCard upcoming={upcoming} doctorOf={mixed ? doctorOf : undefined} onOpen={setSelected} />
        </div>
      </div>
      {selected && <AppointmentDrawer appointmentId={selected.id} initial={selected} onClose={() => setSelected(null)} />}
    </>
  );
}
