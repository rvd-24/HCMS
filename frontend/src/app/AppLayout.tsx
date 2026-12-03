import clsx from "clsx";
import { format } from "date-fns";
import { Bell, CalendarDays, LogOut, Menu, Moon, Search, Sun } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Link, NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";
import { LogoMark } from "@/components/brand";
import { Avatar, CountBadge } from "@/components/ui/primitives";
import { useAuth } from "@/lib/auth";
import { DOCTOR_STATUS } from "@/lib/format";
import { useDoctorDashboard, useInbox, useSetMyStatus } from "@/lib/queries";
import { useTheme } from "@/lib/theme";
import type { DoctorStatus } from "@/lib/types";
import { NAV, ROLE_LABEL, navLabel } from "./navigation";

function usePendingReview() {
  const { data: inbox } = useInbox();
  return inbox?.filter((d) => d.status === "extracted" || d.status === "failed").length ?? 0;
}

const displayName = (name: string, role: string) => (role === "doctor" ? `Dr. ${name}` : name);

function Sidebar({ open, onNavigate }: { open: boolean; onNavigate: () => void }) {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const pending = usePendingReview();
  if (!user) return null;

  return (
    <aside
      id="side"
      aria-label={user.role === "admin" ? "Hospital admin workspace" : "Doctor workspace"}
      className={clsx(
        "flex min-w-0 flex-col gap-1.5 overflow-y-auto overflow-x-hidden bg-surface px-3 pb-3 pt-[18px] shadow-card",
        // Desktop: sticky rail. Below lg: off-canvas drawer.
        "fixed inset-y-0 left-0 z-40 w-[min(300px,86vw)] rounded-r-3xl transition-transform duration-[250ms] ease-[cubic-bezier(.16,1,.3,1)]",
        "lg:sticky lg:top-3 lg:z-auto lg:h-[calc(100vh-24px)] lg:w-auto lg:translate-x-0 lg:self-start lg:rounded-3xl",
        open ? "translate-x-0" : "-translate-x-[105%]",
      )}
    >
      <Link to="/" className="flex items-center gap-2.5 px-2.5 pb-3.5 pt-1 font-display text-xl font-bold tracking-[-0.01em] text-ink">
        <LogoMark className="h-[30px] w-[30px]" />
        Prescript
      </Link>
      <nav aria-label="Main">
        {NAV.map((section) => {
          const items = section.items.filter((i) => i.roles.includes(user.role));
          if (!items.length) return null;
          return (
            <div key={section.title} className="mt-2.5 grid gap-0.5">
              <span className="px-3 pb-1.5 text-[11.5px] font-semibold uppercase tracking-[0.07em] text-ink-faint">{section.title}</span>
              {items.map((item) => {
                const count = item.badge === "pendingReview" ? pending : 0;
                return (
                  <NavLink
                    key={item.to}
                    to={item.to}
                    end={item.to === "/"}
                    onClick={onNavigate}
                    className={({ isActive }) =>
                      clsx(
                        "flex min-h-11 items-center gap-3 rounded-xl px-3 font-medium transition-colors",
                        isActive ? "bg-brand-50 font-semibold text-brand-700" : "text-ink-soft hover:bg-sunk hover:text-ink",
                      )
                    }
                  >
                    <item.icon className="h-5 w-5 shrink-0" strokeWidth={1.9} />
                    <span className="flex-1 truncate">{navLabel(item, user.role)}</span>
                    {count > 0 && <CountBadge>{count}</CountBadge>}
                  </NavLink>
                );
              })}
            </div>
          );
        })}
      </nav>
      <div className="mt-auto grid min-w-0 grid-cols-[minmax(0,1fr)] gap-2.5 pt-4">
        <div className="flex min-w-0 items-center gap-2.5 rounded-[14px] bg-sunk py-2 pl-2.5 pr-1.5">
          <Avatar name={user.full_name} size="sm" title={displayName(user.full_name, user.role)} />
          <span className="min-w-0 flex-1">
            <strong className="block truncate text-sm font-semibold leading-tight text-ink" title={displayName(user.full_name, user.role)}>{displayName(user.full_name, user.role)}</strong>
            <span className="block truncate text-[13px] text-ink-faint">{ROLE_LABEL[user.role]}</span>
          </span>
          <button
            type="button"
            onClick={() => (logout(), navigate("/login"))}
            aria-label="Sign out"
            title="Sign out"
            className="grid h-9 w-9 shrink-0 place-items-center rounded-[10px] text-ink-soft transition-colors hover:bg-surface hover:text-ink"
          >
            <LogOut className="h-[18px] w-[18px]" />
          </button>
        </div>
      </div>
    </aside>
  );
}

const iconBtn =
  "relative inline-grid h-11 w-11 shrink-0 place-items-center rounded-full bg-surface text-ink-soft shadow-card transition-colors hover:text-ink";

const STATUS_DOT: Record<DoctorStatus, string> = { available: "bg-brand-600", in_session: "bg-warn", off: "ring-[1.5px] ring-inset ring-ink-faint" };

