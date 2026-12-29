import { CalendarPlus, ChevronRight, ClipboardPlus, FileScan, FileText, HeartPulse, Pencil, Pill, Stethoscope } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { useQuickActions } from "@/app/QuickActions";
import { AppointmentBadge, AuthImage, MedicationChips } from "@/components/domain";
import { Avatar, Button, Card, CardHeader, EmptyState, Notice, PageLoader, Tabs } from "@/components/ui/primitives";
import { AppointmentDrawer } from "@/features/appointments/AppointmentDrawer";
import { useAuth } from "@/lib/auth";
import { doctorName, fmtDate, fmtDateTime } from "@/lib/format";
import { usePatient, usePatientAppointments, usePatientVisits } from "@/lib/queries";
import { isDentalCare } from "@/lib/teeth";
import type { Appointment, DocumentRecord, Visit } from "@/lib/types";
import { AnatomyStage } from "./anatomy/AnatomyStage";
import { TeethInNotes, ToothChart2D, ToothLegend, ToothPanel, useToothData } from "./anatomy/ToothChart";
import { ConsultationModal } from "./ConsultationModal";
import { PatientFormModal } from "./PatientFormModal";
import { ScansPanel } from "./ScansPanel";
import { Lightbox, VisitCard } from "./VisitCard";

type Tab = "timeline" | "appointments" | "medications" | "documents";
type ChartView = "3d" | "2d";

function groupByDate(visits: Visit[]) {
  const groups: { date: string | null; visits: Visit[] }[] = [];
  for (const v of visits) {
    const last = groups[groups.length - 1];
    if (v.visit_date && last && last.date === v.visit_date) last.visits.push(v);
    else groups.push({ date: v.visit_date, visits: [v] });
  }
  return groups;
}

const SEX: Record<string, string> = { M: "Male", F: "Female" };

