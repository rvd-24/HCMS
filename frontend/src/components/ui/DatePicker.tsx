// Date field in the app's own style: type a date (15/12/2026, 15 Dec 2026) or pick one.
// Clicking the calendar's title jumps by year, then month. Values are yyyy-mm-dd strings.
import clsx from "clsx";
import { addDays, addMonths, format, getDaysInMonth, parseISO, startOfMonth, startOfWeek } from "date-fns";
import { Calendar, ChevronDown, ChevronLeft, ChevronRight } from "lucide-react";
import { useRef, useState, type CSSProperties, type MouseEvent } from "react";
import { createPortal } from "react-dom";
import { inputBase } from "./primitives";
import { usePopover } from "./usePopover";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const ymd = (d: Date) => format(d, "yyyy-MM-dd");
const show = (iso: string) => (iso ? format(parseISO(iso), "d MMM yyyy") : "");

function parseTyped(text: string): string {
  const m = text.trim().match(/^(\d{1,2})[/\-. ]+(\d{1,2}|[a-z]{3,})[/\-., ]+(\d{4})$/i);
  if (!m) return "";
  const month = /^\d/.test(m[2]) ? Number(m[2]) - 1 : MONTHS.findIndex((x) => x.toLowerCase() === m[2].slice(0, 3).toLowerCase());
  const day = Number(m[1]);
  const year = Number(m[3]);
  if (month < 0 || month > 11 || year < 1900) return "";
  const d = new Date(year, month, day);
  return d.getDate() === day && d.getMonth() === month ? ymd(d) : "";
}

type Mode = "days" | "months" | "years";
interface Cell {
  label: string | number;
  aria: string;
  on: boolean;
  off: boolean;
  pick: () => void;
  style?: CSSProperties;
}

