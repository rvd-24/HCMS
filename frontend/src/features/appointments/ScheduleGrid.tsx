// Time-grid used for both views: Week (columns = days) and Day (columns = doctors).
// Bookings are tinted in the doctor's colour; a dot carries the status.
// Appointments (and requests from the side panel) can be dragged onto it to set their time.
import clsx from "clsx";
import { parseISO } from "date-fns";
import { useState, type DragEvent } from "react";
import { Avatar } from "@/components/ui/primitives";
import { fmtTime, isActive, OPD_SESSIONS } from "@/lib/format";
import type { Appointment } from "@/lib/types";
import { clock, hhmm, lengthMin, solid, startMin, STATUS, tint, type ScheduleDoctor } from "./schedule";
import { StatusDot } from "./StatusDot";

const START_HOUR = 8;
const END_HOUR = 19;
const SLOT_PX = 52; // per 30 minutes
const SNAP_MIN = 15;
const DRAG_TYPE = "application/x-prescript-appointment";

// The browser only reveals drag data on drop, so the item being dragged is kept here for the
// live drop preview (its length) while it is over the grid.
let dragging: Appointment | null = null;

/** Make an element draggable onto the grid as this appointment. */
export function appointmentDragProps(a: Appointment) {
  return {
    draggable: true,
    onDragStart: (e: DragEvent) => {
      dragging = a;
      e.dataTransfer.setData(DRAG_TYPE, a.id);
      e.dataTransfer.effectAllowed = "move";
    },
    onDragEnd: () => (dragging = null),
  };
}

const FIRST_OPD = Math.min(...OPD_SESSIONS.map((s) => s.start));
const LAST_OPD = Math.max(...OPD_SESSIONS.map((s) => s.end));
/** Start of each break between OPD sessions (where the "Closed" label goes). */
const BREAKS = OPD_SESSIONS.map((s) => s.end).filter((end) => end < LAST_OPD && !OPD_SESSIONS.some((s) => s.start <= end && end < s.end));

export interface GridColumn {
  key: string;
  title: string;
  /** Day view: the column's doctor. */
  doctor?: ScheduleDoctor;
  today?: boolean;
  /** Said after the time on an empty slot, e.g. "on Tuesday". */
  slotSuffix: string;
  items: Appointment[];
  /** What a click on an empty slot in this column should prefill. */
  slotContext: { date: string; doctorId?: string };
}

export interface DropTarget {
  appointment: Appointment;
  date: string;
  time: string;
  doctorId?: string;
}

/** Side-by-side lanes for overlapping appointments within one column. Where they all overlap
    each other, the doctors keep the same left-to-right order all day. */
function layout(items: Appointment[], order: (a: Appointment) => number) {
  const sorted = [...items].sort((a, b) => a.start_at.localeCompare(b.start_at));
  const placed: { a: Appointment; lane: number; lanes: number }[] = [];
  let cluster: typeof placed = [];
  let clusterEnd = 0;
  let laneEnds: number[] = [];
  const flush = () => {
    const lanes = Math.max(1, laneEnds.length);
    cluster.forEach((c) => (c.lanes = lanes));
    if (cluster.length === lanes) [...cluster].sort((x, y) => order(x.a) - order(y.a)).forEach((c, lane) => (c.lane = lane));
    cluster = [];
    laneEnds = [];
  };
  for (const a of sorted) {
    const s = parseISO(a.start_at).getTime();
    const e = parseISO(a.end_at).getTime();
    if (cluster.length && s >= clusterEnd) flush();
    let lane = laneEnds.findIndex((end) => end <= s);
    if (lane === -1) lane = laneEnds.push(e) - 1;
    else laneEnds[lane] = e;
    const item = { a, lane, lanes: 1 };
    cluster.push(item);
    placed.push(item);
    clusterEnd = Math.max(clusterEnd, e);
  }
  flush();
  return placed;
}

