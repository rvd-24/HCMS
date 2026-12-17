// "Continue with Google". Google draws the button itself (its rules don't allow a custom one for
// this flow) and hands back an ID token, which the backend checks. Hidden until a client ID is set.
import { useEffect, useRef, useState, type ReactNode } from "react";
import { useAuthConfig } from "@/lib/auth";
import { loadGoogle } from "@/lib/google";

interface Props {
  onCredential: (credential: string) => void;
  /** Shown under the button, and only when there is one. */
  below?: ReactNode;
  /** Shown instead when Google's script can't load. */
  fallback?: ReactNode;
}

export function GoogleButton({ onCredential, below, fallback = null }: Props) {
  const { data } = useAuthConfig();
  const clientId = data?.google_client_id;
  const box = useRef<HTMLDivElement>(null);
  const latest = useRef(onCredential);
  latest.current = onCredential;
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!clientId) return;
    let gone = false;
    loadGoogle()
      .then(({ id: google }) => {
        if (gone || !box.current) return;
        google.initialize({ client_id: clientId, callback: (r) => latest.current(r.credential) });
        // Google's widest button is 400px.
        const width = Math.min(400, box.current.clientWidth);
        google.renderButton(box.current, { type: "standard", theme: "outline", size: "large", shape: "pill", text: "continue_with", logo_alignment: "center", width });
      })
      .catch(() => !gone && setFailed(true));
    return () => {
      gone = true;
    };
  }, [clientId]);

  if (failed) return <>{fallback}</>;
  if (!clientId) return null;
  return (
    <div className="mt-8">
      <div ref={box} className="flex min-h-[44px] justify-center" />
      {below}
    </div>
  );
}
