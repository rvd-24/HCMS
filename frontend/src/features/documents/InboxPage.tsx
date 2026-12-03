import clsx from "clsx";
import { AlertTriangle, CheckCircle2, FileScan, Loader2, RotateCcw, ScanLine, Sparkles, Trash2, UploadCloud, type LucideIcon } from "lucide-react";
import { Link } from "react-router-dom";
import { toast } from "sonner";
import { useQuickActions } from "@/app/QuickActions";
import { AuthImage } from "@/components/domain";
import { CountUp } from "@/components/ui/motion";
import { Badge, Button, Card, Code, EmptyState, Notice, PageHeader, PageLoader, TechDetails } from "@/components/ui/primitives";
import { useAuth } from "@/lib/auth";
import { fmtDateTime } from "@/lib/format";
import { useDiscardDocument, useInbox, useRetryExtraction, useSystemStatus } from "@/lib/queries";
import type { DocumentRecord } from "@/lib/types";

const reading = (d: DocumentRecord) => d.status === "uploaded" || d.status === "processing";

function StatusPill({ doc }: { doc: DocumentRecord }) {
  if (reading(doc))
    return (
      <Badge tone="blue" dot={false}>
        <Loader2 className="h-3 w-3 animate-spin" /> Being read
      </Badge>
    );
  if (doc.status === "extracted") return <Badge tone="green">Ready to review</Badge>;
  if (doc.status === "failed") return <Badge tone="red">Couldn’t read</Badge>;
  return <Badge tone="slate">{doc.status}</Badge>;
}

/** Upload banner with the three inbox counters beside it. */
function InboxHero({ onUpload, counts }: { onUpload: () => void; counts: { icon: LucideIcon; label: string; value: number; attn?: boolean }[] }) {
  return (
    <section className="mb-4 grid items-center gap-6 rounded-3xl bg-lime-soft p-7 ring-1 ring-inset ring-brand-200/60 md:grid-cols-[minmax(0,1fr)_minmax(0,280px)]">
      <div>
        <span className="inline-flex items-center gap-1.5 rounded-full bg-surface px-2.5 py-1.5 text-xs font-bold uppercase tracking-[0.05em] text-brand-700 ring-1 ring-inset ring-brand-200">
          <Sparkles className="h-3.5 w-3.5" /> AI inbox
        </span>
        <h2 className="mt-2.5 max-w-[16ch] font-display text-[clamp(1.7rem,3vw,2.3rem)] font-medium leading-[1.08] tracking-[-0.02em] text-ink">
          Drop a case sheet. We’ll do the typing.
        </h2>
        <p className="mt-2.5 max-w-[46ch] text-ink-soft">
          Photos or scans, extra pages included. Patient, diagnosis, medicines and the next visit are read for you. Confirm them and the visit is filed.
        </p>
        <Button variant="dark" icon={UploadCloud} className="mt-5" onClick={onUpload}>
          Upload prescription
        </Button>
      </div>
      <div className="grid gap-2.5" aria-label="Inbox status">
        {counts.map((c) => (
          <div key={c.label} className="flex items-center gap-3 rounded-[18px] bg-surface px-4 py-3 shadow-card">
            <c.icon className={clsx("h-5 w-5 shrink-0", c.attn ? "text-warn" : "text-brand-700")} />
            <span className="flex-1 text-sm font-medium text-ink">{c.label}</span>
            <b className="font-display text-2xl font-semibold text-ink">
              <CountUp value={c.value} />
            </b>
          </div>
        ))}
      </div>
    </section>
  );
}

