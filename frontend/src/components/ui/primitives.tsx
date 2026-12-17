import clsx from "clsx";
import { AlertTriangle, CheckCircle2, Info, Loader2, type LucideIcon } from "lucide-react";
import { forwardRef, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode, type TextareaHTMLAttributes } from "react";
import { initials, type Tone } from "@/lib/format";

/* ---------- Button ---------- */
type Variant = "primary" | "secondary" | "ghost" | "danger" | "soft" | "dark";
type Size = "sm" | "md" | "lg";

// Design buttons: primary (green), secondary (= "ghost" in the design: outlined surface),
// ghost (= "quiet": text only), danger (outlined red), soft (pale green), dark (ink).
const VARIANTS: Record<Variant, string> = {
  primary: "bg-brand-600 text-on-brand shadow-btn hover:bg-brand-700 disabled:bg-brand-600/45 disabled:shadow-none",
  secondary: "bg-surface text-ink ring-1 ring-inset ring-line-2 hover:ring-[1.5px] hover:ring-field disabled:text-ink-faint",
  ghost: "text-ink-soft hover:bg-sunk hover:text-ink disabled:text-ink-faint",
  danger: "text-danger ring-1 ring-inset ring-danger-line hover:bg-danger-bg",
  soft: "bg-brand-50 text-brand-700 ring-1 ring-inset ring-brand-200 hover:bg-brand-100",
  dark: "bg-ink text-surface hover:bg-ink/90 disabled:bg-ink/40",
};

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant;
  size?: Size;
  icon?: LucideIcon;
  loading?: boolean;
}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { variant = "primary", size = "md", icon: Icon, loading, className, children, disabled, ...rest },
  ref,
) {
  return (
    <button
      ref={ref}
      disabled={disabled || loading}
      className={clsx(
        "inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-full font-semibold transition-[background,box-shadow,color] duration-150 disabled:cursor-not-allowed",
        size === "sm" ? "h-9 px-3 text-[13px]" : size === "lg" ? "h-12 px-6 text-[15px]" : "h-11 px-[18px] text-sm",
        VARIANTS[variant],
        className,
      )}
      {...rest}
    >
      {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : Icon ? <Icon className="h-4 w-4" /> : null}
      {children}
    </button>
  );
});

/* ---------- Card ---------- */
export function Card({ className, children, ...rest }: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div className={clsx("min-w-0 rounded-3xl bg-surface shadow-card", className)} {...rest}>
      {children}
    </div>
  );
}

export function CardHeader({
  icon: Icon,
  title,
  subtitle,
  actions,
  className,
}: {
  icon?: LucideIcon;
  title: ReactNode;
  subtitle?: ReactNode;
  actions?: ReactNode;
  className?: string;
}) {
  return (
    <div className={clsx("flex items-start justify-between gap-3 px-[22px] pb-4 pt-[22px]", className)}>
      <div className="flex min-w-0 items-start gap-3">
        {Icon && <IconBadge icon={Icon} />}
        <div className="min-w-0">
          <h2 className="truncate font-display text-xl font-semibold leading-tight text-ink">{title}</h2>
          {subtitle && <p className="mt-0.5 truncate text-[13px] text-ink-soft">{subtitle}</p>}
        </div>
      </div>
      {actions && <div className="flex shrink-0 items-center gap-2">{actions}</div>}
    </div>
  );
}

export function IconBadge({ icon: Icon, tone = "brand", className }: { icon: LucideIcon; tone?: "brand" | "white" | "coral" | "ink"; className?: string }) {
  return (
    <span
      className={clsx(
        "inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl",
        {
          brand: "bg-brand-50 text-brand-700",
          white: "bg-white/15 text-white ring-1 ring-inset ring-white/25",
          coral: "bg-danger-bg text-danger",
          ink: "bg-ink text-surface",
        }[tone],
        className,
      )}
    >
      <Icon className="h-[18px] w-[18px]" />
    </span>
  );
}

