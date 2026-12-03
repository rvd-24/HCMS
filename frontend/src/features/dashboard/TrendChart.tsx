import { format, parseISO } from "date-fns";
import { useMemo } from "react";
import { Bar, BarChart, CartesianGrid, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis, type TooltipProps } from "recharts";
import type { TrendPoint } from "@/lib/types";

// Stacked per-day composition. Lines overlapped here (past bookings ≈ completions),
// so each day is one bar split into what happened to its appointments.
// Colours come from the theme tokens (green / info / warn), the same as the queue gauge.
const SERIES = [
  { key: "completed", label: "Completed", color: "rgb(var(--brand-600))" },
  { key: "open", label: "Booked, not yet seen", color: "rgb(var(--info))" },
  { key: "missed", label: "Cancelled or no-show", color: "rgb(var(--warn))" },
] as const;
const TICK = { fontSize: 11, fill: "rgb(var(--ink-3))" };

type Row = TrendPoint & { open: number };

function TrendTooltip({ active, payload, label }: TooltipProps<number, string>) {
  if (!active || !payload?.length) return null;
  const point = payload[0].payload as Row;
  return (
    <div className="min-w-[190px] rounded-xl border border-line bg-surface px-3 py-2.5 text-xs shadow-pop">
      <p className="mb-1.5 border-b border-line pb-1.5 font-semibold text-ink">{format(parseISO(label as string), "EEE, d MMM yyyy")}</p>
      {SERIES.map((s) => (
        <p key={s.key} className="flex items-center justify-between gap-4 py-0.5 text-ink-soft">
          <span className="flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-sm" style={{ background: s.color }} />
            {s.label}
          </span>
          <span className="font-semibold text-ink">{point[s.key]}</span>
        </p>
      ))}
    </div>
  );
}

export function TrendChart({ data, height = 260 }: { data: TrendPoint[]; height?: number }) {
  const today = format(new Date(), "yyyy-MM-dd");
  const rows: Row[] = useMemo(() => data.map((d) => ({ ...d, open: Math.max(0, d.booked - d.completed) })), [data]);
  return (
    <div>
      <div style={{ height }}>
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={rows} margin={{ top: 14, right: 8, bottom: 0, left: -18 }} barCategoryGap="22%">
            <CartesianGrid vertical={false} stroke="rgb(var(--line))" />
            <XAxis
              dataKey="date"
              tickFormatter={(d) => format(parseISO(d), "d MMM")}
              tick={TICK}
              axisLine={false}
              tickLine={false}
              minTickGap={28}
            />
            <YAxis allowDecimals={false} tick={TICK} axisLine={false} tickLine={false} />
            <ReferenceLine x={today} stroke="rgb(var(--ink))" strokeWidth={1.5} strokeDasharray="3 3" label={{ value: "Today", position: "top", fontSize: 11, fontWeight: 600, fill: "rgb(var(--ink))" }} />
            <Tooltip content={<TrendTooltip />} cursor={{ fill: "rgb(var(--ink) / 0.05)" }} />
            {SERIES.map((s, i) => (
              <Bar
                key={s.key}
                dataKey={s.key}
                stackId="day"
                fill={s.color}
                stroke="rgb(var(--surface))"
                strokeWidth={1}
                radius={i === SERIES.length - 1 ? [3, 3, 0, 0] : 0}
                maxBarSize={18}
              />
            ))}
          </BarChart>
        </ResponsiveContainer>
      </div>
      <div className="mt-2.5 flex flex-wrap items-center gap-x-[18px] gap-y-2 text-[13px] text-ink-soft">
        {SERIES.map((s) => (
          <span key={s.key} className="flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-[3px]" style={{ background: s.color }} />
            {s.label}
          </span>
        ))}
      </div>
    </div>
  );
}
