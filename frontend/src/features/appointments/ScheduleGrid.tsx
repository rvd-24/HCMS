// Time-grid used for both views: Week (columns = days) and Day (columns = doctors).
// Appointments (and requests from the side panel) can be dragged onto it to set their time.
import clsx from "clsx";
import { parseISO } from "date-fns";
import { useState, type DragEvent, type ReactNode } from "react";
import { APPOINTMENT_STATUS, fmtTime, isActive, OPD_SESSIONS } from "@/lib/format";
import type { Appointment, AppointmentStatus } from "@/lib/types";

const START_HOUR = 8;
const END_HOUR = 19;
const SLOT_PX = 52; // per 30 minutes
const SNAP_MIN = 15;
const DRAG_TYPE = "application/x-prescript-appointment";

// The browser only reveals drag data on drop, so the item being dragged is kept here for the
// live drop preview (its length) while it is over the grid.
let dragging: Appointment | null = null;

const durationMin = (a: Appointment) => (parseISO(a.end_at).getTime() - parseISO(a.start_at).getTime()) / 60000;
const hhmm = (minutes: number) => `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;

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

// Event blocks: tinted by status, same tones as the status pills; text stays ink.
const BLOCK: Record<AppointmentStatus, string> = {
  requested: "bg-transparent border-[1.5px] border-dashed border-warn-line",
  scheduled: "bg-surface border border-dashed border-line-2",
  confirmed: "bg-info-bg border border-info-line",
  checked_in: "bg-warn-bg border border-warn-line",
  in_consultation: "bg-vio-bg border border-vio-line",
  completed: "bg-brand-50 border border-brand-200",
  cancelled: "bg-surface border border-danger-line line-through",
  no_show: "bg-danger-bg border border-danger-line",
};

const FIRST_OPD = Math.min(...OPD_SESSIONS.map((s) => s.start));
const LAST_OPD = Math.max(...OPD_SESSIONS.map((s) => s.end));
/** Start of each break between OPD sessions (where the "Closed" label goes). */
const BREAKS = OPD_SESSIONS.map((s) => s.end).filter((end) => end < LAST_OPD && !OPD_SESSIONS.some((s) => s.start <= end && end < s.end));

export interface GridColumn {
  key: string;
  header: ReactNode;
  highlight?: boolean;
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

/** Side-by-side lanes for overlapping appointments within one column. */
function layout(items: Appointment[]) {
  const sorted = [...items].sort((a, b) => a.start_at.localeCompare(b.start_at));
  const placed: { a: Appointment; lane: number; lanes: number }[] = [];
  let cluster: typeof placed = [];
  let clusterEnd = 0;
  let laneEnds: number[] = [];
  const flush = () => {
    const lanes = Math.max(1, laneEnds.length);
    cluster.forEach((c) => (c.lanes = lanes));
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

function minutesFromStart(iso: string) {
  const d = parseISO(iso);
  return (d.getHours() - START_HOUR) * 60 + d.getMinutes();
}

export function ScheduleGrid({
  columns,
  onSelect,
  onSlot,
  onDrop,
  showDoctor,
}: {
  columns: GridColumn[];
  onSelect: (a: Appointment) => void;
  onSlot: (ctx: { date: string; time: string; doctorId?: string }) => void;
  /** An appointment or request was dropped on a slot. */
  onDrop?: (target: DropTarget) => void;
  showDoctor?: boolean;
}) {
  const slots = Array.from({ length: (END_HOUR - START_HOUR) * 2 }, (_, i) => i);
  const height = slots.length * SLOT_PX;
  const now = new Date();
  const nowOffset = (((now.getHours() - START_HOUR) * 60 + now.getMinutes()) / 30) * SLOT_PX;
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
        const length = durationMin(dragging);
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
        onDrop({ appointment: a, date: c.slotContext.date, time: hhmm(minutesAt(e, durationMin(a))), doctorId: c.slotContext.doctorId });
      },
    };

  return (
    <div className="overflow-x-auto rounded-[18px] ring-1 ring-inset ring-line">
      {/* Fills the card; only scrolls sideways when the columns (124px each) genuinely don't fit, e.g. a week on a narrow screen. */}
      <div style={{ display: "grid", gridTemplateColumns: `64px repeat(${columns.length}, minmax(124px, 1fr))` }}>
        <div className="sticky left-0 z-10 border-b border-line bg-surface" />
        {columns.map((c) => (
          <div key={c.key} className="border-b border-l border-line bg-surface px-2 py-2.5 text-center text-[13px] font-semibold text-ink-faint">
            {c.header}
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
                  aria-label={`Book at ${time}${closed ? " (clinic closed)" : ""}`}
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
            {OPD_SESSIONS.map((s) => (
              <span
                key={s.label}
                className="pointer-events-none absolute right-1 z-[5] rounded-md bg-brand-50 px-1.5 py-0.5 text-[11.5px] font-semibold text-brand-700"
                style={{ top: ((s.start - START_HOUR * 60) / 30) * SLOT_PX + 4 }}
              >
                {s.label}
              </span>
            ))}
            {BREAKS.map((start) => (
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
            {c.highlight && nowOffset > 0 && nowOffset < height && (
              <div className="pointer-events-none absolute inset-x-0 z-[7] border-t-2 border-danger" style={{ top: nowOffset }} aria-hidden>
                <span className="absolute -left-1 -top-[5px] h-2 w-2 rounded-full bg-danger" />
              </div>
            )}
            {layout(c.items).map(({ a, lane, lanes }) => {
              const top = Math.max(0, (minutesFromStart(a.start_at) / 30) * SLOT_PX);
              const h = Math.max(22, (durationMin(a) / 30) * SLOT_PX - 3);
              const movable = !!onDrop && isActive(a.status);
              return (
                <button
                  key={a.id}
                  type="button"
                  onClick={() => onSelect(a)}
                  {...(movable ? appointmentDragProps(a) : {})}
                  title={`${a.patient.full_name} · ${a.reason ?? ""}`}
                  aria-label={`${a.patient.full_name}, ${fmtTime(a.start_at)}, ${APPOINTMENT_STATUS[a.status].label}`}
                  className={clsx(
                    "absolute z-[6] overflow-hidden rounded-[9px] px-2 py-[5px] text-left text-ink transition-colors hover:z-10 hover:border-brand-600",
                    movable && "cursor-grab active:cursor-grabbing",
                    preview && "pointer-events-none",
                    BLOCK[a.status],
                  )}
                  style={{ top: top + 1, height: h, left: `calc(${(lane / lanes) * 100}% + 3px)`, width: `calc(${100 / lanes}% - 6px)` }}
                >
                  <p className="truncate text-xs font-semibold leading-tight">{a.patient.full_name}</p>
                  {h > 34 && (
                    <p className="mt-0.5 truncate text-[11.5px] text-ink-soft">
                      {fmtTime(a.start_at)}
                      {showDoctor && a.doctor ? ` · Dr. ${a.doctor.full_name.split(" ")[0]}` : a.reason ? ` · ${a.reason}` : ""}
                    </p>
                  )}
                </button>
              );
            })}
          </div>
        ))}
      </div>
    </div>
  );
}