function AvailabilitySelect() {
  const { data } = useDoctorDashboard();
  const setStatus = useSetMyStatus();
  const status = data?.doctor?.status;
  if (!status) return null;
  return (
    <label className="relative hidden sm:inline-flex">
      <span className="sr-only">Your availability</span>
      <span className={clsx("pointer-events-none absolute left-3.5 top-1/2 h-2 w-2 -translate-y-1/2 rounded-full", STATUS_DOT[status])} />
      <select
        value={status}
        onChange={(e) => setStatus.mutate(e.target.value as DoctorStatus)}
        className="min-h-11 cursor-pointer rounded-full border-0 bg-surface pl-[30px] pr-[34px] text-sm font-semibold text-ink shadow-card focus:outline-none"
      >
        {(Object.keys(DOCTOR_STATUS) as DoctorStatus[]).map((s) => (
          <option key={s} value={s}>
            {DOCTOR_STATUS[s].label}
          </option>
        ))}
      </select>
    </label>
  );
}

function Topbar({ onMenu, menuOpen, theme, onToggleTheme }: { onMenu: () => void; menuOpen: boolean; theme: "light" | "dark"; onToggleTheme: () => void }) {
  const { user } = useAuth();
  const navigate = useNavigate();
  const pending = usePendingReview();
  const [search, setSearch] = useState("");
  const searchRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        searchRef.current?.focus();
      }
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, []);
  if (!user) return null;

  return (
    <header className="flex min-h-14 items-center gap-2.5">
      <button type="button" onClick={onMenu} className={clsx(iconBtn, "lg:hidden")} aria-label="Open navigation" aria-expanded={menuOpen} aria-controls="side">
        <Menu className="h-5 w-5" />
      </button>
      <form
        role="search"
        className="flex min-h-[46px] min-w-0 flex-1 items-center gap-2.5 rounded-full bg-surface pl-4 pr-2 shadow-card focus-within:ring-2 focus-within:ring-brand-600 lg:max-w-[440px]"
        onSubmit={(e) => {
          e.preventDefault();
          navigate(`/patients?q=${encodeURIComponent(search)}`);
        }}
      >
        <Search className="h-5 w-5 shrink-0 text-ink-faint" />
        <label className="sr-only" htmlFor="global-search">
          Search patients
        </label>
        <input
          id="global-search"
          ref={searchRef}
          type="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search patients by name or ID"
          className="min-h-11 min-w-0 flex-1 border-0 bg-transparent text-[15px] text-ink outline-none placeholder:text-ink-faint focus:outline-none focus-visible:outline-none"
        />
        <kbd className="hidden rounded-md border border-line bg-sunk px-1.5 py-0.5 text-[11.5px] font-semibold text-ink-faint lg:block">Ctrl K</kbd>
      </form>
      <div className="ml-auto flex items-center gap-2">
        {user.role === "doctor" && <AvailabilitySelect />}
        <Link
          to="/prescriptions"
          className={clsx(iconBtn, "hidden sm:inline-grid")}
          aria-label={pending ? `Prescriptions awaiting review, ${pending} new` : "Prescriptions awaiting review"}
          title="Prescriptions awaiting review"
        >
          <Bell className="h-5 w-5" />
          {pending > 0 && <span className="absolute right-[11px] top-2.5 h-2 w-2 rounded-full bg-danger ring-2 ring-surface" />}
        </Link>
        <span className="hidden min-h-11 items-center gap-2 whitespace-nowrap rounded-full bg-surface px-3.5 text-sm font-medium text-ink shadow-card min-[1100px]:inline-flex">
          <CalendarDays className="h-[18px] w-[18px] text-ink-soft" />
          {format(new Date(), "EEE, d MMM yyyy")}
        </span>
        <button type="button" onClick={onToggleTheme} className={iconBtn} aria-label={theme === "dark" ? "Switch to light theme" : "Switch to dark theme"}>
          {theme === "dark" ? <Sun className="h-5 w-5" /> : <Moon className="h-5 w-5" />}
        </button>
        <span title={displayName(user.full_name, user.role)}>
          <Avatar name={user.full_name} title={displayName(user.full_name, user.role)} />
        </span>
      </div>
    </header>
  );
}

export function AppLayout() {
  const [menuOpen, setMenuOpen] = useState(false);
  const location = useLocation();
  const { theme, toggle } = useTheme();
  useEffect(() => setMenuOpen(false), [location.pathname]);
  useEffect(() => {
    if (!menuOpen) return;
    const close = (e: KeyboardEvent) => e.key === "Escape" && setMenuOpen(false);
    window.addEventListener("keydown", close);
    return () => window.removeEventListener("keydown", close);
  }, [menuOpen]);

  return (
    <div className="grid min-h-screen grid-cols-[minmax(0,1fr)] gap-4 px-3 py-2 lg:grid-cols-[244px_minmax(0,1fr)] lg:py-3">
      <a
        href="#main"
        className="absolute -top-16 left-3 z-50 rounded-[10px] bg-ink px-3.5 py-2.5 text-surface focus:top-3"
      >
        Skip to content
      </a>
      <Sidebar open={menuOpen} onNavigate={() => setMenuOpen(false)} />
      {menuOpen && <div className="fixed inset-0 z-30 bg-[rgba(9,14,20,0.45)] lg:hidden" aria-hidden onClick={() => setMenuOpen(false)} />}
      <div className="flex min-w-0 flex-col gap-4">
        <Topbar onMenu={() => setMenuOpen(true)} menuOpen={menuOpen} theme={theme} onToggleTheme={toggle} />
        <main id="main" tabIndex={-1} className="min-w-0 flex-1 pb-6 outline-none">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
