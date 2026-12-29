// Teeth details of one visit, typed in: a row per tooth. The tooth chart is drawn from these.
import { Plus, Trash2 } from "lucide-react";
import { DropDown } from "@/components/ui/DropDown";
import { Button, Input } from "@/components/ui/primitives";
import { isTooth, TOOTH_STATUS, type ToothStatus } from "@/lib/teeth";
import type { VisitFinding } from "@/lib/types";

export interface ToothRow {
  tooth: string;
  status: ToothStatus | "";
  planned: boolean;
  text: string;
}
const EMPTY: ToothRow = { tooth: "", status: "", planned: false, text: "" };
export const toothRows = (findings: VisitFinding[]): ToothRow[] => (findings.length ? findings.map((f) => ({ ...f, tooth: String(f.tooth) })) : [EMPTY]);

const STATUSES = (["caries", "filled", "rct", "crown", "implant", "missing", "noted"] as const).map((s) => ({
  value: s,
  label: s === "noted" ? "Other" : TOOTH_STATUS[s].label,
}));
const isBlank = (r: ToothRow) => !r.tooth.trim() && !r.status && !r.text.trim();

/** The rows as findings, leaving out blank ones. Throws what to tell the doctor when a row isn't complete. */
export function findingsFrom(rows: ToothRow[]): VisitFinding[] {
  return rows
    .filter((r) => !isBlank(r))
    .map(({ tooth, status, planned, text }) => {
      const n = Number(tooth.trim());
      if (!tooth.trim()) throw new Error("Say which tooth each row is about");
      if (!isTooth(n)) throw new Error(`${tooth.trim()} isn't an FDI tooth number (11–48)`);
      if (!status) throw new Error(`Choose a finding for tooth ${n}`);
      const { label, done } = TOOTH_STATUS[status];
      const standard = status === "noted" ? "Seen at this visit" : planned ? `${label} planned` : done;
      return { tooth: n, status, planned, text: text.trim() || standard };
    });
}

export function TeethFields({ rows, onChange }: { rows: ToothRow[]; onChange: (rows: ToothRow[]) => void }) {
  const set = (i: number, change: Partial<ToothRow>) => onChange(rows.map((r, at) => (at === i ? { ...r, ...change } : r)));
  return (
    <fieldset className="min-w-0">
      <legend className="text-[13px] font-semibold text-ink">Teeth details</legend>
      <p className="mb-2 mt-0.5 text-xs text-ink-faint">FDI numbers, e.g. 36. If you leave this empty, the tooth chart uses the teeth named in the notes.</p>
      <ul className="grid gap-2">
        {rows.map((r, i) => (
          <li key={i} className="grid grid-cols-[72px_minmax(0,1fr)_44px] gap-2 rounded-[14px] bg-sunk p-2.5">
            <Input aria-label="Tooth number" inputMode="numeric" maxLength={2} value={r.tooth} onChange={(e) => set(i, { tooth: e.target.value })} placeholder="Tooth" />
            <DropDown aria-label="Finding" placeholder="Finding" value={r.status} onChange={(status) => set(i, { status: status as ToothStatus })} options={STATUSES} />
            <button
              type="button"
              aria-label={`Remove ${r.tooth ? `tooth ${r.tooth}` : "row"}`}
              onClick={() => onChange(rows.length > 1 ? rows.filter((_, at) => at !== i) : [EMPTY])}
              className="grid h-11 w-11 place-items-center rounded-full text-ink-faint hover:bg-danger-bg hover:text-danger"
            >
              <Trash2 className="h-4 w-4" />
            </button>
            <div className="col-span-full flex flex-wrap items-center gap-x-4 gap-y-2">
              <Input
                aria-label="Details"
                className="min-w-[180px] flex-1"
                maxLength={500}
                value={r.text}
                onChange={(e) => set(i, { text: e.target.value })}
                placeholder="What you found or did (optional)"
              />
              <label className="flex cursor-pointer items-center gap-2 text-sm text-ink">
                <input type="checkbox" checked={r.planned} onChange={(e) => set(i, { planned: e.target.checked })} className="h-4 w-4 accent-brand-600" />
                Still to be done
              </label>
            </div>
          </li>
        ))}
      </ul>
      <Button size="sm" variant="ghost" icon={Plus} className="mt-2" onClick={() => onChange([...rows, EMPTY])}>
        Add tooth
      </Button>
    </fieldset>
  );
}
