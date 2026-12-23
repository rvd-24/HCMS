import clsx from "clsx";
import { format } from "date-fns";
import { Bell, CalendarDays, LogOut, Menu, Moon, PanelLeft, Search, Settings, Sun } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { Link, NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";
import { LogoMark } from "@/components/brand";
import { Avatar, CountBadge } from "@/components/ui/primitives";
import { useAuth } from "@/lib/auth";
import { useInbox, useMessagingSummary, useSystemStatus } from "@/lib/queries";
import { useTheme } from "@/lib/theme";
import { NAV, type NavItem } from "./navigation";
import { TopbarSlotContext } from "./TopbarSlot";

type PanelState = "full" | "mini";
const PANEL_KEY = "prescript-side-panel";

/** The side panel stays folded or open between visits, per browser. */
function useSidePanel() {
  const [panel, setPanel] = useState<PanelState>(() => {
    try {
      return localStorage.getItem(PANEL_KEY) === "mini" ? "mini" : "full";
    } catch {
      return "full";
    }
  });
  const toggle = () => {
    const next = panel === "mini" ? "full" : "mini";
    try {
      localStorage.setItem(PANEL_KEY, next);
    } catch {
      /* kept for this visit only */
    }
    setPanel(next);
  };
  return { panel, toggle };
}

function SideLink({ item, count = 0, onNavigate }: { item: NavItem; count?: number; onNavigate: () => void }) {
  return (
    <NavLink
      to={item.to}
      onClick={onNavigate}
      data-tip={item.label}
      data-tip-mini
      className={({ isActive }) =>
        clsx(
          "relative flex min-h-11 items-center gap-3 rounded-xl px-3 font-medium transition-colors",
          isActive ? "bg-brand-50 font-semibold text-brand-700" : "text-ink-soft hover:bg-sunk hover:text-ink",
        )
      }
    >
      <item.icon className="h-5 w-5 shrink-0" strokeWidth={1.9} />
      <span className="flex-1 truncate">{item.label}</span>
      {count > 0 && (
        <>
          <i aria-hidden className="ps-dot absolute left-[27px] top-2.5 hidden h-2 w-2 rounded-full bg-danger ring-2 ring-surface" />
          <CountBadge tone="warn">
            {count}
            <em className="sr-only"> waiting for a reply</em>
          </CountBadge>
        </>
      )}
    </NavLink>
  );
}

function Sidebar({ open, onNavigate, panel, onTogglePanel }: { open: boolean; onNavigate: () => void; panel: PanelState; onTogglePanel: () => void }) {
  const { logout } = useAuth();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const { data: clinic } = useSystemStatus();
  const { data: messages } = useMessagingSummary();
  const clinicName = clinic?.clinic_name ?? "";
  const foldHint = panel === "mini" ? "Expand side panel" : "Collapse side panel";

  return (
    <aside
      id="side"
      aria-label="Doctor workspace"
      className={clsx(
        "flex min-w-0 flex-col gap-1.5 overflow-y-auto overflow-x-hidden bg-surface px-3 pb-3 pt-[18px] shadow-card",
        // Desktop: sticky rail. Below lg: off-canvas drawer.
        "fixed inset-y-0 left-0 z-40 w-[min(300px,86vw)] rounded-r-3xl transition-transform duration-[250ms] ease-[cubic-bezier(.16,1,.3,1)]",
        "lg:sticky lg:top-3 lg:z-auto lg:h-[calc(100vh-24px)] lg:w-auto lg:translate-x-0 lg:self-start lg:rounded-3xl",
        open ? "translate-x-0" : "-translate-x-[105%]",
      )}
    >
      <div className="ps-brand">
        <Link to="/appointments" className="flex items-center gap-2.5 px-2.5 pb-3.5 pt-1 font-display text-xl font-bold tracking-[-0.01em] text-ink">
          <LogoMark className="h-[30px] w-[30px]" />
          <span>Prescript</span>
        </Link>
        <button type="button" className="ps-fold" onClick={onTogglePanel} aria-label={foldHint} data-tip={foldHint} aria-expanded={panel === "full"} aria-controls="side">
          <PanelLeft className="h-5 w-5" strokeWidth={1.9} />
        </button>
      </div>
      <nav aria-label="Main">
        <div className="mt-2.5 grid gap-0.5">
          {NAV.map((item) => (
            <SideLink key={item.to} item={item} count={item.to === "/messages" ? messages?.unread : 0} onNavigate={onNavigate} />
          ))}
        </div>
      </nav>
      <div className="mt-auto grid min-w-0 grid-cols-[minmax(0,1fr)] gap-2.5 pt-4">
        <nav aria-label="Settings">
          <SideLink item={{ to: "/settings", label: "Settings", icon: Settings }} onNavigate={onNavigate} />
        </nav>
        <div className={clsx("ps-clinic flex min-w-0 items-center gap-1 rounded-[14px] py-2 pl-2.5 pr-1.5", pathname === "/clinic" ? "bg-brand-50" : "bg-sunk")}>
          <Link
            to="/clinic"
            onClick={onNavigate}
            aria-label={`Open clinic profile, ${clinicName}`}
            aria-current={pathname === "/clinic" ? "page" : undefined}
            data-tip="Open clinic profile"
            data-tip-mini
            className="flex min-h-11 min-w-0 flex-1 items-center gap-2.5"
          >
            <Avatar name={clinicName} size="sm" color="rgb(var(--av-1))" />
            <span className="min-w-0 flex-1">
              <strong className="block text-sm font-semibold leading-tight text-ink">{clinicName}</strong>
            </span>
          </Link>
          <button
            type="button"
            onClick={() => (logout(), navigate("/welcome"))}
            aria-label="Sign out"
            data-tip="Sign out"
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

function PatientSearch({ focusOnMount }: { focusOnMount: React.MutableRefObject<boolean> }) {
  const navigate = useNavigate();
  const [search, setSearch] = useState("");
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (focusOnMount.current) input.current?.focus();
    focusOnMount.current = false;
  }, [focusOnMount]);

  return (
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
        ref={input}
        type="search"
        value={search}
        onChange={(e) => setSearch(e.target.value)}
        placeholder="Search patients by name or ID"
        className="min-h-11 min-w-0 flex-1 border-0 bg-transparent text-[15px] text-ink outline-none placeholder:text-ink-faint focus:outline-none focus-visible:outline-none"
      />
      <kbd className="hidden rounded-md border border-line bg-sunk px-1.5 py-0.5 text-[11.5px] font-semibold text-ink-faint lg:block">Ctrl K</kbd>
    </form>
  );
}

interface TopbarProps {
  onMenu: () => void;
  menuOpen: boolean;
  theme: "light" | "dark";
  onToggleTheme: () => void;
  slotRef: (el: HTMLElement | null) => void;
  slotFilled: boolean;
}

function Topbar({ onMenu, menuOpen, theme, onToggleTheme, slotRef, slotFilled }: TopbarProps) {
  const navigate = useNavigate();
  const { data: inbox } = useInbox();
  const pending = inbox?.filter((d) => d.status === "extracted" || d.status === "failed").length ?? 0;
  const focusSearch = useRef(false);

  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey) || e.key.toLowerCase() !== "k") return;
      e.preventDefault();
      const box = document.getElementById("global-search");
      if (box) return box.focus();
      // This page uses the top bar for its own controls: search from Patients instead.
      focusSearch.current = true;
      navigate("/patients");
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [navigate]);

  return (
    <header className="flex min-h-14 items-center gap-2.5">
      <button type="button" onClick={onMenu} className={clsx(iconBtn, "lg:hidden")} aria-label="Open navigation" aria-expanded={menuOpen} aria-controls="side">
        <Menu className="h-5 w-5" />
      </button>
      <div ref={slotRef} className="contents" />
      {!slotFilled && <PatientSearch focusOnMount={focusSearch} />}
      <div className="ml-auto flex items-center gap-2">
        <Link
          to="/prescriptions"
          className={clsx(iconBtn, "hidden sm:inline-grid")}
          aria-label={pending ? `Prescriptions awaiting review, ${pending} new` : "Prescriptions awaiting review"}
          data-tip="Prescriptions awaiting review"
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
      </div>
    </header>
  );
}

