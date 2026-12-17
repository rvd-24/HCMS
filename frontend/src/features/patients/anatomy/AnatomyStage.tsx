// The 3D bite model (primary view of the tooth chart), with zoom controls and a hover label.
// Selection is owned by the page so the 2D chart, chips and tooth panel stay in step.
import clsx from "clsx";
import { Move, ZoomIn, ZoomOut } from "lucide-react";
import { lazy, Suspense, useRef, useState } from "react";
import { TOOTH_STATUS, toothName } from "@/lib/teeth";
import type { AnatomyCanvasHandle } from "./AnatomyCanvas";
import { STATUS_UI, type ToothData } from "./ToothChart";

const AnatomyCanvas = lazy(() => import("./AnatomyCanvas"));

export function AnatomyStage({ data, selected, onSelect }: { data: ToothData; selected: number | null; onSelect: (fdi: number | null) => void }) {
  const [hover, setHover] = useState<{ fdi: number; x: number; y: number } | null>(null);
  const canvas = useRef<AnatomyCanvasHandle>(null);
  const hoverRec = hover ? data.records.get(hover.fdi) : undefined;
  const hoverEntry = hover ? data.chart.get(hover.fdi) : undefined;

  return (
    <div className="relative h-[440px] overflow-hidden rounded-[18px] bg-sunk">
      <div className="absolute inset-0">
        <Suspense
          fallback={
            <div className="flex h-full items-center justify-center text-sm text-ink-soft" role="status">
              Loading the 3D model…
            </div>
          }
        >
          <AnatomyCanvas
            ref={canvas}
            view="bite"
            statuses={data.statuses}
            selected={selected}
            insetRight={0}
            onHover={(fdi, x, y) => setHover(fdi ? { fdi, x, y } : null)}
            onSelect={onSelect}
          />
        </Suspense>
      </div>

      <div className="absolute left-3 top-1/2 z-10 flex -translate-y-1/2 flex-col gap-2">
        {[
          { icon: ZoomIn, label: "Zoom in", on: () => canvas.current?.zoom(0.8) },
          { icon: Move, label: "Reset view", on: () => canvas.current?.reset() },
          { icon: ZoomOut, label: "Zoom out", on: () => canvas.current?.zoom(1.25) },
        ].map((b) => (
          <button
            key={b.label}
            type="button"
            onClick={b.on}
            data-tip={b.label}
            aria-label={b.label}
            className="grid h-11 w-11 place-items-center rounded-full bg-surface text-ink-soft shadow-card transition-colors hover:text-ink"
          >
            <b.icon className="h-5 w-5" />
          </button>
        ))}
      </div>

      {hover && (
        <div
          className="pointer-events-none absolute z-20 -translate-x-1/2 -translate-y-[calc(100%+14px)] whitespace-nowrap rounded-xl bg-ink px-3 py-2 text-xs text-surface shadow-pop"
          style={{ left: hover.x, top: hover.y }}
        >
          <span className="font-bold">{hoverRec?.fdi ?? hover.fdi}</span> <span className="capitalize opacity-80">{toothName(hoverRec?.fdi ?? hover.fdi)}</span>
          {hoverEntry && (
            <span className={clsx("ml-1.5 rounded-md border px-1.5 py-0.5 text-[10px] font-bold", STATUS_UI[hoverEntry.status].chip, "bg-surface")}>
              {TOOTH_STATUS[hoverEntry.status].label}
            </span>
          )}
          {hoverRec && <span className="ml-1.5 text-[10px] opacity-75">{hoverRec.visits.length}×</span>}
        </div>
      )}
    </div>
  );
}
