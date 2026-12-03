import { addDays, addWeeks, format, isSameDay, isToday, parseISO, startOfWeek } from "date-fns";
import clsx from "clsx";
import { CalendarDays, CalendarPlus, ChevronLeft, ChevronRight, MousePointerClick, Search } from "lucide-react";
import { useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { toast } from "sonner";
import { useQuickActions } from "@/app/QuickActions";
import { AppointmentBadge, PersonCell } from "@/components/domain";
import { Avatar, Badge, Button, Card, EmptyState, Input, PageHeader, PageLoader, Segmented, Select } from "@/components/ui/primitives";
import { ApiError } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { APPOINTMENT_STATUS, doctorName, fmtTime, toLocalIso } from "@/lib/format";
import { useAppointments, useDoctors, useUpdateAppointment } from "@/lib/queries";
import type { Appointment, AppointmentStatus } from "@/lib/types";
import { AppointmentDrawer } from "./AppointmentDrawer";
import { RequestsCard, UpcomingCard, useApprove } from "./RequestsPanel";
import { ScheduleGrid, type DropTarget, type GridColumn } from "./ScheduleGrid";

type View = "day" | "week" | "list";
const ymd = (d: Date) => format(d, "yyyy-MM-dd");
/** Holds a slot on the calendar (requests don't until approved; cancellations no longer do). */
const onCalendar = (a: Appointment) => a.status !== "cancelled" && a.status !== "requested";

const navBtn = "inline-grid h-10 w-10 place-items-center rounded-full bg-surface text-ink-soft shadow-card hover:text-ink";

/** Day tiles for the visible week with the number booked; click one to open that day. */
function WeekStrip({ start, anchor, appointments, onPick }: { start: Date; anchor: Date; appointments: Appointment[]; onPick: (d: Date) => void }) {
  return (
    <div className="mt-4 grid grid-cols-[repeat(7,minmax(74px,1fr))] gap-2 overflow-x-auto" aria-label="This week">
      {Array.from({ length: 7 }, (_, i) => {
        const day = addDays(start, i);
        const count = appointments.filter((a) => onCalendar(a) && isSameDay(parseISO(a.start_at), day)).length;
        const today = isToday(day);
        return (
          <button
            key={i}
            type="button"
            onClick={() => onPick(day)}
            aria-current={today ? "date" : undefined}
            className={clsx(
              "grid justify-items-center gap-0.5 rounded-[14px] px-1.5 py-2.5 transition-colors",
              today ? "bg-brand-600 text-on-brand" : clsx("bg-sunk text-ink ring-1 ring-inset hover:ring-field", isSameDay(day, anchor) ? "ring-ink" : "ring-line"),
            )}
          >
            <small className={clsx("text-xs font-semibold uppercase tracking-[0.05em]", today ? "text-on-brand" : "text-ink-faint")}>{format(day, "EEE")}</small>
            <b className="font-display text-[22px] font-semibold leading-tight">{format(day, "d")}</b>
            <span className={clsx("text-xs", today ? "text-on-brand" : "text-ink-soft")}>{count ? `${count} booked` : "Free"}</span>
          </button>
        );
      })}
    </div>
  );
}

export function AppointmentsPage() {
  const { user, isAdmin } = useAuth();
  const { openBooking } = useQuickActions();
  // Doctors work a day at a time; the front desk plans the week.
  const [view, setView] = useState<View>(isAdmin ? "week" : "day");
  const [anchor, setAnchor] = useState(new Date());
  // "View schedule" on a doctor's card links here with ?doctor=<id>.
  const [params] = useSearchParams();
  const [doctorId, setDoctorId] = useState(() => params.get("doctor") ?? "");
  const [statusFilter, setStatusFilter] = useState("");
  const [q, setQ] = useState("");
  const [selected, setSelected] = useState<Appointment | null>(null);
  const { data: doctors } = useDoctors();

  const range = useMemo(() => {
    if (view === "day") return { start: anchor, end: anchor };
    const start = startOfWeek(anchor, { weekStartsOn: 1 });
    return { start, end: addDays(start, 6) };
  }, [view, anchor]);

  const { data, isLoading } = useAppointments({
    start: ymd(range.start),
    end: ymd(range.end),
    doctor_id: doctorId || undefined,
    status: view === "list" ? statusFilter || undefined : undefined,
    q: view === "list" ? q || undefined : undefined,
  });
  const appointments = data ?? [];
  const visible = view === "list" ? appointments : appointments.filter(onCalendar);
  const { data: requestData, isLoading: requestsLoading } = useAppointments({ status: "requested", doctor_id: doctorId || undefined });
  // Next two weeks of booked work, for the side panel (independent of the day/week being viewed).
  const { data: aheadData } = useAppointments({
    start: ymd(new Date()),
    end: ymd(addDays(new Date(), 14)),
    doctor_id: doctorId || undefined,
    status: "scheduled,confirmed,checked_in",
  });
  const upcoming = (aheadData ?? []).filter((a) => parseISO(a.end_at) >= new Date());
  const requests = requestData ?? [];
  const approve = useApprove();
  const update = useUpdateAppointment();

  const moveTo = (a: Appointment, startAt: string, doctorId: string | undefined, allowOverlap = false) =>
    update.mutate(
      { id: a.id, start_at: startAt, doctor_id: doctorId, allow_overlap: allowOverlap },
      {
        onSuccess: (m) => toast.success(`Moved ${m.patient.full_name} to ${format(parseISO(m.start_at), "EEE d MMM, h:mm a")}`, { description: "Patient and doctor notified." }),
        onError: (err) =>
          err instanceof ApiError && err.status === 409
            ? toast.error(err.message, { action: { label: "Move anyway", onClick: () => moveTo(a, startAt, doctorId, true) } })
            : toast.error(err.message),
      },
    );

  // A request dropped on the grid is approved at that slot; a booked appointment is moved there.
  const onDrop = ({ appointment: a, date, time, doctorId: column }: DropTarget) => {
    const startAt = toLocalIso(date, time);
    if (a.status === "requested") {
      if (column && a.doctor && column !== a.doctor.id) return toast.error(`This request is for ${doctorName(a.doctor.full_name)} — drop it in their column.`);
      return approve.run(a, startAt);
    }
    if (parseISO(a.start_at).getTime() === parseISO(startAt).getTime() && (!column || column === a.doctor?.id)) return;
    moveTo(a, startAt, isAdmin && column !== a.doctor?.id ? column : undefined);
  };

  const step = (dir: number) => setAnchor((d) => (view === "day" ? addDays(d, dir) : addWeeks(d, dir)));
  const label =
    view === "day"
      ? format(anchor, "EEEE, d MMMM yyyy")
      : `${format(range.start, "d MMM")} – ${format(range.end, range.start.getMonth() === range.end.getMonth() ? "d" : "d MMM")}, ${format(range.end, "yyyy")}`;

  const columns: GridColumn[] = useMemo(() => {
    if (view === "day") {
      // Admin's day view: one column per doctor — who's free when, at a glance.
      const cols = (doctorId ? doctors?.filter((d) => d.id === doctorId) : isAdmin ? doctors : doctors?.filter((d) => d.id === user?.doctor?.id)) ?? [];
      return cols.map((d) => ({
        key: d.id,
        header: (
          <span className="flex items-center justify-center gap-2">
            <Avatar name={d.full_name} size="sm" />
            <span className="truncate text-sm font-semibold text-ink">{doctorName(d.full_name)}</span>
          </span>
        ),
        items: visible.filter((a) => a.doctor?.id === d.id),
        slotContext: { date: ymd(anchor), doctorId: d.id },
      }));
    }
    return Array.from({ length: 7 }, (_, i) => {
      const day = addDays(range.start, i);
      return {
        key: ymd(day),
        highlight: isToday(day),
        header: (
          <span>
            {format(day, "EEE")}
            <b className={clsx("block font-display text-lg font-semibold", isToday(day) ? "text-brand-700" : "text-ink")}>{format(day, "d")}</b>
          </span>
        ),
        items: visible.filter((a) => isSameDay(parseISO(a.start_at), day)),
        slotContext: { date: ymd(day), doctorId: doctorId || undefined },
      };
    });
  }, [view, doctors, doctorId, visible, range.start, anchor, isAdmin, user]);

  const counts = useMemo(() => {
    const c: Partial<Record<AppointmentStatus, number>> = {};
    appointments.forEach((a) => (c[a.status] = (c[a.status] ?? 0) + 1));
    return c;
  }, [appointments]);

  const sideCards = (
    <>
      <RequestsCard
        requests={requests}
        loading={requestsLoading}
        showDoctor={isAdmin && !doctorId}
        onOpen={setSelected}
        subtitle={isAdmin ? "Doctors and patients asking for a slot" : "Patients asking to see you"}
      />
      <UpcomingCard upcoming={upcoming} showDoctor={isAdmin && !doctorId} onOpen={setSelected} />
    </>
  );
  const todayCount = appointments.filter((a) => onCalendar(a) && isToday(parseISO(a.start_at))).length;
  const summary = [
    format(new Date(), "EEEE, d MMMM"),
    view === "day" && isToday(anchor) ? `${todayCount} appointment${todayCount === 1 ? "" : "s"} today` : `${visible.length} appointment${visible.length === 1 ? "" : "s"} ${view === "day" ? "on this day" : "this week"}`,
    requests.length ? `${requests.length} request${requests.length === 1 ? "" : "s"} waiting` : null,
  ]
    .filter(Boolean)
    .join(" · ");

  return (
    <>
      <PageHeader
        title={isAdmin ? "Appointments" : "My schedule"}
        subtitle={summary}
        actions={
          isAdmin && (
            <Button icon={CalendarPlus} onClick={() => openBooking({ doctorId: doctorId || undefined })}>
              Book appointment
            </Button>
          )
        }
      />

      <div className={clsx("grid items-start gap-4", !isAdmin && "xl:grid-cols-[minmax(0,1fr)_minmax(0,340px)]")}>
        <Card className="p-[22px]">
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex flex-wrap items-center gap-2">
              <Segmented
                label="Calendar view"
                value={view}
                onChange={setView}
                options={[
                  { value: "day", label: "Day" },
                  { value: "week", label: "Week" },
                  { value: "list", label: "List" },
                ]}
              />
              <span className="inline-flex items-center gap-2">
                <button type="button" onClick={() => step(-1)} aria-label="Previous" className={navBtn}>
                  <ChevronLeft className="h-5 w-5" />
                </button>
                <Button variant="secondary" size="sm" onClick={() => setAnchor(new Date())}>
                  Today
                </Button>
                <button type="button" onClick={() => step(1)} aria-label="Next" className={navBtn}>
                  <ChevronRight className="h-5 w-5" />
                </button>
              </span>
              <span className="px-1.5 font-display text-base font-semibold text-ink">{label}</span>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {view === "list" && (
                <>
                  <div className="relative">
                    <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-faint" />
                    <Input className="!h-10 w-48 pl-9" placeholder="Filter by patient" aria-label="Filter by patient" value={q} onChange={(e) => setQ(e.target.value)} />
                  </div>
                  <Select className="!h-10 w-40" aria-label="Status" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
                    <option value="">All statuses</option>
                    {Object.entries(APPOINTMENT_STATUS).map(([k, v]) => (
                      <option key={k} value={k}>
                        {v.label}
                      </option>
                    ))}
                  </Select>
                </>
              )}
              {isAdmin && (
                <Select className="!h-10 w-56" aria-label="Doctor" value={doctorId} onChange={(e) => setDoctorId(e.target.value)}>
                  <option value="">All doctors</option>
                  {doctors?.map((d) => (
                    <option key={d.id} value={d.id}>
                      {doctorName(d.full_name)}
                    </option>
                  ))}
                </Select>
              )}
            </div>
          </div>

          {view === "week" && <WeekStrip start={range.start} anchor={anchor} appointments={appointments} onPick={(d) => (setAnchor(d), setView("day"))} />}

          {view !== "list" && (
            <div className="mt-3.5 flex flex-wrap items-center gap-2">
              {(["scheduled", "confirmed", "checked_in", "in_consultation", "completed", "no_show"] as AppointmentStatus[]).map((s) => (
                <Badge key={s} tone={APPOINTMENT_STATUS[s].tone}>
                  {APPOINTMENT_STATUS[s].label}
                  <b className="ml-0.5 font-bold">{counts[s] ?? 0}</b>
                </Badge>
              ))}
              <span className="ml-auto inline-flex items-center gap-2 text-[13px] text-ink-soft">
                <MousePointerClick className="h-4 w-4" /> Click a slot to book, drag to move, or use Approve on a request
              </span>
            </div>
          )}

          <div className="mt-4">
            {isLoading ? (
              <PageLoader />
            ) : view === "list" ? (
              appointments.length ? (
                <div className="-mx-[22px] overflow-x-auto">
                  <table className="table-base min-w-[640px]">
                    <thead>
                      <tr>
                        <th>Date & time</th>
                        <th>Patient</th>
                        {isAdmin && <th>Doctor</th>}
                        <th>Reason</th>
                        <th>Status</th>
                        <th>
                          <span className="sr-only">Action</span>
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {appointments.map((a) => (
                        <tr key={a.id}>
                          <td className="whitespace-nowrap">
                            <span className="block font-semibold text-ink">{format(parseISO(a.start_at), "EEE, d MMM")}</span>
                            <span className="text-[13px] text-ink-faint">{fmtTime(a.start_at)}</span>
                          </td>
                          <td>
                            <PersonCell name={a.patient.full_name} sub={a.patient.mrn ?? undefined} href={`/patients/${a.patient.id}`} avatar={false} />
                          </td>
                          {isAdmin && <td className="whitespace-nowrap">{doctorName(a.doctor?.full_name)}</td>}
                          <td className="max-w-[220px] truncate text-ink-soft">{a.reason}</td>
                          <td>
                            <AppointmentBadge status={a.status} />
                          </td>
                          <td className="text-right">
                            <Button size="sm" variant="ghost" onClick={() => setSelected(a)}>
                              Details
                            </Button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <EmptyState icon={CalendarDays} title="No appointments in this range" />
              )
            ) : (
              <ScheduleGrid
                columns={columns}
                showDoctor={isAdmin && view === "week" && !doctorId}
                onSelect={setSelected}
                onSlot={({ date, time, doctorId: d }) => openBooking({ date, time, doctorId: d })}
                onDrop={onDrop}
              />
            )}
          </div>
        </Card>
        {isAdmin ? <div className="grid items-start gap-4 lg:grid-cols-2">{sideCards}</div> : <div className="grid content-start gap-4">{sideCards}</div>}
      </div>
      {selected && <AppointmentDrawer appointmentId={selected.id} initial={selected} onClose={() => setSelected(null)} />}
    </>
  );
}