/* ---------- Badge (status pill) ---------- */
// Colour carries status only next to its text label. "slate" is the not-yet state
// (scheduled, off, not set up) and gets a hollow dot.
const TONES: Record<Tone, string> = {
  green: "bg-brand-50 text-brand-700",
  teal: "bg-brand-50 text-brand-700",
  amber: "bg-warn-bg text-warn",
  red: "bg-danger-bg text-danger",
  violet: "bg-vio-bg text-vio",
  slate: "bg-neutral text-ink-soft",
  gray: "bg-neutral text-ink-soft",
  blue: "bg-info-bg text-info",
};

export function Badge({ tone = "slate", children, dot = true, className }: { tone?: Tone; children: ReactNode; dot?: boolean; className?: string }) {
  return (
    <span className={clsx("inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-1.5 text-xs font-semibold leading-none", TONES[tone], className)}>
      {dot && <span className={clsx("h-[7px] w-[7px] shrink-0 rounded-full", tone === "slate" ? "ring-[1.5px] ring-inset ring-current" : "bg-current")} />}
      {children}
    </span>
  );
}

/** Small count pill (sidebar, card headers). */
export function CountBadge({ children, tone = "brand", className }: { children: ReactNode; tone?: "brand" | "soft" | "warn"; className?: string }) {
  return (
    <span
      className={clsx(
        "inline-grid h-[22px] min-w-6 place-items-center whitespace-nowrap rounded-full px-[7px] text-xs font-bold",
        { brand: "bg-brand-600 text-on-brand", soft: "bg-sunk text-ink-soft ring-1 ring-inset ring-line", warn: "bg-warn-bg text-warn ring-1 ring-inset ring-warn-line" }[tone],
        className,
      )}
    >
      {children}
    </span>
  );
}

/* ---------- Avatar ---------- */
const AVATAR_COLORS = ["bg-av-1", "bg-av-2", "bg-av-3", "bg-av-4", "bg-av-5"];

/** Which of the five avatar colours a name gets (0–4). */
export const avatarIndex = (name: string) => [...name].reduce((a, c) => a + c.charCodeAt(0), 0) % AVATAR_COLORS.length;
export const avatarTone = (name: string) => AVATAR_COLORS[avatarIndex(name)];

export function Avatar({ name, size = "md", className, color }: { name: string; size?: "sm" | "md" | "lg" | "xl"; className?: string; color?: string }) {
  const sizes = { sm: "h-[30px] w-[30px] text-[11px]", md: "h-9 w-9 text-xs", lg: "h-14 w-14 text-[17px]", xl: "h-20 w-20 text-2xl" };
  return (
    <span
      style={color ? { background: color } : undefined}
      className={clsx(
        "inline-flex shrink-0 items-center justify-center rounded-full font-display font-bold tracking-[0.02em] text-white",
        !color && avatarTone(name),
        sizes[size],
        className,
      )}
    >
      {initials(name)}
    </span>
  );
}

/* ---------- Form fields ---------- */
export function Field({
  label,
  hint,
  error,
  children,
  className,
}: {
  label: string;
  hint?: ReactNode;
  error?: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <label className={clsx("block", className)}>
      <span className="mb-1.5 block text-[13px] font-semibold text-ink">{label}</span>
      {children}
      {error ? (
        <span className="mt-1 block text-xs text-danger">{error}</span>
      ) : hint ? (
        <span className="mt-1 block text-xs text-ink-faint">{hint}</span>
      ) : null}
    </label>
  );
}

export const inputBase =
  "w-full rounded-xl border-[1.5px] border-field bg-surface px-3 text-[15px] text-ink transition-shadow placeholder:text-ink-faint focus:border-brand-600 focus:outline-none focus:ring-[3px] focus:ring-brand-600/20 disabled:bg-sunk";

export const Input = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement>>(function Input({ className, ...rest }, ref) {
  return <input ref={ref} className={clsx(inputBase, "h-11", className)} {...rest} />;
});

