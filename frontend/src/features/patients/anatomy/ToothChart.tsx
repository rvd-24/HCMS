// Shared tooth-chart pieces for the patient profile: status colours, the flat 2D odontogram
// (second tab beside the 3D model), the "In the notes" chips, the legend and the selected-tooth panel.
import clsx from "clsx";
import { useMemo } from "react";
import { Card } from "@/components/ui/primitives";
import { doctorName, fmtDate } from "@/lib/format";
import { TOOTH_STATUS, toothChart, toothName, toothRecords, type ToothChartEntry, type ToothRecord, type ToothStatus } from "@/lib/teeth";
import type { Visit } from "@/lib/types";

/** Letter, 2D tooth and chip styling per charting status (tokens, so dark mode follows). */
export const STATUS_UI: Record<ToothStatus, { letter: string; tooth: string; chip: string }> = {
  caries: { letter: "D", tooth: "border-st-decay bg-st-decay/[0.12] text-st-decay", chip: "border-st-decay text-st-decay" },
  filled: { letter: "F", tooth: "border-st-fill bg-st-fill/[0.12] text-st-fill", chip: "border-st-fill text-st-fill" },
  rct: { letter: "R", tooth: "border-st-rct bg-st-rct/[0.14] text-st-rct", chip: "border-st-rct text-st-rct" },
  crown: { letter: "C", tooth: "border-st-crown bg-st-crown/[0.14] text-st-crown", chip: "border-st-crown text-st-crown" },
  implant: { letter: "I", tooth: "border-ink-soft bg-ink-soft/[0.12] text-ink-soft", chip: "border-ink-soft text-ink-soft" },
  missing: { letter: "M", tooth: "border-dashed border-st-missing bg-transparent text-st-missing", chip: "border-dashed border-st-missing text-st-missing" },
  noted: { letter: "N", tooth: "border-brand-600 bg-brand-50 text-brand-700", chip: "border-brand-600 text-brand-700" },
};
const LEGEND: ToothStatus[] = ["caries", "filled", "rct", "crown", "implant", "missing", "noted"];

/** Everything the chart, chips and panel need, derived once from the visits. */
export function useToothData(visits: Visit[]) {
  return useMemo(() => {
    const records = toothRecords(visits);
    const chart = toothChart(visits);
    const marked = [...records.keys()]; // newest visit first
    const statuses = [...chart].map(([pos, e]) => [records.get(pos)?.fdi ?? pos, e.status] as [number, ToothStatus]);
    const present = LEGEND.filter((st) => [...chart.values()].some((e) => e.status === st));
    const anyPlanned = [...chart.values()].some((e) => e.planned);
    return { records, chart, marked, statuses, present, anyPlanned, latest: marked[0] ?? null };
  }, [visits]);
}
export type ToothData = ReturnType<typeof useToothData>;

const plannedText = (e: ToothChartEntry) =>
  e.planned ? (e.planned === "noted" ? "Further care advised" : `${TOOTH_STATUS[e.planned].label} planned`) : null;

/** Chips for every tooth named in the notes; pick one to select it on the chart. */
export function TeethInNotes({ data, selected, onSelect }: { data: ToothData; selected: number | null; onSelect: (fdi: number) => void }) {
  return (
    <div className="mt-4 flex flex-wrap items-center gap-2 text-sm text-ink-soft">
      <span>{data.marked.length ? "In the notes:" : "No teeth named in the notes yet."}</span>
      {data.marked.map((pos) => {
        const e = data.chart.get(pos);
        const st = e?.status ?? "noted";
        const on = selected === pos;
        const planned = e ? plannedText(e) : null;
        return (
          <button
            key={pos}
            type="button"
            aria-pressed={on}
            onClick={() => onSelect(pos)}
            data-tip={[toothName(data.records.get(pos)!.fdi), TOOTH_STATUS[st].done, planned].filter(Boolean).join("\n")}
            className={clsx(
              "relative inline-flex min-h-8 items-center gap-1.5 rounded-full border-[1.5px] px-2.5 text-[13px] font-semibold",
              on ? "border-ink bg-ink text-surface" : clsx("bg-surface", st === "noted" ? "border-line-2 text-ink" : STATUS_UI[st].chip),
            )}
          >
            {data.records.get(pos)!.fdi}
            {e?.planned && <span className="h-1.5 w-1.5 rounded-full bg-brand-600" aria-label="work planned" />}
          </button>
        );
      })}
      {data.present.length > 0 && <ToothLegend data={data} className="ml-2" />}
    </div>
  );
}

