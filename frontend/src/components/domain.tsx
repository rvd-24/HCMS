import clsx from "clsx";
import { ImageOff, Search, type LucideIcon } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { fetchBlobUrl } from "@/lib/api";
import { APPOINTMENT_STATUS, DOCTOR_STATUS } from "@/lib/format";
import { usePatients } from "@/lib/queries";
import type { AppointmentStatus, DoctorStatus, PatientBrief } from "@/lib/types";
import { CountUp } from "./ui/motion";
import { Avatar, Badge, Card, IconBadge, Input, Spinner } from "./ui/primitives";

export function AppointmentBadge({ status }: { status: AppointmentStatus }) {
  const s = APPOINTMENT_STATUS[status];
  return (
    <Badge tone={s.tone} dot>
      {s.label}
    </Badge>
  );
}

export function DoctorStatusBadge({ status }: { status: DoctorStatus }) {
  const s = DOCTOR_STATUS[status];
  return <Badge tone={s.tone}>{s.label}</Badge>;
}

/** KPI tile: label + icon tile on top, big number, a line of context, optional extra below. */
export function StatCard({
  icon,
  label,
  value,
  hint,
  featured,
  onClick,
  chart,
  className,
}: {
  icon: LucideIcon;
  label: string;
  value: ReactNode;
  hint?: ReactNode;
  /** Pale green tile for the headline number. */
  featured?: boolean;
  onClick?: () => void;
  /** Bar / mini stats rendered under the number. */
  chart?: ReactNode;
  className?: string;
}) {
  return (
    <Card
      onClick={onClick}
      className={clsx(
        "flex flex-col gap-1.5 p-[22px]",
        featured && "!bg-brand-50 ring-1 ring-inset ring-brand-200",
        onClick && "cursor-pointer transition-shadow hover:ring-[1.5px] hover:ring-brand-200",
        className,
      )}
    >
      <div className="flex items-start justify-between gap-2">
        <span className="text-sm font-medium text-ink-soft">{label}</span>
        <IconBadge icon={icon} />
      </div>
      <div className="num text-[2.4rem] font-semibold leading-none tracking-[-0.02em] text-ink">{typeof value === "number" ? <CountUp value={value} /> : value}</div>
      {hint && <div className="mt-auto text-[13px] text-ink-soft">{hint}</div>}
      {chart && <div className="mt-1">{chart}</div>}
    </Card>
  );
}

export function Delta({ value }: { value: number; featured?: boolean }) {
  if (value === 0) return <span>Same as yesterday</span>;
  return (
    <span>
      <b className={clsx("font-semibold", value > 0 ? "text-brand-700" : "text-danger")}>
        {value > 0 ? "+" : ""}
        {value}
      </b>{" "}
      from yesterday
    </span>
  );
}

/** Images are behind auth, so they're fetched with the token and shown via an object URL. */
export function AuthImage({
  src,
  alt,
  className,
  style,
  onClick,
}: {
  src: string;
  alt: string;
  className?: string;
  style?: React.CSSProperties;
  onClick?: () => void;
}) {
  const [url, setUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let revoked = false;
    let objectUrl: string | null = null;
    setUrl(null);
    setFailed(false);
    fetchBlobUrl(src)
      .then((u) => {
        objectUrl = u;
        if (!revoked) setUrl(u);
      })
      .catch(() => setFailed(true));
    return () => {
      revoked = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [src]);
  if (failed)
    return (
      <div className={clsx("flex items-center justify-center bg-sunk text-ink-faint", className)}>
        <ImageOff className="h-5 w-5" />
      </div>
    );
  if (!url)
    return (
      <div className={clsx("flex items-center justify-center bg-sunk", className)}>
        <Spinner />
      </div>
    );
  return <img src={url} alt={alt} style={style} className={clsx(className, onClick && "cursor-zoom-in")} onClick={onClick} />;
}

/** Name (optionally a link) with a small grey line under it; avatar optional. */
export function PersonCell({ name, sub, href, avatar = true }: { name: string; sub?: ReactNode; href?: string; avatar?: boolean }) {
  const label = href ? (
    <Link to={href} className="block truncate font-semibold text-ink hover:underline">
      {name}
    </Link>
  ) : (
    <span className="block truncate font-semibold text-ink">{name}</span>
  );
  return (
    <span className="flex min-w-0 items-center gap-3">
      {avatar && <Avatar name={name} size="sm" />}
      <span className="min-w-0 leading-snug">
        {label}
        {sub && <span className="block truncate text-[13px] text-ink-faint">{sub}</span>}
      </span>
    </span>
  );
}

/** Typeahead over /patients (already scoped to the doctor's patients for doctor logins). */
export function PatientPicker({ value, onChange, autoFocus }: { value: PatientBrief | null; onChange: (p: PatientBrief | null) => void; autoFocus?: boolean }) {
  const [q, setQ] = useState("");
  const [open, setOpen] = useState(false);
  const { data, isFetching } = usePatients(q, 8);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const close = (e: MouseEvent) => box.current && !box.current.contains(e.target as Node) && setOpen(false);
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, []);

  if (value)
    return (
      <div className="flex h-11 items-center justify-between rounded-xl border-[1.5px] border-brand-200 bg-brand-50 px-3">
        <span className="flex min-w-0 items-center gap-2 text-sm">
          <Avatar name={value.full_name} size="sm" />
          <span className="truncate font-medium text-ink">{value.full_name}</span>
          {value.mrn && <span className="truncate text-xs text-ink-faint">{value.mrn}</span>}
        </span>
        <button type="button" className="text-xs font-medium text-brand-700 hover:underline" onClick={() => onChange(null)}>
          Change
        </button>
      </div>
    );

  return (
    <div ref={box} className="relative">
      <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-faint" />
      <Input
        autoFocus={autoFocus}
        className="pl-9"
        placeholder="Search by name, patient ID or phone"
        value={q}
        onFocus={() => setOpen(true)}
        onChange={(e) => {
          setQ(e.target.value);
          setOpen(true);
        }}
      />
      {open && (
        <div className="absolute z-20 mt-2 max-h-64 w-full animate-scale-in overflow-y-auto rounded-2xl border border-line bg-surface p-1.5 shadow-pop">
          {isFetching && !data && <div className="px-3 py-2 text-sm text-ink-faint">Searching…</div>}
          {data?.items.length === 0 && <div className="px-3 py-2 text-sm text-ink-faint">No matching patients</div>}
          {data?.items.map((p) => (
            <button
              type="button"
              key={p.id}
              onClick={() => {
                onChange(p);
                setOpen(false);
              }}
              className="flex w-full items-center gap-3 rounded-xl px-3 py-2 text-left hover:bg-sunk"
            >
              <Avatar name={p.full_name} size="sm" />
              <span className="min-w-0">
                <span className="block truncate text-sm font-medium text-ink">{p.full_name}</span>
                <span className="block truncate text-xs text-ink-faint">{p.mrn ?? "No patient ID"}</span>
              </span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

export function MedicationChips({ items, empty = "None recorded" }: { items: string[]; empty?: string }) {
  if (!items.length) return <span className="text-sm text-ink-faint">{empty}</span>;
  return (
    <div className="flex flex-wrap gap-1.5">
      {items.map((m) => (
        <span key={m} className="inline-flex items-center rounded-full bg-surface px-2.5 py-1 text-[13px] font-medium text-brand-700 ring-1 ring-inset ring-brand-200">
          {m}
        </span>
      ))}
    </div>
  );
}