export function ScheduleGrid({
  columns,
  view,
  doctorOf,
  doctorOrder,
  onSelect,
  onSlot,
  onDrop,
}: {
  columns: GridColumn[];
  view: "day" | "week";
  doctorOf: (a: Appointment) => ScheduleDoctor;
  doctorOrder: (a: Appointment) => number;
  onSelect: (a: Appointment) => void;
  onSlot: (ctx: { date: string; time: string; doctorId?: string }) => void;
  /** An appointment or request was dropped on a slot. */
  onDrop?: (target: DropTarget) => void;
}) {
  const day = view === "day";
  const slots = Array.from({ length: (END_HOUR - START_HOUR) * 2 }, (_, i) => i);
  const height = slots.length * SLOT_PX;
  const [preview, setPreview] = useState<{ col: string; minutes: number; length: number } | null>(null);

  // Start time (minutes since midnight) of the 15-minute slot under the pointer, kept inside the grid.
  const minutesAt = (e: DragEvent<HTMLElement>, length: number) => {
    const y = e.clientY - e.currentTarget.getBoundingClientRect().top;
    const raw = START_HOUR * 60 + (y / SLOT_PX) * 30;
    return Math.min(END_HOUR * 60 - length, Math.max(START_HOUR * 60, Math.floor(raw / SNAP_MIN) * SNAP_MIN));
  };
  const dropHandlers = (c: GridColumn) =>
    onDrop && {
      onDragOver: (e: DragEvent<HTMLDivElement>) => {
        if (!dragging || !e.dataTransfer.types.includes(DRAG_TYPE)) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = "move";
        const length = lengthMin(dragging);
        const minutes = minutesAt(e, length);
        if (preview?.col !== c.key || preview.minutes !== minutes) setPreview({ col: c.key, minutes, length });
      },
      onDragLeave: (e: DragEvent<HTMLDivElement>) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setPreview(null);
      },
      onDrop: (e: DragEvent<HTMLDivElement>) => {
        e.preventDefault();
        setPreview(null);
        const a = dragging;
        dragging = null;
        if (!a) return;
        onDrop({ appointment: a, date: c.slotContext.date, time: hhmm(minutesAt(e, lengthMin(a))), doctorId: c.slotContext.doctorId });
      },
    };

  return (
    <div className="overflow-x-auto rounded-[18px] ring-1 ring-inset ring-line">
      {/* Fills the card; only scrolls sideways when the columns genuinely don't fit, e.g. a week on a narrow screen. */}
      <div style={{ display: "grid", gridTemplateColumns: `64px repeat(${columns.length}, minmax(${day ? 124 : 96}px, 1fr))` }}>
        <div className="sticky left-0 z-10 border-b border-line bg-surface" />
        {columns.map((c) => (
          <div
            key={c.key}
            className="border-b border-l border-line bg-surface px-2 py-2.5 text-center text-[13px] font-semibold"
            style={{ boxShadow: `inset 0 3px 0 ${c.doctor ? solid(c.doctor) : c.today ? "rgb(var(--brand-600))" : "transparent"}` }}
          >
            <span className="flex items-center justify-center gap-2">
              {c.doctor && <Avatar name={c.doctor.fullName} size="sm" color={solid(c.doctor)} />}
              <span className={clsx("truncate text-sm font-semibold", c.today ? "text-brand-700" : "text-ink")}>{c.title}</span>
            </span>
          </div>
        ))}

        <div className="sticky left-0 z-10 bg-surface" style={{ height }}>
          {slots.map((i) => (
            <div key={i} className={clsx("relative text-xs tabular-nums text-ink-faint", i % 2 === 0 && "border-t border-line")} style={{ height: SLOT_PX }}>
              {i % 2 === 0 && (
                <span className="absolute right-2 top-1.5 whitespace-nowrap">{fmtTime(`2000-01-01T${String(START_HOUR + i / 2).padStart(2, "0")}:00:00`)}</span>
              )}
            </div>
          ))}
        </div>

        {columns.map((c) => (
          <div
            key={c.key}
            className="relative border-l border-line"
            style={{ height }}
            onDragEnd={() => setPreview(null)}
            {...dropHandlers(c)}
          >
            {slots.map((i) => {
              const minutes = START_HOUR * 60 + i * 30;
              const time = hhmm(minutes);
              const opd = OPD_SESSIONS.some((s) => minutes >= s.start && minutes < s.end);
              const closed = !opd && minutes >= FIRST_OPD && minutes < LAST_OPD;
              return (
                <button
                  key={i}
                  type="button"
                  aria-label={`Book at ${time}${closed ? " (clinic closed)" : ""} ${c.slotSuffix}`}
                  onClick={() => onSlot({ ...c.slotContext, time })}
                  className={clsx(
                    "group/slot relative block w-full transition-colors hover:bg-brand-50",
                    i % 2 === 0 && "border-t border-line",
                    opd ? "bg-raise" : closed ? "off-hours" : "bg-surface",
                  )}
                  style={{ height: SLOT_PX }}
                >
                  <span className="absolute inset-1 hidden items-center justify-center rounded-lg border border-dashed border-brand-600 bg-surface/80 text-[11px] font-semibold text-brand-700 group-hover/slot:flex">
                    + {fmtTime(`2000-01-01T${time}:00`)}
                  </span>
                </button>
              );
            })}
            {day && OPD_SESSIONS.map((s) => (
              <span
                key={s.label}
                className="pointer-events-none absolute right-1 z-[5] rounded-md bg-brand-50 px-1.5 py-0.5 text-[11.5px] font-semibold text-brand-700"
                style={{ top: ((s.start - START_HOUR * 60) / 30) * SLOT_PX + 4 }}
              >
                {s.label}
              </span>
            ))}
            {day && BREAKS.map((start) => (
              <span
                key={start}
                className="pointer-events-none absolute left-1 z-[5] rounded-md bg-surface px-1.5 py-0.5 text-[11.5px] font-semibold text-ink-soft"
                style={{ top: ((start - START_HOUR * 60) / 30) * SLOT_PX + 4 }}
              >
                Closed
              </span>
            ))}
            {preview?.col === c.key && (
              <div
                className="pointer-events-none absolute inset-x-1 z-[8] rounded-[9px] border-2 border-dashed border-brand-600 bg-brand-50/90 px-2.5 py-1 text-[11px] font-bold text-brand-700"
                style={{ top: ((preview.minutes - START_HOUR * 60) / 30) * SLOT_PX + 1, height: (preview.length / 30) * SLOT_PX - 3 }}
              >
                {fmtTime(`2000-01-01T${hhmm(preview.minutes)}:00`)}
              </div>
            )}
            {layout(c.items, doctorOrder).map(({ a, lane, lanes }) => {
              const doctor = doctorOf(a);
              const shared = lanes > 1;
              const start = startMin(a);
              const time = clock(start);
              const reason = a.reason || "Appointment";
              const movable = !!onDrop && isActive(a.status);
              const pad = day ? 8 : shared ? 2 : 6;
              const textOverflow = shared ? "clip" : "ellipsis";
              return (
                <button
                  key={a.id}
                  type="button"
                  onClick={() => onSelect(a)}
                  {...(movable ? appointmentDragProps(a) : {})}
                  data-tip={`${a.patient.full_name}\n${time} · ${reason}\n${doctor.label} · ${STATUS[a.status].label}`}
                  aria-label={`${a.patient.full_name}, ${time}, ${reason}, ${doctor.label}, ${STATUS[a.status].label}`}
                  className={clsx(
                    "absolute z-[6] overflow-hidden rounded-[9px] py-[5px] text-left text-ink hover:z-10",
                    movable && "cursor-grab active:cursor-grabbing",
                    preview && "pointer-events-none",
                  )}
                  style={{
                    paddingLeft: pad,
                    paddingRight: pad,
                    top: Math.max(0, ((start - START_HOUR * 60) / 30) * SLOT_PX) + 1,
                    height: Math.max(22, (lengthMin(a) / 30) * SLOT_PX - 3),
                    left: `calc(${(lane / lanes) * 100}% + 2px)`,
                    width: `calc(${100 / lanes}% - 4px)`,
                    background: `linear-gradient(${tint(doctor)}, ${tint(doctor)}), rgb(var(--surface))`,
                    border: `1px solid ${tint(doctor, "--tint-line")}`,
                  }}
                >
                  <span className="flex items-center gap-1.5">
                    <span className="min-w-0 flex-1 truncate text-xs font-semibold leading-tight" style={{ textOverflow }}>
                      {shared ? a.patient.full_name.split(" ")[0] : a.patient.full_name}
                    </span>
                    {day && <StatusDot status={a.status} />}
                  </span>
                  <span className="mt-0.5 flex items-center justify-between gap-px text-ink-soft" style={{ fontSize: shared ? 11 : 11.5 }}>
                    <span className="min-w-0 truncate" style={{ textOverflow }}>
                      {!day && shared ? time.slice(0, -3) : `${time} · ${reason}`}
                    </span>
                    {!day && <StatusDot status={a.status} />}
                  </span>
                </button>
              );
            })}
          </div>
        ))}
      </div>
    </div>
  );
}