export function PatientDetailPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { user, isAdmin } = useAuth();
  const { openBooking, openUpload } = useQuickActions();
  const { data: patient, isLoading, error } = usePatient(id);
  const { data: visits } = usePatientVisits(id);
  const { data: appointments } = usePatientAppointments(id);
  const [tab, setTab] = useState<Tab>("timeline");
  const [chartView, setChartView] = useState<ChartView>("3d");
  const [editing, setEditing] = useState(false);
  const [consulting, setConsulting] = useState(false);
  const [selected, setSelected] = useState<Appointment | null>(null);
  const [lightbox, setLightbox] = useState<DocumentRecord | null>(null);

  const visitList = useMemo(() => visits ?? [], [visits]);
  const teeth = useToothData(visitList);
  // The tooth picked on the 3D model, the 2D chart or the chips; starts on the latest one in the notes.
  const [tooth, setTooth] = useState<number | null>(null);
  useEffect(() => setTooth(teeth.latest), [teeth.latest]);

  const groups = useMemo(() => groupByDate(visitList), [visitList]);
  const documents = useMemo(() => visitList.flatMap((v) => v.documents.map((d) => ({ ...d, visit: v }))), [visitList]);

  if (isLoading) return <PageLoader />;
  if (error || !patient)
    return (
      <EmptyState
        icon={HeartPulse}
        title="Patient not found"
        action={
          <Link to="/patients">
            <Button variant="secondary">Back to patients</Button>
          </Link>
        }
      />
    );

  // Reminders go by WhatsApp and email, so a phone number alone doesn't get them.
  const noReminders = !patient.email && !patient.whatsapp_number;
  const dental = isDentalCare(visitList, [patient.notes]);
  const firstVisit = visitList
    .map((v) => v.visit_date)
    .filter((d): d is string => !!d)
    .sort()[0];
  const contacts = [
    patient.phone_number && { label: patient.phone_number, href: `tel:${patient.phone_number}` },
    patient.whatsapp_number && { label: `WhatsApp ${patient.whatsapp_number}`, href: `https://wa.me/${patient.whatsapp_number.replace(/\D/g, "")}` },
    patient.email && { label: patient.email, href: `mailto:${patient.email}` },
  ].filter((c): c is { label: string; href: string } => !!c);

  return (
    <div className="flex flex-col gap-4">
      <nav aria-label="Breadcrumb" className="flex items-center gap-2 px-1 pt-1 text-sm text-ink-faint">
        <Link to="/patients" className="ps-link text-ink-soft">
          Patients
        </Link>
        <ChevronRight className="h-4 w-4" />
        <span aria-current="page">{patient.full_name}</span>
      </nav>

      {/* Who */}
      <Card className="p-[22px]">
        <div className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-4 md:grid-cols-[auto_minmax(0,1fr)_auto]">
          <Avatar name={patient.full_name} size="lg" />
          <div className="min-w-0">
            <h1 className="font-display text-[clamp(1.8rem,3.4vw,2.4rem)] font-medium leading-[1.05] tracking-[-0.02em] text-ink">
              {patient.full_name}
              {patient.mrn?.startsWith("DEMO-") && (
                <span className="ml-2 inline-block rounded-md bg-neutral px-[7px] py-[3px] align-middle font-sans text-[11.5px] font-semibold uppercase tracking-[0.04em] text-ink-soft">
                  Demo record
                </span>
              )}
            </h1>
            <p className="mt-0.5 text-sm text-ink-soft">
              {dental ? "Dental record" : "Health record"}
              {firstVisit ? ` · with us since ${fmtDate(firstVisit, "MMM yyyy")}` : ""}
            </p>
          </div>
          <div className="col-span-full flex flex-wrap gap-2 md:col-span-1">
            <Button icon={CalendarPlus} onClick={() => openBooking({ patient })}>
              Book
            </Button>
            <Button variant="secondary" icon={ClipboardPlus} onClick={() => setConsulting(true)}>
              Add consultation
            </Button>
            <Button variant="secondary" icon={FileScan} onClick={() => openUpload(patient.id)}>
              Upload prescription
            </Button>
            {isAdmin && (
              <Button variant="secondary" icon={Pencil} onClick={() => setEditing(true)}>
                Edit
              </Button>
            )}
          </div>
        </div>

        <dl className="mt-[18px] grid grid-cols-2 gap-2.5 md:grid-cols-4">
          {[
            ["Patient ID", patient.mrn ?? "—"],
            ["Gender", SEX[patient.sex?.toUpperCase() ?? ""] ?? patient.sex ?? "—"],
            ["Age", patient.age ?? "—"],
            ["Born", fmtDate(patient.date_of_birth)],
          ].map(([label, value]) => (
            <div key={label} className="min-w-0 rounded-[14px] bg-sunk px-3.5 py-2.5">
              <dt className="text-xs text-ink-faint">{label}</dt>
              <dd className="mt-0.5 truncate font-semibold text-ink">{value}</dd>
            </div>
          ))}
        </dl>

        {contacts.length > 0 && (
          <p className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-sm">
            {contacts.map((c) => (
              <a key={c.href} href={c.href} target={c.href.startsWith("http") ? "_blank" : undefined} rel="noreferrer" className="ps-link text-brand-700 underline-offset-[3px]">
                {c.label}
              </a>
            ))}
            {noReminders && (
              <span className="text-ink-faint">
                No WhatsApp number or email for reminders.{" "}
                {isAdmin && (
                  <button type="button" onClick={() => setEditing(true)} className="font-semibold text-brand-700 underline underline-offset-[3px]">
                    Add
                  </button>
                )}
              </span>
            )}
          </p>
        )}
        {contacts.length === 0 && (
          <div className="mt-3.5">
            <Notice tone="amber">
              <strong className="font-bold">No phone or email on file.</strong> Appointment reminders can’t reach this patient.{" "}
              {isAdmin && (
                <button type="button" onClick={() => setEditing(true)} className="font-semibold text-brand-700 underline underline-offset-[3px]">
                  Add contact details
                </button>
              )}
            </Notice>
          </div>
        )}
        {patient.notes && <p className="mt-3 text-sm text-ink-soft">{patient.notes}</p>}
        <TeethInNotes data={teeth} selected={tooth} onSelect={setTooth} />
      </Card>

      {/* Tooth chart: 3D model first, the flat chart as the second tab */}
      <section className="grid items-start gap-4 xl:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]" aria-label="Tooth chart">
        <Card>
          <CardHeader
            title="Tooth chart"
            subtitle="FDI numbering"
            className="flex-wrap"
            actions={
              <Tabs
                label="Chart view"
                value={chartView}
                onChange={setChartView}
                tabs={[
                  { value: "3d", label: "3D model" },
                  { value: "2d", label: "2D chart" },
                ]}
              />
            }
          />
          <div className="px-[22px] pb-[22px]" role="tabpanel" aria-label={chartView === "3d" ? "3D model" : "2D chart"}>
            {chartView === "3d" ? (
              <AnatomyStage data={teeth} selected={tooth} onSelect={setTooth} />
            ) : (
              <>
                <ToothChart2D data={teeth} selected={tooth} onSelect={setTooth} />
                {teeth.present.length > 0 && <ToothLegend data={teeth} className="mt-3" />}
              </>
            )}
          </div>
        </Card>
        <ToothPanel data={teeth} selected={tooth} visits={visitList} />
      </section>

      <ScansPanel patientId={patient.id} tooth={tooth} />

      {/* History */}
      <Card className="p-[22px]" aria-label="Patient history">
        <Tabs
          label="History"
          value={tab}
          onChange={setTab}
          tabs={[
            { value: "timeline", label: "Treatment timeline", count: visits?.length },
            { value: "appointments", label: "Appointments", count: appointments?.length },
            { value: "medications", label: "Medications", count: patient.all_medications?.length },
            { value: "documents", label: "Documents", count: documents.length },
          ]}
        />
        <div className="mt-5" role="tabpanel">
          {tab === "timeline" &&
            (groups.length ? (
              <ol className="grid">
                {groups.map((g, i) => (
                  <li key={(g.date ?? "nodate") + i} className="group/tl grid grid-cols-[20px_minmax(0,1fr)] gap-3.5">
                    <span className="relative" aria-hidden>
                      <span className="absolute bottom-0 left-[9px] top-0 w-0.5 bg-line group-last/tl:bottom-auto group-last/tl:h-3.5" />
                      <span className="absolute left-1 top-1.5 h-3 w-3 rounded-full bg-brand-600 ring-4 ring-brand-50" />
                    </span>
                    <div>
                      <h3 className="flex items-baseline gap-2.5 pb-2.5 font-display text-[15px] font-semibold text-ink">
                        {fmtDate(g.date, "EEEE, d MMMM yyyy")}
                        {g.visits.length > 1 && <small className="font-sans text-[13px] font-medium text-ink-faint">{g.visits.length} visits</small>}
                      </h3>
                      <div className="grid gap-2.5 pb-6">
                        {g.visits.map((v) => (
                          <VisitCard key={v.id} visit={v} canEdit={isAdmin || v.doctor?.id === user?.doctor?.id} />
                        ))}
                      </div>
                    </div>
                  </li>
                ))}
              </ol>
            ) : (
              <EmptyState
                icon={FileText}
                title="No visits recorded"
                description="Add a consultation or upload a prescription to start this patient's history."
                action={<Button onClick={() => setConsulting(true)}>Add consultation</Button>}
              />
            ))}

          {tab === "appointments" &&
            (appointments?.length ? (
              <ul className="grid">
                {appointments.map((a) => (
                  <li key={a.id} className="flex flex-wrap items-center gap-3 border-t border-line py-3 first:border-t-0">
                    <span className="w-44 text-sm font-semibold text-ink">{fmtDateTime(a.start_at)}</span>
                    <span className="flex min-w-0 flex-1 items-center gap-2 text-sm text-ink-soft">
                      <Stethoscope className="h-4 w-4 shrink-0 text-ink-faint" />
                      <span className="truncate">
                        {doctorName(a.doctor?.full_name)} · {a.reason}
                      </span>
                    </span>
                    <AppointmentBadge status={a.status} />
                    <Button size="sm" variant="ghost" onClick={() => setSelected(a)}>
                      Details
                    </Button>
                  </li>
                ))}
              </ul>
            ) : (
              <EmptyState icon={CalendarPlus} title="No appointments" action={<Button onClick={() => openBooking({ patient })}>Book one</Button>} />
            ))}

          {tab === "medications" && (
            <div>
              <p className="mb-3 flex items-center gap-2 text-sm text-ink-soft">
                <Pill className="h-4 w-4" /> Everything prescribed across all visits, in the order it was first prescribed.
              </p>
              <MedicationChips items={patient.all_medications ?? []} />
            </div>
          )}

          {tab === "documents" &&
            (documents.length ? (
              <div className="grid grid-cols-2 gap-4 sm:grid-cols-4 lg:grid-cols-6">
                {documents.map((d) => (
                  <button key={d.id} type="button" onClick={() => setLightbox(d)} className="group text-left">
                    <AuthImage
                      src={`/documents/${d.id}/file`}
                      alt={d.original_filename}
                      className="aspect-[3/4] w-full rounded-[14px] object-cover ring-1 ring-line transition-shadow group-hover:ring-2 group-hover:ring-brand-600"
                    />
                    <p className="mt-1.5 truncate text-[13px] font-medium text-ink">{d.original_filename}</p>
                    <p className="text-xs text-ink-faint">{fmtDate(d.visit.visit_date)}</p>
                  </button>
                ))}
              </div>
            ) : (
              <EmptyState icon={FileText} title="No documents on file" />
            ))}
        </div>
      </Card>

      {consulting && <ConsultationModal patient={patient} onClose={() => setConsulting(false)} />}
      {editing && <PatientFormModal patient={patient} onClose={() => setEditing(false)} onDeleted={() => navigate("/patients", { replace: true })} />}
      {selected && <AppointmentDrawer appointmentId={selected.id} initial={selected} onClose={() => setSelected(null)} />}
      {lightbox && <Lightbox doc={lightbox} onClose={() => setLightbox(null)} />}
    </div>
  );
}