export function ToothLegend({ data, className }: { data: ToothData; className?: string }) {
  return (
    <span className={clsx("flex flex-wrap items-center gap-x-4 gap-y-2 text-[13px] text-ink-soft", className)}>
      {data.present.map((st) => (
        <span key={st} className="inline-flex items-center gap-1.5">
          <b className={clsx("inline-grid h-5 min-w-6 place-items-center rounded-md border-[1.5px] text-[11px] font-bold leading-none", STATUS_UI[st].chip)}>
            {STATUS_UI[st].letter}
          </b>
          {TOOTH_STATUS[st].label}
        </span>
      ))}
      {data.anyPlanned && (
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2 w-2 rounded-full bg-brand-600" />
          Work planned
        </span>
      )}
    </span>
  );
}

// FDI order as seen facing the patient: their right on the left of the screen.
const UPPER = [18, 17, 16, 15, 14, 13, 12, 11, 21, 22, 23, 24, 25, 26, 27, 28];
const LOWER = [48, 47, 46, 45, 44, 43, 42, 41, 31, 32, 33, 34, 35, 36, 37, 38];
// Vertical offset per position from the midline, so each row curves like an arch.
const CURVE = [0, 1, 2, 4, 6, 10, 14, 18];
const curve = (fdi: number) => CURVE[(fdi % 10) - 1];

/** Flat odontogram: two arches of 16 teeth, marked teeth show their status letter. */
export function ToothChart2D({ data, selected, onSelect }: { data: ToothData; selected: number | null; onSelect: (fdi: number) => void }) {
  const tooth = (fdi: number, lower: boolean) => {
    const e = data.chart.get(fdi);
    const rec = data.records.get(fdi);
    const st = e?.status ?? (rec ? "noted" : null);
    const label = `Tooth ${rec?.fdi ?? fdi}, ${toothName(rec?.fdi ?? fdi)}${st ? `, ${TOOTH_STATUS[st].done}` : ""}`;
    return (
      <button
        key={fdi}
        type="button"
        aria-label={label}
        data-tip={[toothName(rec?.fdi ?? fdi), st && TOOTH_STATUS[st].done].filter(Boolean).join("\n")}
        aria-pressed={selected === fdi}
        onClick={() => onSelect(fdi)}
        style={lower ? { marginTop: "auto", marginBottom: curve(fdi) } : { marginTop: curve(fdi) }}
        className={clsx(
          "grid h-[42px] w-7 shrink-0 place-items-center rounded-[10px] border-[1.5px] p-0 text-[11px] font-bold leading-none",
          st ? STATUS_UI[st].tooth : "border-field bg-surface text-ink-soft",
          selected === fdi && "outline outline-[2.5px] outline-offset-2 outline-ink",
        )}
      >
        {st ? STATUS_UI[st].letter : <span className="text-[11.5px] font-medium text-ink-faint">{fdi % 100}</span>}
      </button>
    );
  };
  return (
    <div className="overflow-x-auto rounded-[18px] bg-sunk px-2.5 pb-3 pt-[18px]">
      <div className="mx-auto min-w-[500px]">
        <div className="flex justify-center gap-[3px]" role="group" aria-label="Upper arch">
          {UPPER.map((n) => tooth(n, false))}
        </div>
        <div className="mt-2 flex min-h-[60px] justify-center gap-[3px] border-t-[1.5px] border-line-2 pt-2" role="group" aria-label="Lower arch">
          {LOWER.map((n) => tooth(n, true))}
        </div>
        <div className="mt-2 flex justify-between px-1.5 text-[11.5px] text-ink-faint">
          <span>Patient’s right</span>
          <span>Patient’s left</span>
        </div>
      </div>
    </div>
  );
}

