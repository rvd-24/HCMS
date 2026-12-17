// The schedule as a table: pick the dates, sort by any column, and narrow it down by
// patient, reason or type of visit.
import clsx from "clsx";
import { ArrowUp, ChevronDown, X } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router-dom";
import { DatePicker } from "@/components/ui/DatePicker";
import { PageLoader } from "@/components/ui/primitives";
import type { Appointment } from "@/lib/types";
import { CALENDAR_STATUSES, clock, count, dayOf, fmtDay, plusDays, solid, startMin, STATUS, visitType, type ScheduleDoctor } from "./schedule";

export type View = "day" | "week" | "month";
/** Longest stretch of days the list shows in each view. */
export const LIMIT: Record<View, number> = { day: 1, week: 7, month: 31 };
const LIMIT_NOTE: Record<View, string> = { day: "One day", week: "Up to 7 days", month: "Up to 31 days" };

/* ---------- Column filters ---------- */
export type FilterKey = "patient" | "reason" | "type";
interface ColumnFilterValue {
  q: string;
  /** Picked from the menu rather than typed. */
  exact: boolean;
}
export type Filters = Partial<Record<FilterKey, ColumnFilterValue>>;
const FILTER_KEYS: FilterKey[] = ["patient", "reason", "type"];

type SortKey = FilterKey | "time" | "status";
const VALUE: Record<SortKey, (a: Appointment) => string> = {
  time: (a) => a.start_at,
  patient: (a) => a.patient.full_name,
  reason: (a) => a.reason ?? "",
  type: visitType,
  status: (a) => String(CALENDAR_STATUSES.indexOf(a.status)),
};
const COLUMNS: [SortKey, string][] = [
  ["time", "Time"],
  ["patient", "Patient"],
  ["reason", "Reason"],
  ["type", "Type of visit"],
  ["status", "Status"],
];

export const hasFilters = (f: Filters) => FILTER_KEYS.some((k) => !!f[k]?.q.trim());
export const passesFilters = (a: Appointment, filters: Filters, skip?: FilterKey) =>
  FILTER_KEYS.every((k) => {
    const f = filters[k];
    if (k === skip || !f?.q.trim()) return true;
    const value = VALUE[k](a);
    return f.exact ? value === f.q : value.toLowerCase().includes(f.q.trim().toLowerCase());
  });

function ColumnFilter({
  name,
  value,
  onChange,
  tally,
}: {
  name: FilterKey;
  value?: ColumnFilterValue;
  onChange: (v?: ColumnFilterValue) => void;
  /** Each option with the number of rows it would leave. */
  tally: Map<string, number>;
}) {
  const [open, setOpen] = useState(false);
  const [at, setAt] = useState(-1);
  const q = value?.q ?? "";
  const exact = value?.exact ?? false;
  const options = [...tally.keys()].sort().filter((v) => v && (exact || v.toLowerCase().includes(q.trim().toLowerCase())));
  const show = () => {
    setOpen(true);
    setAt(-1);
  };
  const hide = () => {
    setOpen(false);
    setAt(-1);
  };
  const choose = (v: string) => {
    onChange({ q: v, exact: true });
    hide();
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      setOpen(true);
      const n = options.length;
      const down = e.key === "ArrowDown";
      if (n) setAt(at < 0 ? (down ? 0 : n - 1) : (at + (down ? 1 : n - 1)) % n);
    } else if (e.key === "Enter") {
      if (open && options[at]) choose(options[at]);
      else hide();
    } else if (e.key === "Escape") hide();
  };

  return (
    <span role="cell" className="ps-filter">
      <input
        type="text"
        role="combobox"
        autoComplete="off"
        aria-autocomplete="list"
        aria-expanded={open}
        aria-controls={`find-${name}`}
        aria-activedescendant={open && at >= 0 ? `find-${name}-${at}` : undefined}
        aria-label={`Search ${name}`}
        placeholder="Search"
        value={q}
        onChange={(e) => {
          onChange({ q: e.target.value, exact: false });
          show();
        }}
        onFocus={show}
        onClick={() => !open && show()}
        onBlur={hide}
        onKeyDown={onKeyDown}
      />
      {q ? (
        <button
          type="button"
          className="ps-x"
          aria-label={`Clear ${name} filter`}
          onClick={() => {
            onChange(undefined);
            hide();
          }}
        >
          <X className="h-3.5 w-3.5" strokeWidth={1.9} aria-hidden />
        </button>
      ) : (
        <span className="ps-caret">
          <ChevronDown className="h-3.5 w-3.5" strokeWidth={1.9} aria-hidden />
        </span>
      )}
      {open && (
        // Pressing the menu must not take focus from the field: losing focus closes it.
        <div role="listbox" id={`find-${name}`} aria-label={`Search ${name}`} className="ps-menu" onMouseDown={(e) => e.preventDefault()}>
          {options.map((v, i) => {
            const on = exact && q === v;
            return (
              <button
                key={v}
                id={`find-${name}-${i}`}
                type="button"
                role="option"
                tabIndex={-1}
                aria-selected={on}
                className="ps-opt"
                style={{ background: i === at || on ? "rgb(var(--brand-50))" : "transparent" }}
                onClick={() => choose(v)}
              >
                <span className="min-w-0 truncate">{v}</span>
                <span className="tabular-nums text-ink-faint">{tally.get(v)}</span>
              </button>
            );
          })}
          {!options.length && <span className="block px-2.5 py-2 text-ink-soft">No matches</span>}
        </div>
      )}
    </span>
  );
}

