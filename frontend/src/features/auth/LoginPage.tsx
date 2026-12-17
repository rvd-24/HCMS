import { ArrowRight, Lock, Mail, ShieldCheck } from "lucide-react";
import { useState } from "react";
import { Link, Navigate, useLocation, useNavigate } from "react-router-dom";
import { Button, Field, Input, Notice } from "@/components/ui/primitives";
import { useAuth, useAuthConfig } from "@/lib/auth";
import { AuthShell } from "./AuthShell";
import { GoogleButton } from "./GoogleButton";

export function LoginPage() {
  const { user, login, loginWithGoogle } = useAuth();
  const { data: config } = useAuthConfig();
  const navigate = useNavigate();
  const location = useLocation();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  if (user) return <Navigate to="/" replace />;

  const enter = async (attempt: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);
    try {
      await attempt();
      const from = (location.state as { from?: string } | null)?.from;
      navigate(from && from !== "/login" ? from : "/", { replace: true });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't log in");
    } finally {
      setBusy(false);
    }
  };
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    void enter(() => login(email, password));
  };

  return (
    <AuthShell>
      <h2 className="font-display text-[44px] font-medium leading-none tracking-tight text-ink">Welcome back</h2>
      <p className="mt-3 text-ink-soft">Log in to your clinic workspace.</p>

      {error && (
        <div className="mt-6">
          <Notice tone="red">{error}</Notice>
        </div>
      )}
      <GoogleButton
        onCredential={(credential) => void enter(() => loginWithGoogle(credential))}
        below={
          <p className="mt-6 flex items-center gap-3 text-xs text-ink-faint before:h-px before:flex-1 before:bg-line-2 after:h-px after:flex-1 after:bg-line-2">
            or use your password
          </p>
        }
      />
      <form onSubmit={submit} className="mt-8 space-y-4">
        <Field label="Email">
          <div className="relative">
            <Mail className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-faint" />
            <Input
              type="email"
              autoComplete="username"
              required
              className="h-12 rounded-2xl pl-11"
              placeholder="you@yourclinic.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </div>
        </Field>
        <Field label="Password">
          <div className="relative">
            <Lock className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-faint" />
            <Input
              type="password"
              autoComplete="current-password"
              required
              className="h-12 rounded-2xl pl-11"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </div>
        </Field>
        <Button type="submit" size="lg" className="group w-full" loading={busy}>
          Log in
          {!busy && <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-1" />}
        </Button>
      </form>
      {config?.registration ? (
        <p className="mt-6 text-center text-sm text-ink-soft">
          New to Prescript?{" "}
          <Link to="/signup" className="font-semibold text-brand-700 hover:underline">
            Register your clinic
          </Link>
        </p>
      ) : (
        <p className="mt-6 flex items-center justify-center gap-2 text-center text-xs text-ink-faint">
          <ShieldCheck className="h-3.5 w-3.5" /> Accounts are set up by your clinic.
        </p>
      )}
    </AuthShell>
  );
}