/** Details of the selected tooth, or an overview when none is picked. */
export function ToothPanel({ data, selected, visits }: { data: ToothData; selected: number | null; visits: Visit[] }) {
  const rec: ToothRecord | undefined = selected !== null ? data.records.get(selected) : undefined;
  const entry = selected !== null ? data.chart.get(selected) : undefined;
  const lastVisit = [...visits].filter((v) => v.visit_date).sort((a, b) => b.visit_date!.localeCompare(a.visit_date!))[0];

  if (selected === null)
    return (
      <Card className="grid content-start gap-3 p-[22px]">
        <div className="flex items-center gap-3.5">
          <span className="grid h-[52px] w-[52px] shrink-0 place-items-center rounded-2xl bg-ink font-display text-xl font-semibold text-surface">{visits.length}</span>
          <div>
            <h3 className="font-display text-lg font-semibold text-ink">Overview</h3>
            <p className="text-[13px] text-ink-soft">Pick a tooth on the chart to see its findings and scans.</p>
          </div>
        </div>
        <dl className="grid grid-cols-[auto_1fr] gap-x-3.5 gap-y-1.5 text-sm">
          <dt className="text-ink-faint">Visits</dt>
          <dd className="font-semibold text-ink">{visits.length}</dd>
          <dt className="text-ink-faint">Teeth in notes</dt>
          <dd className="font-semibold text-ink">{data.marked.length}</dd>
          <dt className="text-ink-faint">Last seen</dt>
          <dd className="font-semibold text-ink">{lastVisit ? fmtDate(lastVisit.visit_date) : "—"}</dd>
        </dl>
      </Card>
    );

  const fdi = rec?.fdi ?? selected;
  const planned = entry ? plannedText(entry) : null;
  return (
    <Card className="grid content-start gap-3 p-[22px]" aria-live="polite">
      <div className="flex items-center gap-3.5">
        <span className="grid h-[52px] w-[52px] shrink-0 place-items-center rounded-2xl bg-ink font-display text-xl font-semibold text-surface">{fdi}</span>
        <div className="min-w-0">
          <h3 className="font-display text-lg font-semibold capitalize text-ink">{toothName(fdi)}</h3>
          <p className="text-[13px] text-ink-soft">{entry ? TOOTH_STATUS[entry.status].done : rec ? "Mentioned in notes" : "Not in any visit notes"}</p>
        </div>
      </div>
      <dl className="grid grid-cols-[auto_1fr] gap-x-3.5 gap-y-1.5 text-sm">
        <dt className="text-ink-faint">Visits</dt>
        <dd className="font-semibold text-ink">{rec?.visits.length ?? 0}</dd>
        <dt className="text-ink-faint">Finding</dt>
        <dd className="font-semibold text-ink">
          {entry ? TOOTH_STATUS[entry.status].label : "—"}
          {entry?.since && <span className="font-normal text-ink-faint"> · {fmtDate(entry.since, "d MMM yyyy")}</span>}
        </dd>
        {planned && (
          <>
            <dt className="text-ink-faint">Planned</dt>
            <dd className="font-semibold text-brand-700">{planned}</dd>
          </>
        )}
        <dt className="text-ink-faint">Last noted</dt>
        <dd className="font-semibold text-ink">
          {rec ? `${fmtDate(rec.visits[0].visit_date, "d MMM")} · ${doctorName(rec.visits[0].doctor?.full_name ?? rec.visits[0].doctor_name_raw)}` : "—"}
        </dd>
      </dl>
      {entry && entry.findings.length > 0 && (
        <ul className="grid gap-2 border-t border-line pt-3">
          {[...entry.findings].reverse().slice(0, 4).map((f, i) => (
            <li key={i} className="text-[13px] leading-snug">
              <span className="font-semibold text-ink">{fmtDate(f.date, "d MMM yyyy")}</span>
              <span className="text-ink-soft"> · {f.text}</span>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
