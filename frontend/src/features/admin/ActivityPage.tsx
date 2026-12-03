import { format, parseISO } from "date-fns";
import { History } from "lucide-react";
import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { Button, Card, EmptyState, PageHeader, PageLoader, Segmented } from "@/components/ui/primitives";
import { ActivityTimeline } from "@/features/dashboard/AdminDashboard";
import { fmtRelativeDay } from "@/lib/format";
import { useAudit } from "@/lib/queries";
import type { AuditEvent } from "@/lib/types";

type Filter = "all" | "bookings" | "uploads" | "edits";
// Which audit entities each filter shows.
const KINDS: Record<Exclude<Filter, "all">, string[]> = {
  bookings: ["appointment"],
  uploads: ["document"],
  edits: ["patient", "visit", "doctor", "user"],
};

export function ActivityPage() {
  const { data, isLoading } = useAudit(300);
  const [filter, setFilter] = useState<Filter>("all");
  const days = useMemo(() => {
    const groups: { day: string; events: AuditEvent[] }[] = [];
    for (const e of data ?? []) {
      if (filter !== "all" && !KINDS[filter].includes(e.entity_type)) continue;
      const day = format(parseISO(e.created_at), "yyyy-MM-dd");
      const last = groups[groups.length - 1];
      if (last?.day === day) last.events.push(e);
      else groups.push({ day, events: [e] });
    }
    return groups;
  }, [data, filter]);

  return (
    <>
      <PageHeader title="Activity" subtitle="Every booking, status change, upload and edit, with who did it and when" />
      <div className="mb-4">
        <Segmented
          label="Filter activity"
          value={filter}
          onChange={setFilter}
          options={[
            { value: "all", label: "Everything" },
            { value: "bookings", label: "Bookings" },
            { value: "uploads", label: "Uploads" },
            { value: "edits", label: "Edits" },
          ]}
        />
      </div>
      {isLoading ? (
        <PageLoader />
      ) : days.length ? (
        <div className="grid gap-4">
          {days.map((g) => (
            <Card key={g.day} className="p-[22px]">
              <h2 className="mb-3 flex items-baseline gap-2.5 font-display text-lg font-semibold text-ink">
                {fmtRelativeDay(`${g.day}T12:00:00`)}
                <small className="font-sans text-[13px] font-medium text-ink-faint">
                  {format(parseISO(g.day), "d MMM yyyy")} · {g.events.length} event{g.events.length === 1 ? "" : "s"}
                </small>
              </h2>
              <ActivityTimeline events={g.events} />
            </Card>
          ))}
        </div>
      ) : (
        <Card>
          <EmptyState
            icon={History}
            title={filter === "all" ? "No activity yet" : "Nothing of this kind yet"}
            description="Bookings, uploads and edits will be recorded here as soon as anyone makes one."
            action={
              <Link to="/appointments">
                <Button variant="secondary" size="sm">
                  Go to appointments
                </Button>
              </Link>
            }
          />
        </Card>
      )}
    </>
  );
}
