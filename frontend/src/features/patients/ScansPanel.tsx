// Scans card on the patient profile: the radiographs for the tooth picked on the chart.
// An intraoral X-ray is filed against the teeth it shows; an OPG shows the whole mouth, so it
// appears for every tooth.
import clsx from "clsx";
import { format } from "date-fns";
import { Expand, ImagePlus, ScanLine, Trash2, Upload } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { AuthImage } from "@/components/domain";
import { DatePicker } from "@/components/ui/DatePicker";
import { Modal } from "@/components/ui/overlays";
import { Badge, Button, Card, CardHeader, Field, Input, Notice, Segmented, Spinner } from "@/components/ui/primitives";
import { fmtDate } from "@/lib/format";
import { useDeleteScan, usePatientScans, useUploadScan } from "@/lib/queries";
import { chartPosition, isTooth, toothName } from "@/lib/teeth";
import type { Scan, ScanKind } from "@/lib/types";

const KIND: Record<ScanKind, { label: string; long: string }> = {
  xray: { label: "X-ray", long: "Intraoral X-ray" },
  opg: { label: "OPG", long: "OPG · full mouth" },
};

const fileUrl = (s: Scan) => `/documents/${s.document_id}/file`;
const shows = (s: Scan, tooth: number) => s.kind === "opg" || s.teeth.some((t) => chartPosition(t) === tooth);

function ScanViewer({ scan, onClose }: { scan: Scan; onClose: () => void }) {
  return (
    <Modal open onClose={onClose} size="lg" title={KIND[scan.kind].long} description={describe(scan)}>
      <div className="rounded-2xl bg-black p-2">
        <AuthImage src={fileUrl(scan)} alt={scan.original_filename} className="mx-auto max-h-[70vh] w-auto rounded-lg" />
      </div>
    </Modal>
  );
}

function describe(s: Scan) {
  const when = s.taken_on ? `Taken ${fmtDate(s.taken_on)}` : `Uploaded ${fmtDate(s.created_at)}`;
  return s.kind === "opg" ? when : `${when} · teeth ${s.teeth.join(", ")}`;
}

function UploadScanModal({ patientId, tooth, onClose }: { patientId: string; tooth: number | null; onClose: () => void }) {
  const upload = useUploadScan();
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [kind, setKind] = useState<ScanKind>("xray");
  const [teeth, setTeeth] = useState(tooth ? String(tooth) : "");
  const [takenOn, setTakenOn] = useState(format(new Date(), "yyyy-MM-dd"));
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!file) return setPreview(null);
    const url = URL.createObjectURL(file);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);

  const submit = () => {
    if (!file) return setError("Choose the scan image");
    const numbers = teeth.split(/[\s,;]+/).filter(Boolean);
    const bad = numbers.find((n) => !/^\d{2}$/.test(n) || !isTooth(Number(n)));
    if (kind === "xray" && (!numbers.length || bad)) return setError(bad ? `${bad} isn't an FDI tooth number (11–48)` : "Say which teeth the X-ray shows");
    setError(null);
    upload.mutate(
      { patientId, file, kind, teeth: kind === "xray" ? numbers.map(Number) : [], takenOn: takenOn || undefined, note: note.trim() || undefined },
      {
        onSuccess: () => (toast.success(`${KIND[kind].label} added`), onClose()),
        onError: (e) => setError(e.message),
      },
    );
  };

  return (
    <Modal
      open
      onClose={onClose}
      title="Add scan"
      description="An intraoral X-ray is filed against the teeth it shows; an OPG appears for every tooth."
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button icon={Upload} loading={upload.isPending} onClick={submit}>
            Add scan
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        {error && <Notice tone="red">{error}</Notice>}
        <label className="flex cursor-pointer flex-col items-center justify-center gap-2 overflow-hidden rounded-[18px] border-2 border-dashed border-brand-200 bg-raise p-4 text-center transition-colors hover:border-brand-600">
          {preview ? (
            <img src={preview} alt="" className="max-h-48 rounded-lg bg-black object-contain" />
          ) : (
            <>
              <ImagePlus className="h-7 w-7 text-brand-700" />
              <span className="text-sm font-medium text-ink">Choose the X-ray or OPG image</span>
              <span className="text-xs text-ink-faint">JPG, PNG or WebP, up to 20 MB</span>
            </>
          )}
          <input type="file" accept=".jpg,.jpeg,.png,.webp" className="sr-only" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
          {file && <span className="truncate text-xs text-ink-soft">{file.name}</span>}
        </label>
        {/* not a Field: its <label> wrapper would forward clicks to the first segment */}
        <div>
          <p className="mb-1.5 text-xs font-semibold text-ink-soft">Type</p>
          <Segmented
            value={kind}
            onChange={setKind}
            options={[
              { value: "xray", label: "Intraoral X-ray" },
              { value: "opg", label: "OPG (full mouth)" },
            ]}
          />
        </div>
        <div className="grid grid-cols-2 gap-3">
          {kind === "xray" && (
            <Field label="Teeth shown" hint="FDI numbers, e.g. 36, 37">
              <Input value={teeth} onChange={(e) => setTeeth(e.target.value)} placeholder="36, 37" />
            </Field>
          )}
          <Field label="Date taken" className={kind === "opg" ? "col-span-2" : undefined}>
            <DatePicker value={takenOn} onChange={setTakenOn} today clearable />
          </Field>
        </div>
        <Field label="Note">
          <Input value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Pre-op, periapical lesion on 36" />
        </Field>
      </div>
    </Modal>
  );
}