/* ---------- Table ---------- */
function Row({ a, doctor, showDate, onOpen }: { a: Appointment; doctor: ScheduleDoctor; showDate: boolean; onOpen: (a: Appointment) => void }) {
  const status = STATUS[a.status];
  const type = visitType(a);
  const time = clock(startMin(a));
  return (
    <div role="row" className="ps-row cursor-pointer" onClick={() => onOpen(a)}>
      <span role="cell" data-tip={doctor.label}>
        <span className="sr-only">{doctor.label}</span>
        <span className="block h-2.5 w-2.5 rounded-full" style={{ background: solid(doctor) }} />
      </span>
      <span role="cell" className="font-semibold tabular-nums">
        {showDate ? `${fmtDay(dayOf(a), "d MMM")}, ${time}` : time}
      </span>
      <span role="cell" className="truncate" data-tip={a.patient.full_name} data-tip-cut>
        <Link to={`/patients/${a.patient.id}`} onClick={(e) => e.stopPropagation()} className="ps-link font-semibold text-ink">
          {a.patient.full_name}
        </Link>
      </span>
      <span role="cell" className="truncate text-ink-soft" data-tip={a.reason ?? ""} data-tip-cut>
        {a.reason || "—"}
      </span>
      <span role="cell" className="truncate" data-tip={type} data-tip-cut>
        {type}
      </span>
      <span role="cell">
        <span className={clsx("inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2 py-1 text-xs font-semibold leading-none", status.pill)}>
          <span className={clsx("h-[7px] w-[7px] shrink-0 rounded-full", status.dot)} />
          {status.label}
        </span>
      </span>
    </div>
  );
}

interface Props {
  view: View;
  from: string;
  to: string;
  onRange: (which: "from" | "to", day: string) => void;
  /** Already narrowed by doctor and status; the column filters apply on top. */
  appointments: Appointment[];
  filters: Filters;
  onFilters: (f: Filters) => void;
  /** A status pill is on. */
  statusFiltered: boolean;
  onClear: () => void;
  loading: boolean;
  doctorOf: (a: Appointment) => ScheduleDoctor;
  onOpen: (a: Appointment) => void;
}

const dateLabel = "inline-flex items-center gap-2 text-[13px] font-semibold text-ink-soft";

