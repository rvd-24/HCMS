// The frame around logging in and registering: the product picture on the left, the form on the right.
import { ArrowLeft, CalendarCheck2, FileScan, HeartPulse, Users } from "lucide-react";
import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { BodyFigure } from "@/components/BodyFigure";
import { Logo } from "@/components/brand";
import { EcgLine } from "@/components/viz";

export function AuthShell({ children }: { children: ReactNode }) {
  return (
    <div className="app-backdrop relative grid min-h-screen gap-3 p-3 lg:grid-cols-[1.1fr_1fr]">
      <section className="relative hidden overflow-hidden rounded-[2.5rem] bg-gradient-to-br from-brand-950 via-brand-800 to-brand-600 p-10 text-white lg:flex lg:flex-col">
        <div className="pointer-events-none absolute -left-24 -top-24 h-96 w-96 animate-blob rounded-full bg-lime-300/20 blur-3xl" />
        <div className="pointer-events-none absolute -bottom-32 -right-20 h-[28rem] w-[28rem] animate-blob rounded-full bg-sky-300/20 blur-3xl [animation-delay:-7s]" />
        <div className="dot-grid pointer-events-none absolute inset-0 opacity-30 [mask-image:radial-gradient(ellipse_at_center,black_30%,transparent_75%)]" />

        <Link to="/welcome" className="relative">
          <Logo light />
        </Link>

        {/* scan stage */}
        <div className="relative mx-auto my-6 flex w-full max-w-lg flex-1 items-center justify-center">
          <div className="absolute h-[22rem] w-[22rem] animate-spin-slow rounded-full border border-dashed border-white/20" />
          <div className="absolute h-64 w-64 rounded-full bg-brand-400/30 blur-3xl" />
          <BodyFigure className="relative h-[min(52vh,440px)] drop-shadow-[0_30px_40px_rgba(0,0,0,0.35)]" />

          <div className="glass-dark absolute left-0 top-[12%] w-52 animate-float rounded-3xl p-4 shadow-pop">
            <p className="flex items-center gap-2 text-xs text-white/70">
              <FileScan className="h-3.5 w-3.5" /> Prescription read
            </p>
            <p className="mt-1 font-display text-lg font-semibold">4 fields extracted</p>
            <div className="mt-2 flex gap-1">
              {[1, 2, 3, 4].map((i) => (
                <span key={i} className="h-1.5 flex-1 origin-left animate-grow-x rounded-full bg-lime-300" style={{ animationDelay: `${0.4 + i * 0.25}s` }} />
              ))}
            </div>
          </div>
          <div className="glass-dark absolute right-0 top-[38%] w-56 animate-float rounded-3xl p-4 shadow-pop [animation-delay:-2s]">
            <p className="flex items-center gap-2 text-xs text-white/70">
              <HeartPulse className="h-3.5 w-3.5 animate-beat" /> Clinic pulse
            </p>
            <EcgLine className="mt-2 h-10 w-full text-lime-300" beats={3} />
          </div>
          <div className="absolute bottom-[6%] left-[4%] flex w-[17rem] animate-float items-center gap-3 rounded-3xl bg-white p-3.5 text-ink shadow-pop [animation-delay:-4s]">
            <span className="flex h-12 w-11 flex-col items-center justify-center rounded-2xl bg-brand-50">
              <span className="text-[9px] font-bold text-coral-500">THU</span>
              <span className="num text-lg font-semibold leading-none">24</span>
            </span>
            <div className="min-w-0">
              <p className="text-xs text-ink-faint">Follow-up booked</p>
              <p className="truncate text-sm font-semibold">10:30 AM · invite sent</p>
            </div>
            <CalendarCheck2 className="ml-auto h-5 w-5 shrink-0 text-brand-500" />
          </div>
        </div>

        <div className="relative max-w-md">
          <h1 className="font-display text-4xl font-medium leading-[1.05] tracking-tight">Prescriptions in. Follow-ups booked. Everyone informed.</h1>
          <ul className="mt-6 flex flex-wrap gap-2 text-sm">
            {[
              [FileScan, "AI extraction + human review"],
              [CalendarCheck2, "Invites & reminders"],
              [Users, "One continuous history"],
            ].map(([Icon, text]) => {
              const I = Icon as typeof FileScan;
              return (
                <li key={text as string} className="glass-dark flex items-center gap-2 rounded-full px-3.5 py-2">
                  <I className="h-4 w-4 text-lime-300" />
                  {text as string}
                </li>
              );
            })}
          </ul>
        </div>
      </section>

      <section className="relative flex items-center justify-center rounded-[2.5rem] px-4 py-16 sm:px-8">
        <Link
          to="/welcome"
          className="absolute left-4 top-4 inline-flex items-center gap-1.5 rounded-full bg-white/80 px-4 py-2 text-sm font-medium text-ink-soft shadow-card transition-colors hover:text-ink sm:left-6 sm:top-6"
        >
          <ArrowLeft className="h-4 w-4" /> Home
        </Link>
        <div className="w-full max-w-md animate-fade-up">
          <div className="mb-8 lg:hidden">
            <Logo />
          </div>
          {children}
        </div>
      </section>
    </div>
  );
}
