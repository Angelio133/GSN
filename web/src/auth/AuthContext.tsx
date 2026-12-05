import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";

import {
  fetchMe,
  hasStoredSession,
  login as apiLogin,
  logout as apiLogout,
  refreshSession,
  setSessionLostHandler,
  type CurrentUser,
} from "@/api/client";
import { resetChat } from "@/assistant/chatStore";

type AuthState =
  | { status: "loading"; user: null }
  | { status: "anonymous"; user: null }
  | { status: "authenticated"; user: CurrentUser };

interface AuthContextValue {
  state: AuthState;
  login: (email: string, password: string) => Promise<CurrentUser>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<AuthState>(
    hasStoredSession() ? { status: "loading", user: null } : { status: "anonymous", user: null },
  );

  useEffect(() => {
    setSessionLostHandler(() => {
      resetChat();
      setState({ status: "anonymous", user: null });
    });
    if (!hasStoredSession()) return;

    let cancelled = false;
    // Rechargement de la page : on reprend la session à partir du jeton de rafraîchissement
    (async () => {
      const ok = await refreshSession();
      if (!ok) {
        if (!cancelled) setState({ status: "anonymous", user: null });
        return;
      }
      try {
        const user = await fetchMe();
        if (!cancelled) setState({ status: "authenticated", user });
      } catch {
        if (!cancelled) setState({ status: "anonymous", user: null });
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const login = useCallback(async (email: string, password: string) => {
    await apiLogin(email, password);
    const user = await fetchMe();
    setState({ status: "authenticated", user });
    return user;
  }, []);

  const logout = useCallback(async () => {
    await apiLogout();
    resetChat(); // la conversation de l'assistant ne doit pas rester pour le compte suivant
    setState({ status: "anonymous", user: null });
  }, []);

  const value = useMemo(() => ({ state, login, logout }), [state, login, logout]);
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth doit être utilisé dans <AuthProvider>");
  return ctx;
}