export function InboxPage() {
  const { isAdmin } = useAuth();
  const { data, isLoading } = useInbox();
  const { data: system } = useSystemStatus();
  const { openUpload } = useQuickActions();
  const retry = useRetryExtraction();
  const discard = useDiscardDocument();
  const docs = data ?? [];

  return (
    <>
      <PageHeader title="Review & file" subtitle="Uploaded case sheets waiting to be checked and filed into a patient’s history" />
      <InboxHero
        onUpload={() => openUpload()}
        counts={[
          { icon: ScanLine, label: "Being read", value: docs.filter(reading).length },
          { icon: CheckCircle2, label: "Ready to review", value: docs.filter((d) => d.status === "extracted").length },
          { icon: AlertTriangle, label: "Need attention", value: docs.filter((d) => d.status === "failed").length, attn: true },
        ]}
      />
      {system && !system.extraction_configured && (
        <div className="mb-4">
          <Notice tone="amber">
            <strong className="font-bold">Automatic reading is off.</strong> You can still upload case sheets and type the details on the review screen.{" "}
            {isAdmin ? (
              <>
                Your hospital admin can turn it on in{" "}
                <Link to="/settings" className="font-semibold text-brand-700 underline underline-offset-[3px]">
                  Settings
                </Link>
                .
              </>
            ) : (
              "Ask your hospital admin to turn it on."
            )}
            <TechDetails>
              Set <Code>OPENAI_API_KEY</Code> and <Code>OPENAI_MODEL</Code> (or <Code>AZURE_OPENAI_*</Code>) in the server’s <Code>.env</Code> file.
            </TechDetails>
          </Notice>
        </div>
      )}
      {isLoading ? (
        <PageLoader />
      ) : docs.length ? (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {docs.map((doc) => {
            const draft = doc.extraction?.draft;
            return (
              <Card key={doc.id} className="flex flex-col overflow-hidden">
                <Link to={`/prescriptions/${doc.id}`} className="relative m-2 mb-0 block h-48 overflow-hidden rounded-[18px] bg-sunk">
                  <AuthImage src={`/documents/${doc.id}/file`} alt={doc.original_filename} className="h-48 w-full object-cover object-top" />
                  {!!doc.children?.length && (
                    <span className="absolute right-3 top-3 rounded-full bg-surface px-2.5 py-1 text-xs font-bold text-ink shadow-card">
                      +{doc.children.length} page{doc.children.length === 1 ? "" : "s"}
                    </span>
                  )}
                </Link>
                <div className="flex flex-1 flex-col p-5 pt-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <StatusPill doc={doc} />
                    <span className="text-xs text-ink-faint">{fmtDateTime(doc.uploaded_at)}</span>
                  </div>
                  <p className="mt-2.5 truncate font-display text-lg font-semibold text-ink">{draft?.patient_name ?? doc.original_filename}</p>
                  <p className="truncate text-[13px] text-ink-faint">
                    {draft ? [draft.patient_id, draft.doctor_name, draft.visit_date].filter(Boolean).join(" · ") : doc.original_filename}
                  </p>
                  {draft?.medications?.length ? (
                    <div className="mt-3 flex flex-wrap gap-1.5">
                      {draft.medications.slice(0, 2).map((m) => (
                        <span key={m} className="max-w-full truncate rounded-full bg-surface px-2.5 py-1 text-xs font-medium text-brand-700 ring-1 ring-inset ring-brand-200">
                          {m}
                        </span>
                      ))}
                      {draft.medications.length > 2 && (
                        <span className="rounded-full bg-sunk px-2 py-1 text-xs text-ink-faint">+{draft.medications.length - 2}</span>
                      )}
                    </div>
                  ) : null}
                  {doc.status === "failed" && <p className="mt-3 line-clamp-2 rounded-xl bg-danger-bg px-3 py-2 text-[13px] text-danger">{doc.error}</p>}
                  {!!doc.extraction?.warnings.length && (
                    <p className="mt-3 flex items-center gap-2 rounded-xl bg-warn-bg px-2.5 py-2 text-[13px] text-warn">
                      <AlertTriangle className="h-3.5 w-3.5" /> {doc.extraction.warnings.length} thing(s) to check
                    </p>
                  )}
                  <div className="mt-auto flex gap-2 pt-4">
                    <Link to={`/prescriptions/${doc.id}`} className="flex-1">
                      <Button size="sm" className="w-full" disabled={reading(doc)}>
                        {doc.status === "failed" ? "Enter manually" : "Review"}
                      </Button>
                    </Link>
                    {doc.status === "failed" && (
                      <Button size="sm" variant="secondary" icon={RotateCcw} onClick={() => retry.mutate(doc.id)}>
                        Retry
                      </Button>
                    )}
                    <Button
                      size="sm"
                      variant="ghost"
                      icon={Trash2}
                      aria-label="Discard"
                      onClick={() => confirm(`Discard ${doc.original_filename}?`) && discard.mutate(doc.id, { onSuccess: () => toast("Discarded") })}
                    />
                  </div>
                </div>
              </Card>
            );
          })}
        </div>
      ) : (
        <Card>
          <EmptyState
            icon={FileScan}
            title="Inbox is clear"
            description="Nothing waiting for review. New uploads appear here while they're read, then wait for you to confirm."
          />
        </Card>
      )}
    </>
  );
}