export function AppLayout() {
  const [menuOpen, setMenuOpen] = useState(false);
  const [slotEl, setSlotEl] = useState<HTMLElement | null>(null);
  const [slotFilled, setSlotFilled] = useState(false);
  const slot = useMemo(() => ({ el: slotEl, setFilled: setSlotFilled }), [slotEl]);
  const location = useLocation();
  const { theme, toggle } = useTheme();
  const { panel, toggle: togglePanel } = useSidePanel();
  useEffect(() => setMenuOpen(false), [location.pathname]);
  useEffect(() => {
    if (!menuOpen) return;
    const close = (e: KeyboardEvent) => e.key === "Escape" && setMenuOpen(false);
    window.addEventListener("keydown", close);
    return () => window.removeEventListener("keydown", close);
  }, [menuOpen]);

  return (
    <div className="ps-app" data-nav={panel}>
      <div className="ps-shell grid min-h-screen grid-cols-[minmax(0,1fr)] gap-4 px-3 py-2 lg:grid-cols-[244px_minmax(0,1fr)] lg:py-3">
        <a href="#main" className="absolute -top-16 left-3 z-50 rounded-[10px] bg-ink px-3.5 py-2.5 text-surface focus:top-3">
          Skip to content
        </a>
        <Sidebar open={menuOpen} onNavigate={() => setMenuOpen(false)} panel={panel} onTogglePanel={togglePanel} />
        {menuOpen && <div className="fixed inset-0 z-30 bg-[rgba(9,14,20,0.45)] lg:hidden" aria-hidden onClick={() => setMenuOpen(false)} />}
        <div className="flex min-w-0 flex-col gap-4">
          <Topbar onMenu={() => setMenuOpen(true)} menuOpen={menuOpen} theme={theme} onToggleTheme={toggle} slotRef={setSlotEl} slotFilled={slotFilled} />
          <main id="main" tabIndex={-1} className="min-w-0 flex-1 pb-6 outline-none">
            <TopbarSlotContext.Provider value={slot}>
              <Outlet />
            </TopbarSlotContext.Provider>
          </main>
        </div>
      </div>
    </div>
  );
}
