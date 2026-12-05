/**
 * Client de l'API. Jeton d'accès en mémoire, jeton de rafraîchissement dans le stockage
 * chiffré du téléphone (expo-secure-store). Un seul rafraîchissement à la fois.
 */
import * as SecureStore from "expo-secure-store";

export const API_URL = (process.env.EXPO_PUBLIC_API_URL ?? "http://192.168.1.10:8000").replace(/\/$/, "") + "/api/v1";

const REFRESH_KEY = "sm501.refresh";
const USER_KEY = "sm501.user";

export type Role = "admin" | "agent" | "owner";
export interface Me {
  id: string;
  email: string;
  full_name: string;
  role_code: Role;
  owner_id: string | null;
}

export class ApiError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}
/** Pas de réseau ou serveur injoignable : l'app passe en mode hors ligne. */
export class OfflineError extends ApiError {
  constructor() {
    super(0, "Hors ligne");
  }
}

let accessToken: string | null = null;
let refreshing: Promise<"ok" | "denied" | "offline"> | null = null;

async function raw(path: string, init: RequestInit = {}, auth = true, timeoutMs = 10000): Promise<Response> {
  const headers: Record<string, string> = { Accept: "application/json" };
  if (init.body) headers["Content-Type"] = "application/json";
  if (auth && accessToken) headers.Authorization = `Bearer ${accessToken}`;
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    return await fetch(`${API_URL}${path}`, { ...init, headers: { ...headers, ...(init.headers as object) }, signal: ctrl.signal });
  } catch {
    throw new OfflineError();
  } finally {
    clearTimeout(t);
  }
}

async function message(res: Response): Promise<string> {
  try {
    const b = await res.json();
    if (typeof b.detail === "string") return b.detail;
    if (Array.isArray(b.detail) && b.detail[0]?.msg) return String(b.detail[0].msg);
  } catch {
    /* ignore */
  }
  return `Erreur ${res.status}`;
}

export async function saveSession(refresh: string | null, me: Me | null) {
  if (refresh) await SecureStore.setItemAsync(REFRESH_KEY, refresh);
  else await SecureStore.deleteItemAsync(REFRESH_KEY);
  if (me) await SecureStore.setItemAsync(USER_KEY, JSON.stringify(me));
  else await SecureStore.deleteItemAsync(USER_KEY);
}

export async function cachedUser(): Promise<Me | null> {
  const s = await SecureStore.getItemAsync(USER_KEY);
  return s ? (JSON.parse(s) as Me) : null;
}

export function refreshSession(): Promise<"ok" | "denied" | "offline"> {
  if (refreshing) return refreshing;
  refreshing = (async () => {
    try {
      const token = await SecureStore.getItemAsync(REFRESH_KEY);
      if (!token) return "denied";
      const res = await raw("/auth/refresh", { method: "POST", body: JSON.stringify({ refresh_token: token }) }, false);
      if (!res.ok) {
        accessToken = null;
        await saveSession(null, null);
        return "denied";
      }
      const pair = await res.json();
      accessToken = pair.access_token;
      await SecureStore.setItemAsync(REFRESH_KEY, pair.refresh_token);
      return "ok";
    } catch (e) {
      return e instanceof OfflineError ? "offline" : "denied";
    } finally {
      refreshing = null;
    }
  })();
  return refreshing;
}

let onDenied: (() => void) | null = null;
export const setDeniedHandler = (fn: () => void) => (onDenied = fn);

export async function api<T>(path: string, init: RequestInit = {}): Promise<T> {
  if (!accessToken) {
    const r = await refreshSession();
    if (r === "offline") throw new OfflineError();
  }
  let res = await raw(path, init);
  if (res.status === 401) {
    const r = await refreshSession();
    if (r === "offline") throw new OfflineError();
    if (r === "ok") res = await raw(path, init);
  }
  if (res.status === 401) {
    onDenied?.();
    throw new ApiError(401, "Session expirée");
  }
  if (!res.ok) throw new ApiError(res.status, await message(res));
  if (res.status === 204) return undefined as T;
  return (await res.json()) as T;
}

export async function login(email: string, password: string): Promise<Me> {
  const res = await raw("/auth/login", { method: "POST", body: JSON.stringify({ email, password }) }, false);
  if (!res.ok) throw new ApiError(res.status, await message(res));
  const pair = await res.json();
  accessToken = pair.access_token;
  await SecureStore.setItemAsync(REFRESH_KEY, pair.refresh_token);
  const me = await api<Me>("/auth/me");
  await saveSession(pair.refresh_token, me);
  return me;
}

export async function logout(): Promise<void> {
  const token = await SecureStore.getItemAsync(REFRESH_KEY);
  accessToken = null;
  await saveSession(null, null);
  if (token) await raw("/auth/logout", { method: "POST", body: JSON.stringify({ refresh_token: token }) }, false).catch(() => undefined);
}

export const post = (body: unknown): RequestInit => ({ method: "POST", body: JSON.stringify(body) });