export const Textarea = forwardRef<HTMLTextAreaElement, TextareaHTMLAttributes<HTMLTextAreaElement>>(function Textarea({ className, ...rest }, ref) {
  return <textarea ref={ref} className={clsx(inputBase, "py-2.5 leading-relaxed", className)} {...rest} />;
});

export function Toggle({ checked, onChange, label, description }: { checked: boolean; onChange: (v: boolean) => void; label: string; description?: string }) {
  return (
    <label className="flex cursor-pointer items-start gap-3">
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        onClick={() => onChange(!checked)}
        className={clsx(
          "relative mt-0.5 h-6 w-11 shrink-0 rounded-full transition-colors duration-300",
          checked ? "bg-brand-600" : "bg-line-2",
        )}
      >
        <span className={clsx("absolute top-0.5 h-5 w-5 rounded-full bg-surface shadow transition-all duration-300", checked ? "left-[22px]" : "left-0.5")} />
      </button>
      <span>
        <span className="block text-sm font-semibold text-ink">{label}</span>
        {description && <span className="block text-xs text-ink-faint">{description}</span>}
      </span>
    </label>
  );
}

/* ---------- Feedback ---------- */
export function Spinner({ className }: { className?: string }) {
  return <Loader2 className={clsx("h-5 w-5 animate-spin text-brand-600", className)} />;
}

export function PageLoader({ label = "Loading" }: { label?: string }) {
  return (
    <div className="flex h-72 flex-col items-center justify-center gap-3" role="status">
      <Spinner className="h-6 w-6" />
      <span className="text-sm text-ink-soft">{label}</span>
    </div>
  );
}

export function EmptyState({ icon: Icon, title, description, action }: { icon: LucideIcon; title: string; description?: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center gap-2.5 px-4 py-10 text-center">
      <span className="mb-1 inline-flex h-14 w-14 items-center justify-center rounded-[18px] bg-brand-50 text-brand-700">
        <Icon className="h-6 w-6" />
      </span>
      <p className="font-display text-xl font-semibold text-ink">{title}</p>
      {description && <p className="max-w-[38ch] text-sm text-ink-soft">{description}</p>}
      {action && <div className="mt-2">{action}</div>}
    </div>
  );
}

type NoticeTone = "amber" | "red" | "brand" | "slate" | "info";
const NOTICE: Record<NoticeTone, { box: string; icon: string; Icon: LucideIcon }> = {
  amber: { box: "bg-warn-bg ring-warn-line", icon: "text-warn", Icon: AlertTriangle },
  red: { box: "bg-danger-bg ring-danger-line", icon: "text-danger", Icon: AlertTriangle },
  brand: { box: "bg-brand-50 ring-brand-200", icon: "text-brand-700", Icon: CheckCircle2 },
  slate: { box: "bg-sunk ring-line", icon: "text-ink-soft", Icon: Info },
  info: { box: "bg-info-bg ring-info-line", icon: "text-info", Icon: Info },
};

/** Inline note: tinted box, icon in the tone's colour, text in ink. */
export function Notice({ tone = "amber", children, icon }: { tone?: NoticeTone; children: ReactNode; icon?: LucideIcon }) {
  const t = NOTICE[tone];
  const Icon = icon ?? t.Icon;
  return (
    <div className={clsx("flex items-start gap-3 rounded-[18px] px-4 py-3.5 text-sm text-ink ring-1 ring-inset", t.box)}>
      <Icon className={clsx("mt-0.5 h-[18px] w-[18px] shrink-0", t.icon)} />
      <div className="min-w-0">{children}</div>
    </div>
  );
}

