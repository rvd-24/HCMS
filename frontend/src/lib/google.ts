// Google's browser script: the sign-in button, and the popup that lets us use Calendar and Gmail.
interface GoogleId {
  initialize(options: { client_id: string; callback: (response: { credential: string }) => void }): void;
  renderButton(parent: HTMLElement, options: Record<string, string | number>): void;
}
interface GoogleOAuth {
  initCodeClient(options: {
    client_id: string;
    scope: string;
    ux_mode: "popup";
    login_hint?: string;
    callback: (response: { code?: string; error?: string }) => void;
    error_callback: (error: { type: string }) => void;
  }): { requestCode(): void };
}
interface GoogleAccounts {
  id: GoogleId;
  oauth2: GoogleOAuth;
}

let script: Promise<GoogleAccounts> | null = null;
export function loadGoogle(): Promise<GoogleAccounts> {
  script ??= new Promise<GoogleAccounts>((resolve, reject) => {
    const tag = document.createElement("script");
    const fail = () => {
      script = null; // let the next visit try again
      tag.remove();
      reject(new Error("Google didn’t load. Check your connection and any ad blocker."));
    };
    tag.src = "https://accounts.google.com/gsi/client";
    tag.async = true;
    tag.onload = () => {
      const accounts = (window as unknown as { google?: { accounts?: GoogleAccounts } }).google?.accounts;
      if (accounts) resolve(accounts);
      else fail();
    };
    tag.onerror = fail;
    document.head.appendChild(tag);
  });
  return script;
}

// Must match SCOPES in integrations/google.py.
const SCOPE = [
  "openid",
  "https://www.googleapis.com/auth/userinfo.email",
  "https://www.googleapis.com/auth/calendar.events.owned",
  "https://www.googleapis.com/auth/gmail.send",
].join(" ");

/** Opens Google's permission window. Gives a one-time code for the server, or null if it was closed. */
export async function requestGoogleCode(clientId: string, email?: string): Promise<string | null> {
  const { oauth2 } = await loadGoogle();
  return new Promise((resolve, reject) => {
    oauth2
      .initCodeClient({
        client_id: clientId,
        scope: SCOPE,
        ux_mode: "popup",
        login_hint: email,
        callback: (r) => (r.code ? resolve(r.code) : r.error === "access_denied" ? resolve(null) : reject(new Error("Google didn’t complete the connection. Please try again."))),
        error_callback: (e) =>
          e.type === "popup_closed" ? resolve(null) : reject(new Error("Your browser blocked Google’s window. Allow pop-ups for this site and try again.")),
      })
      .requestCode();
  });
}