export function ScansPanel({ patientId, tooth }: { patientId: string; tooth: number | null }) {
  const { data, isLoading } = usePatientScans(patientId);
  const remove = useDeleteScan();
  const [filter, setFilter] = useState<"all" | ScanKind>("all");
  const [activeId, setActiveId] = useState<string | null>(null);
  const [viewing, setViewing] = useState<Scan | null>(null);
  const [adding, setAdding] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  // The tooth's own X-rays first (newest first), then the full-mouth OPGs.
  const forTooth = useMemo(() => {
    const all = (data ?? []).filter((s) => tooth === null || shows(s, tooth));
    return [...all.filter((s) => s.kind === "xray"), ...all.filter((s) => s.kind === "opg")];
  }, [data, tooth]);
  const list = filter === "all" ? forTooth : forTooth.filter((s) => s.kind === filter);
  const active = list.find((s) => s.id === activeId) ?? list[0];
  const count = (k: ScanKind) => forTooth.filter((s) => s.kind === k).length;

  useEffect(() => {
    setActiveId(null);
    setConfirmDelete(false);
  }, [tooth, filter]);

  return (
    <Card>
      <CardHeader
        icon={ScanLine}
        title="Scans"
        subtitle={tooth !== null ? `Tooth ${tooth} · ${toothName(tooth)}` : "All teeth. Pick a tooth on the chart to narrow this down."}
        actions={
          <Button size="sm" icon={Upload} onClick={() => setAdding(true)}>
            Add scan
          </Button>
        }
      />
      <div className="px-[22px] pb-[22px]">
        <Segmented
          label="Scan type"
          value={filter}
          onChange={setFilter}
          options={[
            { value: "all", label: "All", count: forTooth.length },
            { value: "xray", label: "X-ray", count: count("xray") },
            { value: "opg", label: "OPG", count: count("opg") },
          ]}
        />

        {isLoading ? (
          <div className="flex justify-center py-10">
            <Spinner />
          </div>
        ) : !active ? (
          <div className="mt-3.5 grid justify-items-center gap-2.5 rounded-[18px] border-2 border-dashed border-brand-200 bg-raise px-4 py-8 text-center">
            <span className="grid h-[52px] w-[52px] place-items-center rounded-2xl bg-brand-50 text-brand-700">
              <ScanLine className="h-6 w-6" />
            </span>
            <h3 className="font-display text-lg font-semibold text-ink">{tooth !== null ? `No scans of tooth ${tooth} yet` : "No scans on file yet"}</h3>
            <p className="max-w-[42ch] text-sm text-ink-soft">Add an intraoral X-ray of this tooth, or an OPG of the whole mouth.</p>
            <Button size="sm" variant="secondary" icon={Upload} onClick={() => setAdding(true)}>
              Choose a file
            </Button>
          </div>
        ) : (
          <div className="mt-3.5 grid gap-5 lg:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]">
            {/* Radiographs read best on black, in either theme. */}
            <button
              type="button"
              onClick={() => setViewing(active)}
              className="group relative flex aspect-[4/3] items-center justify-center overflow-hidden rounded-[18px] bg-black"
              aria-label="Open scan full size"
            >
              <AuthImage key={active.id} src={fileUrl(active)} alt={active.original_filename} className="max-h-full max-w-full object-contain" />
              <span className="absolute right-3 top-3 flex h-9 w-9 items-center justify-center rounded-full bg-white/15 text-white opacity-0 transition-opacity group-hover:opacity-100">
                <Expand className="h-4 w-4" />
              </span>
            </button>

            <div className="min-w-0">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge tone={active.kind === "opg" ? "violet" : "blue"}>{KIND[active.kind].long}</Badge>
                    {active.kind === "xray" &&
                      active.teeth.map((t) => (
                        <span
                          key={t}
                          className={clsx(
                            "rounded-full px-2 py-0.5 text-xs font-bold",
                            tooth !== null && chartPosition(t) === tooth ? "bg-ink text-surface" : "bg-sunk text-ink-soft ring-1 ring-inset ring-line",
                          )}
                        >
                          {t}
                        </span>
                      ))}
                  </div>
                  <p className="mt-2 text-sm text-ink-soft">{active.taken_on ? `Taken ${fmtDate(active.taken_on)}` : `Uploaded ${fmtDate(active.created_at)}`}</p>
                  {active.note && <p className="mt-1 text-sm text-ink">{active.note}</p>}
                </div>
                {confirmDelete ? (
                  <div className="flex shrink-0 gap-1">
                    <Button
                      size="sm"
                      variant="danger"
                      loading={remove.isPending}
                      onClick={() => remove.mutate(active.id, { onSuccess: () => (toast("Scan deleted"), setConfirmDelete(false)), onError: (e) => toast.error(e.message) })}
                    >
                      Delete
                    </Button>
                    <Button size="sm" variant="ghost" onClick={() => setConfirmDelete(false)}>
                      Keep
                    </Button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setConfirmDelete(true)}
                    title="Delete scan"
                    aria-label="Delete scan"
                    className="grid h-10 w-10 shrink-0 place-items-center rounded-full text-ink-faint hover:bg-danger-bg hover:text-danger"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                )}
              </div>

              {list.length > 1 && (
                <div className="mt-4 grid grid-cols-3 gap-2 p-1">
                  {list.map((s) => (
                    <button
                      key={s.id}
                      type="button"
                      onClick={() => (setActiveId(s.id), setConfirmDelete(false))}
                      aria-pressed={s.id === active.id}
                      className={clsx(
                        "overflow-hidden rounded-xl bg-black text-left ring-2 ring-offset-2 ring-offset-surface",
                        s.id === active.id ? "ring-ink" : "ring-transparent hover:ring-line-2",
                      )}
                    >
                      <AuthImage src={fileUrl(s)} alt={s.original_filename} className="aspect-[4/3] w-full object-cover opacity-90" />
                      <span className="block bg-surface px-2 py-1 text-[11px]">
                        <span className="font-semibold text-ink">{KIND[s.kind].label}</span>
                        <span className="text-ink-faint"> · {fmtDate(s.taken_on ?? s.created_at, "d MMM yy")}</span>
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
      </div>

      {adding && <UploadScanModal patientId={patientId} tooth={tooth} onClose={() => setAdding(false)} />}
      {viewing && <ScanViewer scan={viewing} onClose={() => setViewing(null)} />}
    </Card>
  );
}
