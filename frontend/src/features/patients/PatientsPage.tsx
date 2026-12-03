import { CalendarClock, Search, UserPlus, Users } from "lucide-react";
import { useEffect, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { PersonCell } from "@/components/domain";
import { Avatar, Button, Card, EmptyState, PageHeader, PageLoader, Segmented } from "@/components/ui/primitives";
import { useAuth } from "@/lib/auth";
import { age, doctorName, fmtDate, fmtDateTime } from "@/lib/format";
import { usePatients } from "@/lib/queries";
import type { Patient } from "@/lib/types";
import { PatientFormModal } from "./PatientFormModal";

const PAGE = 24;

const SEX: Record<string, string> = { M: "Male", F: "Female" };
const sexLabel = (sex: string | null) => (sex ? (SEX[sex.toUpperCase()] ?? sex) : null);

function PatientCard({ p }: { p: Patient }) {
  const years = age(p.date_of_birth);
  return (
    <Link
      to={`/patients/${p.id}`}
      className="flex flex-col gap-3.5 rounded-3xl bg-surface p-5 text-ink shadow-card transition-shadow hover:ring-[1.5px] hover:ring-brand-200"
    >
      <span className="flex min-w-0 items-center gap-3">
        <Avatar name={p.full_name} />
        <span className="min-w-0 leading-snug">
          <strong className="block truncate font-semibold">{p.full_name}</strong>
          <small className="block truncate text-[13px] text-ink-faint">{[p.mrn ?? "No patient ID", sexLabel(p.sex)].filter(Boolean).join(" · ")}</small>
        </span>
      </span>
      <dl className="grid grid-cols-3 gap-2">
        {[
          ["Age", years ?? "—"],
          ["Visits", p.visit_count ?? 0],
          ["Last visit", p.last_visit_date ? fmtDate(p.last_visit_date, "d MMM") : "—"],
        ].map(([label, value]) => (
          <div key={label as string} className="rounded-xl bg-sunk px-2.5 py-2">
            <dt className="text-xs text-ink-faint">{label}</dt>
            <dd className="truncate font-display text-[17px] font-semibold">{value}</dd>
          </div>
        ))}
      </dl>
      <p className="flex items-start gap-2 border-t border-line pt-3 text-[13px] text-ink-soft">
        <CalendarClock className="mt-0.5 h-4 w-4 shrink-0 text-brand-700" />
        {p.next_appointment ? (
          <span className="min-w-0">
            Next: <b className="font-semibold text-ink">{fmtDateTime(p.next_appointment.start_at)} · {doctorName(p.next_appointment.doctor?.full_name)}</b>
          </span>
        ) : (
          <span>No upcoming appointment</span>
        )}
      </p>
    </Link>
  );
}

export function PatientsPage() {
  const { isAdmin } = useAuth();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const [q, setQ] = useState(params.get("q") ?? "");
  const [debounced, setDebounced] = useState(q);
  const [page, setPage] = useState(0);
  const [adding, setAdding] = useState(false);
  const [layout, setLayout] = useState<"grid" | "table">(() => {
    try {
      return localStorage.getItem("prescript.patients.layout") === "table" ? "table" : "grid";
    } catch {
      return "grid";
    }
  });
  const switchLayout = (v: "grid" | "table") => {
    setLayout(v);
    try {
      localStorage.setItem("prescript.patients.layout", v);
    } catch {
      /* ignore */
    }
  };

  useEffect(() => setQ(params.get("q") ?? ""), [params]);
  useEffect(() => {
    const t = setTimeout(() => {
      setDebounced(q);
      setPage(0);
    }, 250);
    return () => clearTimeout(t);
  }, [q]);

  const { data, isLoading } = usePatients(debounced, PAGE, page * PAGE);

  return (
    <>
      <PageHeader
        title={isAdmin ? "Patients" : "My patients"}
        subtitle={`${data ? `${data.total} on record · ` : ""}${isAdmin ? "Everyone registered at the clinic" : "Patients you've treated or have booked"}`}
        actions={
          isAdmin && (
            <Button icon={UserPlus} onClick={() => setAdding(true)}>
              Add patient
            </Button>
          )
        }
      />
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2.5">
        <label className="flex min-h-[46px] w-full max-w-[460px] flex-1 items-center gap-2.5 rounded-xl border-[1.5px] border-field bg-surface px-3 focus-within:border-brand-600 focus-within:ring-[3px] focus-within:ring-brand-600/20">
          <Search className="h-5 w-5 shrink-0 text-ink-faint" />
          <span className="sr-only">Find a patient</span>
          <input
            type="search"
            className="min-h-[42px] min-w-0 flex-1 border-0 bg-transparent text-[15px] text-ink outline-none placeholder:text-ink-faint focus:outline-none focus-visible:outline-none"
            placeholder="Name, patient ID, phone or email"
            value={q}
            onChange={(e) => {
              setQ(e.target.value);
              setParams(e.target.value ? { q: e.target.value } : {}, { replace: true });
            }}
          />
        </label>
        <Segmented
          label="Layout"
          value={layout}
          onChange={switchLayout}
          options={[
            { value: "grid", label: "Cards" },
            { value: "table", label: "Table" },
          ]}
        />
      </div>
      <div className={layout === "table" ? "rounded-3xl bg-surface shadow-card" : ""}>
        {isLoading ? (
          <PageLoader />
        ) : data?.items.length ? (
          <>
            {layout === "grid" ? (
              <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
                {data.items.map((p) => (
                  <PatientCard key={p.id} p={p} />
                ))}
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="table-base min-w-[640px]">
                  <caption className="sr-only">Patients</caption>
                  <thead>
                    <tr>
                      <th>Patient</th>
                      <th>Age · sex</th>
                      <th>Visits</th>
                      <th>Last visit</th>
                      <th>Next appointment</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.items.map((p) => (
                      <tr key={p.id}>
                        <td>
                          <PersonCell name={p.full_name} sub={p.mrn ?? "No patient ID"} href={`/patients/${p.id}`} avatar={false} />
                        </td>
                        <td className="whitespace-nowrap">{[age(p.date_of_birth) ?? "—", sexLabel(p.sex)].filter(Boolean).join(" · ")}</td>
                        <td className="tabular-nums">{p.visit_count ?? 0}</td>
                        <td className="whitespace-nowrap">{p.last_visit_date ? fmtDate(p.last_visit_date, "d MMM") : "—"}</td>
                        <td>
                          {p.next_appointment ? (
                            `${fmtDateTime(p.next_appointment.start_at)} · ${doctorName(p.next_appointment.doctor?.full_name)}`
                          ) : (
                            <span className="text-ink-faint">—</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            {data.total > PAGE && (
              <div
                className={
                  layout === "table"
                    ? "flex items-center justify-between border-t border-line px-6 py-3 text-sm text-ink-soft"
                    : "mt-4 flex items-center justify-between rounded-full bg-surface px-6 py-2.5 text-sm text-ink-soft shadow-card"
                }
              >
                <span>
                  {page * PAGE + 1}–{Math.min((page + 1) * PAGE, data.total)} of {data.total}
                </span>
                <div className="flex gap-2">
                  <Button size="sm" variant="secondary" disabled={page === 0} onClick={() => setPage((p) => p - 1)}>
                    Prev
                  </Button>
                  <Button size="sm" variant="secondary" disabled={(page + 1) * PAGE >= data.total} onClick={() => setPage((p) => p + 1)}>
                    Next
                  </Button>
                </div>
              </div>
            )}
          </>
        ) : (
          <Card>
            <EmptyState
              icon={Users}
              title={debounced ? "No patients match" : "No patients yet"}
              description={debounced ? "Try a different name or ID." : "Patients are created automatically when a prescription is confirmed."}
            />
          </Card>
        )}
      </div>
      {adding && <PatientFormModal onClose={() => setAdding(false)} onSaved={(p) => navigate(`/patients/${p.id}`)} />}
    </>
  );
}
