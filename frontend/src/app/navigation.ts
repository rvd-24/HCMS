// Single source for the side panel and for the admin pages linked from Settings.
// To add a screen: add a route in App.tsx and an entry here.
import { CalendarDays, FileScan, History, LayoutDashboard, MessageCircle, ShieldCheck, Stethoscope, Users, type LucideIcon } from "lucide-react";

export interface NavItem {
  to: string;
  label: string;
  icon: LucideIcon;
}

export const NAV: NavItem[] = [
  { to: "/appointments", label: "Schedule", icon: CalendarDays },
  { to: "/patients", label: "Patients", icon: Users },
  { to: "/messages", label: "Messages", icon: MessageCircle },
  { to: "/prescriptions", label: "Prescriptions", icon: FileScan },
];

/** Pages for running the clinic. Not in the side panel; Settings links to them. */
export const ADMIN_PAGES: (NavItem & { description: string })[] = [
  { to: "/dashboard", label: "Dashboard", icon: LayoutDashboard, description: "Today’s numbers, trends and who’s in" },
  { to: "/doctors", label: "Doctors", icon: Stethoscope, description: "All profiles, including inactive ones, and new logins" },
  { to: "/users", label: "Users & access", icon: ShieldCheck, description: "Who can log in to this clinic" },
  { to: "/activity", label: "Activity log", icon: History, description: "Who changed what, and when" },
];
