// Shared by the schedule's views: doctor colours, status looks, dates and free times.
import { addDays, format, parseISO } from "date-fns";
import { useMemo } from "react";
import { avatarIndex } from "@/components/ui/primitives";
import { useAuth } from "@/lib/auth";
import { APPOINTMENT_STATUS, doctorName, isActive, OPD_SESSIONS } from "@/lib/format";
import { useDoctors } from "@/lib/queries";
import type { Appointment, AppointmentStatus, DoctorBrief } from "@/lib/types";

/* ---------- Dates (yyyy-mm-dd strings and minutes since midnight) ---------- */
export const ymd = (d: Date) => format(d, "yyyy-MM-dd");
export const plusDays = (iso: string, n: number) => ymd(addDays(parseISO(iso), n));
export const fmtDay = (iso: string, pattern: string) => format(parseISO(iso), pattern);
export const dayOf = (a: Appointment) => a.start_at.slice(0, 10);
export const startMin = (a: Appointment) => {
  const d = parseISO(a.start_at);
  return d.getHours() * 60 + d.getMinutes();
};
export const lengthMin = (a: Appointment) => (parseISO(a.end_at).getTime() - parseISO(a.start_at).getTime()) / 60000;
export const hhmm = (minutes: number) => `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
export const clock = (minutes: number) => `${Math.floor(minutes / 60) % 12 || 12}:${String(minutes % 60).padStart(2, "0")} ${minutes < 720 ? "AM" : "PM"}`;
export const count = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;
export const when = (iso: string) => format(parseISO(iso), "EEE d MMM, h:mm a");

/** Holds a slot on the calendar (requests don't until approved; cancellations no longer do). */
export const onCalendar = (a: Appointment) => a.status !== "cancelled" && a.status !== "requested";

/* ---------- Statuses ---------- */
const FULL = "bg-current";
const HOLLOW = "ring-[1.5px] ring-inset ring-current";
export interface StatusLook {
  label: string;
  /** Pill background and text. */
  pill: string;
  /** Text colour alone, for a dot on another background. */
  text: string;
  dot: string;
}
const look = (status: AppointmentStatus, bg: string, text: string, dot = FULL): StatusLook => ({
  label: APPOINTMENT_STATUS[status].label,
  pill: `${bg} ${text}`,
  text,
  dot,
});
export const STATUS: Record<AppointmentStatus, StatusLook> = {
  requested: look("requested", "bg-warn-bg", "text-warn", HOLLOW),
  scheduled: look("scheduled", "bg-neutral", "text-ink-soft", HOLLOW),
  confirmed: look("confirmed", "bg-info-bg", "text-info"),
  checked_in: look("checked_in", "bg-warn-bg", "text-warn"),
  in_consultation: look("in_consultation", "bg-vio-bg", "text-vio"),
  completed: look("completed", "bg-brand-50", "text-brand-700"),
  no_show: look("no_show", "bg-danger-bg", "text-danger"),
  cancelled: look("cancelled", "bg-danger-bg", "text-danger"),
};
/** Statuses with a filter pill, in order. */
export const CALENDAR_STATUSES: AppointmentStatus[] = ["scheduled", "confirmed", "checked_in", "in_consultation", "completed", "no_show"];

/* ---------- Type of visit, from the reason on the booking ---------- */
export function visitType(a: Appointment): string {
  const reason = (a.reason ?? "").toLowerCase();
  if (reason.includes("consult")) return a.first_consultation ? "First-time consultation" : "Follow-up consultation";
  if (/follow[- ]?up/.test(reason)) return "Follow-up consultation";
  if (reason.includes("dressing")) return "Post-procedure";
  if (reason.includes("review")) return "Post-procedure follow-up";
  return "Procedure";
}

/* ---------- Doctors and their colours ---------- */
export interface ScheduleDoctor {
  /** "" for bookings with no doctor. */
  id: string;
  fullName: string;
  label: string;
  /** CSS variable holding the colour's RGB channels. */
  colorVar: string;
}
export const solid = (d: ScheduleDoctor) => `rgb(var(${d.colorVar}))`;
/** The doctor's colour at a strength that suits the theme (--tint, --tint-line, --tint-bar in index.css). */
export const tint = (d: ScheduleDoctor, strength: "--tint" | "--tint-line" | "--tint-bar" = "--tint") => `rgb(var(${d.colorVar}) / var(${strength}))`;

export const UNASSIGNED: ScheduleDoctor = { id: "", fullName: "Unassigned", label: "Unassigned", colorVar: "--ink-3" };

const NO_BOOKINGS: Appointment[] = [];

/** Doctors on this login's schedule, each with a colour. Two doctors only share one when there are more than five. */
export function useScheduleDoctors(appointments: Appointment[] = NO_BOOKINGS) {
  const { user, isAdmin } = useAuth();
  const { data } = useDoctors();
  return useMemo(() => {
    const own = user?.doctor;
    const people: DoctorBrief[] = isAdmin ? [...(data ?? [])] : own ? [own] : [];
    // Someone who has left still has bookings to show.
    for (const a of appointments) if (a.doctor && !people.some((p) => p.id === a.doctor!.id)) people.push(a.doctor);
    const used = new Set<number>();
    const doctors = people.map((p): ScheduleDoctor => {
      let i = avatarIndex(p.full_name);
      while (used.has(i) && used.size < 5) i = (i + 1) % 5;
      used.add(i);
      return { id: p.id, fullName: p.full_name, label: doctorName(p.full_name), colorVar: `--av-${i + 1}` };
    });
    const byId = new Map(doctors.map((d) => [d.id, d]));
    return { doctors, doctorOf: (a: Appointment) => (a.doctor && byId.get(a.doctor.id)) || UNASSIGNED };
  }, [user, isAdmin, data, appointments]);
}

/* ---------- Free times ---------- */
const HALF_HOURS = OPD_SESSIONS.flatMap((s) => Array.from({ length: (s.end - s.start) / 30 }, (_, i) => s.start + i * 30));

/** OPD half-hours on a day that are still ahead and don't overlap one of these bookings. */
export function freeTimes(day: string, length: number, booked: Appointment[]): number[] {
  const now = new Date();
  const today = ymd(now);
  const nowMin = now.getHours() * 60 + now.getMinutes();
  const busy = booked.filter((a) => isActive(a.status) && dayOf(a) === day);
  return HALF_HOURS.filter(
    (m) => (day > today || (day === today && m > nowMin)) && !busy.some((a) => startMin(a) < m + length && m < startMin(a) + lengthMin(a)),
  );
}
