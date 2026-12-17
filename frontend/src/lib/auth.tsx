import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api, getToken, setToken, setUnauthorizedHandler } from "./api";
import type { User } from "./types";

/** What the login page offers: Google's button, and registering a new clinic. */
export const useAuthConfig = () =>
  useQuery({
    queryKey: ["auth-config"],
    queryFn: () => api.get<{ google_client_id: string | null; registration: boolean }>("/auth/config"),
    staleTime: Infinity,
  });

interface Session {
  access_token: string;
  user: User;
}
export interface NewClinic {
  name: string;
  timezone: string;
  default_slot_minutes: number;
  doctor_name: string;
  specialty: string;
}

interface AuthState {
  user: User | null;
  loading: boolean;
  login: (email: string, password: string) => Promise<User>;
  /** `credential` is the ID token from Google's button. */
  loginWithGoogle: (credential: string) => Promise<User>;
  /** The address a new clinic would register with, or null if it already had a login: then it's now logged in. */
  checkRegistration: (credential: string) => Promise<string | null>;
  registerClinic: (credential: string, clinic: NewClinic) => Promise<User>;
  /** Reload the logged-in account after changing it. */
  refreshUser: () => Promise<void>;
  logout: () => void;
  /** May manage the clinic. Every login can: the doctors run it themselves (FULL_ACCESS in the backend's deps.py). */
  isAdmin: boolean;
}

const AuthContext = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(Boolean(getToken()));
  const queryClient = useQueryClient();

  const logout = useCallback(() => {
    setToken(null);
    setUser(null);
    queryClient.clear();
  }, [queryClient]);

  useEffect(() => {
    setUnauthorizedHandler(logout);
    if (!getToken()) return;
    api
      .get<User>("/auth/me")
      .then(setUser)
      .catch(() => setToken(null))
      .finally(() => setLoading(false));
  }, [logout]);

  const enter = useCallback((session: Session) => {
    setToken(session.access_token);
    setUser(session.user);
    return session.user;
  }, []);
  const start = useCallback(async (path: string, body: Record<string, unknown>) => enter(await api.post<Session>(path, body)), [enter]);
  const login = useCallback((email: string, password: string) => start("/auth/login", { email, password }), [start]);
  const loginWithGoogle = useCallback((credential: string) => start("/auth/login/google", { credential }), [start]);

  const checkRegistration = useCallback(
    async (credential: string) => {
      const res = await api.post<{ email: string; session: Session | null }>("/auth/login/google/register-check", { credential });
      if (!res.session) return res.email;
      enter(res.session);
      return null;
    },
    [enter],
  );
  const registerClinic = useCallback(
    (credential: string, clinic: NewClinic) => start("/auth/login/google/register", { credential, ...clinic }),
    [start],
  );
  const refreshUser = useCallback(() => api.get<User>("/auth/me").then(setUser), []);

  const value = useMemo(
    () => ({ user, loading, login, loginWithGoogle, checkRegistration, registerClinic, refreshUser, logout, isAdmin: !!user }),
    [user, loading, login, loginWithGoogle, checkRegistration, registerClinic, refreshUser, logout],
  );
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth outside AuthProvider");
  return ctx;
}