/** Collapsible server-side detail (env vars and the like), kept out of the main sentence. */
export function TechDetails({ summary = "Technical details", children }: { summary?: string; children: ReactNode }) {
  return (
    <details className="group mt-1.5 text-[13px] text-ink-soft">
      <summary className="inline-flex min-h-8 cursor-pointer list-none items-center gap-1.5 font-semibold [&::-webkit-details-marker]:hidden">
        <span className="h-1.5 w-1.5 -rotate-45 border-b-[1.8px] border-r-[1.8px] border-current transition-transform group-open:rotate-45" />
        {summary}
      </summary>
      <div className="leading-relaxed">{children}</div>
    </details>
  );
}

/** Inline code token for env var names, commands and file names. */
export function Code({ children }: { children: ReactNode }) {
  return <code className="break-all rounded-md border border-line bg-sunk px-1.5 py-px font-mono text-xs text-ink">{children}</code>;
}

/* ---------- Layout ---------- */
export function PageHeader({ title, subtitle, actions, eyebrow }: { title: ReactNode; subtitle?: ReactNode; actions?: ReactNode; eyebrow?: ReactNode }) {
  return (
    <div className="mb-4 flex flex-wrap items-end justify-between gap-4 px-1 pb-1 pt-2">
      <div className="min-w-0">
        {eyebrow && <p className="text-xs font-semibold uppercase tracking-[0.06em] text-brand-700">{eyebrow}</p>}
        <h1 className="mt-1 font-display text-[clamp(2rem,3.6vw,2.6rem)] font-medium leading-[1.05] tracking-[-0.025em] text-ink">{title}</h1>
        {subtitle && <p className="mt-1.5 text-ink-soft">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

const segWrap = "inline-flex flex-wrap gap-[3px] rounded-full bg-sunk p-[3px] ring-1 ring-inset ring-line";
const segBtn = (on: boolean) =>
  clsx(
    "inline-flex min-h-9 items-center gap-1.5 whitespace-nowrap rounded-full px-3.5 text-[13px] font-semibold transition-colors",
    on ? "bg-surface text-ink shadow-seg" : "text-ink-soft hover:text-ink",
  );

export function Segmented<T extends string>({
  value,
  onChange,
  options,
  label,
}: {
  value: T;
  onChange: (v: T) => void;
  options: { value: T; label: string; count?: number }[];
  label?: string;
}) {
  return (
    <div className={segWrap} role="group" aria-label={label}>
      {options.map((o) => (
        <button key={o.value} type="button" aria-pressed={value === o.value} onClick={() => onChange(o.value)} className={segBtn(value === o.value)}>
          {o.label}
          {o.count !== undefined && <span className="font-bold tabular-nums text-ink-faint">{o.count}</span>}
        </button>
      ))}
    </div>
  );
}

export function Tabs<T extends string>({ value, onChange, tabs, label }: { value: T; onChange: (v: T) => void; tabs: { value: T; label: string; count?: number }[]; label?: string }) {
  return (
    <div className={clsx(segWrap, "rounded-[18px]")} role="tablist" aria-label={label}>
      {tabs.map((t) => (
        <button key={t.value} type="button" role="tab" aria-selected={value === t.value} onClick={() => onChange(t.value)} className={segBtn(value === t.value)}>
          {t.label}
          {t.count !== undefined && <span className="font-bold tabular-nums text-ink-faint">{t.count}</span>}
        </button>
      ))}
    </div>
  );
}

export function KeyValue({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-ink-faint">{label}</dt>
      <dd className="mt-0.5 truncate text-sm font-semibold text-ink">{children || "—"}</dd>
    </div>
  );
}

/** Label / value rows separated by hairlines. */
export function KvList({ rows }: { rows: [label: string, value: ReactNode][] }) {
  return (
    <dl className="grid">
      {rows.map(([label, value]) => (
        <div key={label} className="grid items-center gap-3 border-t border-line py-3 first:border-t-0 sm:grid-cols-[minmax(120px,180px)_minmax(0,1fr)]">
          <dt className="text-sm text-ink-soft">{label}</dt>
          <dd className="break-words font-semibold text-ink">{value || "—"}</dd>
        </div>
      ))}
    </dl>
  );
}
