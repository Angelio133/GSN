import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";

import { cachedUser, login as apiLogin, logout as apiLogout, refreshSession, setDeniedHandler, type Me } from "@/lib/api";

type State =
  | { status: "loading"; user: null; offline: false }
  | { status: "anonymous"; user: null; offline: false }
  | { status: "authenticated"; user: Me; offline: boolean };

interface Ctx {
  state: State;
  login: (email: string, password: string) => Promise<Me>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<Ctx | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<State>({ status: "loading", user: null, offline: false });

  useEffect(() => {
    setDeniedHandler(() => setState({ status: "anonymous", user: null, offline: false }));
    (async () => {
      const user = await cachedUser();
      if (!user) return setState({ status: "anonymous", user: null, offline: false });
      const r = await refreshSession();
      if (r === "ok") setState({ status: "authenticated", user, offline: false });
      // Sans réseau, l'agent garde l'accès à ses contrôles hors ligne
      else if (r === "offline") setState({ status: "authenticated", user, offline: true });
      else setState({ status: "anonymous", user: null, offline: false });
    })();
  }, []);

  const login = useCallback(async (email: string, password: string) => {
    const me = await apiLogin(email, password);
    setState({ status: "authenticated", user: me, offline: false });
    return me;
  }, []);

  const logout = useCallback(async () => {
    await apiLogout();
    setState({ status: "anonymous", user: null, offline: false });
  }, []);

  const value = useMemo(() => ({ state, login, logout }), [state, login, logout]);
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): Ctx {
  const c = useContext(AuthContext);
  if (!c) throw new Error("useAuth hors de AuthProvider");
  return c;
}