export function ListView({ view, from, to, onRange, appointments, filters, onFilters, statusFiltered, onClear, loading, doctorOf, onOpen }: Props) {
  const [sort, setSort] = useState<{ key: SortKey; desc: boolean }>({ key: "time", desc: false });
  const byTime = sort.key === "time";
  const value = VALUE[sort.key];
  const rows = appointments
    .filter((a) => passesFilters(a, filters))
    .sort((a, b) => value(a).localeCompare(value(b)) * (sort.desc ? -1 : 1) || a.start_at.localeCompare(b.start_at));
  // By time the list is split into days; in any other order each row shows its date.
  const groups = byTime
    ? [...new Set(rows.map(dayOf))].map((day) => ({ title: fmtDay(day, "EEEE d MMMM"), rows: rows.filter((a) => dayOf(a) === day) }))
    : [{ title: "", rows }];
  const filtered = statusFiltered || hasFilters(filters);

  const tallyOf = (k: FilterKey) => {
    const tally = new Map<string, number>();
    for (const a of appointments) if (passesFilters(a, filters, k)) tally.set(VALUE[k](a), (tally.get(VALUE[k](a)) ?? 0) + 1);
    return tally;
  };

  return (
    <>
      <div className="mb-3 flex flex-wrap items-center gap-3">
        {view === "day" ? (
          <label className={dateLabel}>
            Date
            <DatePicker className="ps-date" today value={from} onChange={(d) => onRange("from", d)} />
          </label>
        ) : (
          <>
            <label className={dateLabel}>
              From
              <DatePicker className="ps-date" today from={from} to={to} value={from} onChange={(d) => onRange("from", d)} />
            </label>
            <label className={dateLabel}>
              To
              <DatePicker className="ps-date" today from={from} to={to} min={from} max={plusDays(from, LIMIT[view] - 1)} value={to} onChange={(d) => onRange("to", d)} />
            </label>
          </>
        )}
        <span className="text-[13px] text-ink-soft">{LIMIT_NOTE[view]}</span>
        <span className="ml-auto inline-flex min-h-9 items-center gap-2 text-[13px] text-ink-soft">
          {filtered && (
            <button type="button" onClick={onClear} className="ps-clear">
              Clear filters
            </button>
          )}
          <span aria-live="polite">{count(rows.length, "appointment")}</span>
        </span>
      </div>

      <div className="ps-scroll">
        <div role="table" aria-label="Appointments" className="ps-table text-ink" style={{ "--ps-time": byTime ? "66px" : "112px" } as React.CSSProperties}>
          <div role="row" className="ps-row ps-head">
            <span role="columnheader">
              <span className="sr-only">Doctor</span>
            </span>
            {COLUMNS.map(([key, label]) => {
              const on = sort.key === key;
              return (
                <span key={key} role="columnheader" aria-sort={!on ? "none" : sort.desc ? "descending" : "ascending"}>
                  <button type="button" onClick={() => setSort({ key, desc: on && !sort.desc })} className="ps-sort">
                    {label}
                    <ArrowUp className={clsx("h-3.5 w-3.5 shrink-0", !on ? "opacity-30" : sort.desc && "rotate-180")} strokeWidth={1.9} aria-hidden />
                  </button>
                </span>
              );
            })}
          </div>
          <div role="row" className="ps-row ps-filters">
            <span role="cell" />
            <span role="cell" />
            {FILTER_KEYS.map((k) => (
              <ColumnFilter key={k} name={k} value={filters[k]} onChange={(v) => onFilters({ ...filters, [k]: v })} tally={tallyOf(k)} />
            ))}
            <span role="cell" />
          </div>
          {groups.map((g) => (
            <div key={g.title} role="rowgroup">
              {g.title && (
                <div role="row" className="ps-group">
                  <span role="cell">
                    {g.title} <span className="font-medium text-ink-soft">· {g.rows.length}</span>
                  </span>
                </div>
              )}
              {g.rows.map((a) => (
                <Row key={a.id} a={a} doctor={doctorOf(a)} showDate={!byTime} onOpen={onOpen} />
              ))}
            </div>
          ))}
        </div>
      </div>
      {loading && <PageLoader />}
      {!loading && !rows.length && <p className="py-4 text-sm text-ink-soft">{filtered ? "No appointments match these filters." : "No appointments in these dates."}</p>}
    </>
  );
}