export function DatePicker({
  value,
  onChange,
  min,
  max,
  from,
  to,
  today = false,
  clearable = false,
  required,
  disabled,
  className,
  "aria-label": ariaLabel,
}: {
  value: string;
  onChange: (iso: string) => void;
  min?: string;
  max?: string;
  /** Shades a range of days. */
  from?: string;
  to?: string;
  /** Adds a Today button. */
  today?: boolean;
  /** Emptying the field sets "". Otherwise the last date comes back on blur. */
  clearable?: boolean;
  required?: boolean;
  disabled?: boolean;
  /** Replaces the standard form-field look. */
  className?: string;
  "aria-label"?: string;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<string | null>(null);
  const [at, setAt] = useState(ymd(new Date())); // day under the keyboard cursor
  const [mode, setMode] = useState<Mode>("days");
  const [page, setPage] = useState(1985); // first year on the years page
  const spot = usePopover(open, input, { width: 288, height: 340 });

  const now = ymd(new Date());
  const allowed = (iso: string) => (!min || iso >= min) && (!max || iso <= max);
  const openCalendar = () => {
    if (open || disabled) return;
    setAt(value || now);
    setMode(value ? "days" : "years");
    setPage((value ? Number(value.slice(0, 4)) : 1990) - 5);
    setOpen(true);
  };
  const shut = () => {
    setOpen(false);
    setDraft(null);
  };
  const pick = (iso: string) => {
    if (!allowed(iso)) return;
    onChange(iso);
    shut();
  };

  const onType = (text: string) => {
    setDraft(text);
    const iso = parseTyped(text);
    if (iso && allowed(iso)) {
      setAt(iso);
      setMode("days");
      onChange(iso);
    } else if (!text.trim() && clearable) onChange("");
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (!open) {
      if (e.key === "ArrowDown") {
        e.preventDefault();
        openCalendar();
      }
      return;
    }
    const typing = draft !== null;
    const step = { ArrowDown: 7, ArrowUp: -7, ArrowLeft: typing ? 0 : -1, ArrowRight: typing ? 0 : 1 }[e.key];
    if (step) {
      e.preventDefault();
      setAt(ymd(addDays(parseISO(at), step)));
      setMode("days");
    } else if (e.key === "PageDown" || e.key === "PageUp") {
      e.preventDefault();
      setAt(ymd(addMonths(parseISO(at), e.key === "PageDown" ? 1 : -1)));
      setMode("days");
    } else if (e.key === "Enter") {
      e.preventDefault();
      if (mode === "days" && !typing) pick(at);
      else shut();
    } else if (e.key === "Escape") {
      // Closes the calendar only, not the modal around it.
      e.preventDefault();
      e.stopPropagation();
      shut();
    }
  };

  const cursor = parseISO(at);
  const year = cursor.getFullYear();
  const month = cursor.getMonth();
  let cells: Cell[];
  let title: string;
  if (mode === "days") {
    const first = startOfMonth(cursor);
    const start = startOfWeek(first, { weekStartsOn: 1 });
    const lead = (first.getDay() + 6) % 7;
    title = format(cursor, "MMMM yyyy");
    cells = Array.from({ length: Math.ceil((lead + getDaysInMonth(cursor)) / 7) * 7 }, (_, i) => {
      const day = addDays(start, i);
      const iso = ymd(day);
      const on = iso === value;
      const within = !!from && !!to && iso >= from && iso <= to;
      return {
        label: day.getDate(),
        aria: show(iso),
        on,
        off: !allowed(iso),
        pick: () => pick(iso),
        style: on
          ? undefined
          : {
              background: within ? "rgb(var(--brand-50))" : "transparent",
              color: day.getMonth() !== month ? "rgb(var(--ink-3))" : iso === now ? "rgb(var(--brand-700))" : "rgb(var(--ink))",
              boxShadow: iso === at ? "inset 0 0 0 1.5px rgb(var(--brand-600))" : iso === now ? "inset 0 0 0 1px rgb(var(--brand-300))" : "none",
            },
      };
    });
  } else if (mode === "months") {
    title = String(year);
    cells = MONTHS.map((label, i) => ({
      label,
      aria: `${label} ${year}`,
      on: value.slice(0, 7) === ymd(new Date(year, i, 1)).slice(0, 7),
      off: (!!max && ymd(new Date(year, i, 1)) > max) || (!!min && ymd(new Date(year, i + 1, 0)) < min),
      pick: () => (setAt(ymd(new Date(year, i, 1))), setMode("days")),
    }));
  } else {
    title = `${page} – ${page + 11}`;
    cells = Array.from({ length: 12 }, (_, i) => {
      const y = page + i;
      return {
        label: y,
        aria: String(y),
        on: value.slice(0, 4) === String(y),
        off: (!!max && y > Number(max.slice(0, 4))) || (!!min && y < Number(min.slice(0, 4))),
        pick: () => (setAt(ymd(new Date(y, month, 1))), setMode("months")),
      };
    });
  }
  const turn = (n: number) => (mode === "years" ? setPage(page + 12 * n) : setAt(ymd(addMonths(cursor, mode === "days" ? n : 12 * n))));
  const up = () => {
    if (mode !== "days") return setMode("days");
    setPage(year - 5);
    setMode("years");
  };
  const keepFocus = (e: MouseEvent) => e.preventDefault();
  const days = mode === "days";

  return (
    <span className="ps-datebox">
      <input
        ref={input}
        type="text"
        data-date
        role="combobox"
        aria-label={ariaLabel}
        aria-haspopup="dialog"
        aria-expanded={open}
        autoComplete="off"
        placeholder="DD/MM/YYYY"
        required={required}
        disabled={disabled}
        value={draft ?? show(value)}
        onChange={(e) => onType(e.target.value)}
        onFocus={(e) => (e.currentTarget.select(), openCalendar())}
        onClick={(e) => {
          if (!open) e.currentTarget.select();
          openCalendar();
        }}
        onBlur={shut}
        onKeyDown={onKeyDown}
        className={className ?? clsx(inputBase, "h-11")}
      />
      <span className="ps-dateicon">
        <Calendar className="h-4 w-4" strokeWidth={1.9} aria-hidden />
      </span>
      {open &&
        spot &&
        createPortal(
          // Pressing the calendar must not take focus from the field: losing focus closes it.
          <div role="dialog" aria-label="Choose a date" className="ps-cal" style={{ left: spot.left, top: spot.top }} onMouseDown={keepFocus} onClick={(e) => e.stopPropagation()}>
            <div className="ps-calhead">
              <button type="button" tabIndex={-1} aria-label="Earlier" onClick={() => turn(-1)} className="ps-calnav">
                <ChevronLeft className="h-4 w-4" strokeWidth={1.9} aria-hidden />
              </button>
              <button type="button" tabIndex={-1} aria-label={days ? "Choose a year" : "Back to days"} onClick={up} className="ps-caltitle">
                <span aria-live="polite">{title}</span>
                <ChevronDown className="h-3.5 w-3.5" strokeWidth={1.9} aria-hidden />
              </button>
              <button type="button" tabIndex={-1} aria-label="Later" onClick={() => turn(1)} className="ps-calnav">
                <ChevronRight className="h-4 w-4" strokeWidth={1.9} aria-hidden />
              </button>
            </div>
            <div style={{ display: "grid", gap: 2, gridTemplateColumns: `repeat(${days ? 7 : 3}, minmax(0, 1fr))` }}>
              {days &&
                ["Mo", "Tu", "We", "Th", "Fr", "Sa", "Su"].map((n) => (
                  <span key={n} className="ps-calname">
                    {n}
                  </span>
                ))}
              {cells.map((c) => (
                <button
                  key={c.aria}
                  type="button"
                  tabIndex={-1}
                  aria-label={c.aria}
                  aria-pressed={c.on}
                  aria-disabled={c.off}
                  onClick={() => !c.off && c.pick()}
                  className="ps-calcell"
                  style={{
                    height: days ? 34 : 46,
                    opacity: c.off ? 0.35 : 1,
                    background: c.on ? "rgb(var(--brand-600))" : "transparent",
                    color: c.on ? "rgb(var(--on-brand))" : "rgb(var(--ink))",
                    ...c.style,
                  }}
                >
                  {c.label}
                </button>
              ))}
            </div>
            {today && allowed(now) && (
              <button type="button" tabIndex={-1} onClick={() => pick(now)} className="ps-caltoday">
                Today
              </button>
            )}
          </div>,
          document.body,
        )}
    </span>
  );
}
