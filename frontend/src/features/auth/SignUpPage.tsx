// Registering a clinic: prove the email with Google, fill in the clinic, then set it up on Clinic Profile.
import { ArrowRight, Check } from "lucide-react";
import { useState } from "react";
import { Link, Navigate, useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { DropDown } from "@/components/ui/DropDown";
import { Button, Field, Input, Notice } from "@/components/ui/primitives";
import { localTimezone, slotOptions, timezoneOptions } from "@/features/clinic/options";
import { ApiError } from "@/lib/api";
import { useAuth, useAuthConfig } from "@/lib/auth";
import { AuthShell } from "./AuthShell";
import { GoogleButton } from "./GoogleButton";

type Step = "google" | "clinic";
const STEPS = ["Google account", "Clinic details"];
const TITLE = "font-display text-[44px] font-medium leading-none tracking-tight text-ink";

function Steps({ at }: { at: number }) {
  return (
    <ol aria-label="Registration steps" className="mb-8 flex flex-wrap items-center gap-x-[22px] gap-y-2">
      {STEPS.map((label, i) => (
        <li key={label} aria-current={i === at ? "step" : undefined} className={`flex items-center gap-2 text-[13px] font-semibold ${i <= at ? "text-ink" : "text-ink-faint"}`}>
          <span
            className={`grid h-6 w-6 place-items-center rounded-full text-xs ${
              i < at ? "bg-brand-600 text-on-brand" : i === at ? "bg-ink text-surface" : "bg-surface text-ink-faint ring-1 ring-inset ring-line-2"
            }`}
          >
            {i < at ? <Check className="h-3.5 w-3.5" aria-label="Done" /> : i + 1}
          </span>
          {label}
        </li>
      ))}
    </ol>
  );
}

export function SignUpPage() {
  const { user, checkRegistration, registerClinic } = useAuth();
  const { data: config, isError } = useAuthConfig();
  const navigate = useNavigate();
  const [step, setStep] = useState<Step>("google");
  const [credential, setCredential] = useState("");
  const [email, setEmail] = useState("");
  const [clinic, setClinic] = useState(() => ({ name: "", timezone: localTimezone(), default_slot_minutes: 30, doctor_name: "", specialty: "" }));
  const [zone] = useState(clinic.timezone);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // Also where a Google account that already has a login lands.
  if (user && step === "google") return <Navigate to="/" replace />;
  if (config && !config.registration) return <Navigate to="/login" replace />;

  const attempt = async (work: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await work();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong. Please try again.");
      // Google's proof lasts an hour; after that it has to be asked for again.
      if (err instanceof ApiError && err.status === 401) setStep("google");
    } finally {
      setBusy(false);
    }
  };
  const withGoogle = (token: string) =>
    attempt(async () => {
      const address = await checkRegistration(token);
      if (!address) return;
      setCredential(token);
      setEmail(address);
      setStep("clinic");
    });
  const set = (change: Partial<typeof clinic>) => setClinic((c) => ({ ...c, ...change }));

  const notice = error && (
    <div className="mt-6">
      <Notice tone="red">{error}</Notice>
    </div>
  );

  if (step === "clinic")
    return (
      <AuthShell>
        <Steps at={1} />
        <h2 className={TITLE}>Clinic details</h2>
        {notice}
        <form
          className="mt-7"
          onSubmit={(e) => {
            e.preventDefault();
            void attempt(async () => {
              await registerClinic(credential, clinic);
              toast.success(`${clinic.name.trim()} is registered`);
              navigate("/clinic", { replace: true }); // next: connect WhatsApp and Google
            });
          }}
        >
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Clinic name" className="sm:col-span-2">
              <Input required autoFocus maxLength={200} autoComplete="organization" value={clinic.name} onChange={(e) => set({ name: e.target.value })} />
            </Field>
            <Field label="Clinic email" className="sm:col-span-2">
              <Input readOnly value={email} className="!bg-sunk text-ink-soft" />
            </Field>
            <Field label="Timezone">
              <DropDown value={clinic.timezone} onChange={(timezone) => set({ timezone })} options={timezoneOptions(zone)} />
            </Field>
            <Field label="Default appointment length">
              <DropDown value={String(clinic.default_slot_minutes)} onChange={(m) => set({ default_slot_minutes: Number(m) })} options={slotOptions(30)} />
            </Field>
          </div>
          <h3 className="pb-3 pt-6 text-sm font-semibold text-ink">First doctor</h3>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Full name" hint="Without the Dr. prefix">
              <Input required maxLength={200} autoComplete="name" value={clinic.doctor_name} onChange={(e) => set({ doctor_name: e.target.value })} />
            </Field>
            <Field label="Specialty">
              <Input maxLength={200} placeholder="e.g. Orthodontics" value={clinic.specialty} onChange={(e) => set({ specialty: e.target.value })} />
            </Field>
          </div>
          <Button type="submit" size="lg" className="group mt-7 w-full" loading={busy}>
            Register clinic
            {!busy && <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-1" />}
          </Button>
        </form>
        <p className="mt-6 text-center text-sm text-ink-soft">
          Wrong account?{" "}
          <button type="button" className="font-semibold text-brand-700 hover:underline" onClick={() => (setError(null), setStep("google"))}>
            Use another one
          </button>
        </p>
      </AuthShell>
    );

  const unreachable = (
    <div className="mt-8">
      <Notice tone="amber">Google’s sign-in didn’t load. Check your connection and any ad blocker, then reload the page.</Notice>
    </div>
  );
  return (
    <AuthShell>
      <Steps at={0} />
      <h2 className={TITLE}>Register your clinic</h2>
      <p className="mt-3 text-ink-soft">Use the Google account your clinic will log in with.</p>
      {notice}
      {isError ? unreachable : <GoogleButton onCredential={(token) => void withGoogle(token)} fallback={unreachable} />}
      <p className="mt-8 text-center text-sm text-ink-soft">
        Already registered?{" "}
        <Link to="/login" className="font-semibold text-brand-700 hover:underline">
          Log in
        </Link>
      </p>
    </AuthShell>
  );
}
