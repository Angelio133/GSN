/**
 * Client HTTP de l'API Smart Mobility 501.
 *
 * Sécurité :
 * - le jeton d'accès (15 min) vit uniquement en mémoire, jamais dans le stockage du navigateur ;
 * - le jeton de rafraîchissement est en sessionStorage (effacé à la fermeture de l'onglet) ;
 * - un seul rafraîchissement à la fois : le backend fait tourner les jetons et coupe
 *   toutes les sessions si un ancien jeton est réutilisé.
 */

const API_BASE = "/api/v1";
const REFRESH_KEY = "sm501.refresh";

export type RoleCode = "admin" | "agent" | "owner";

export interface TokenPair {
  access_token: string;
  refresh_token: string;
  token_type: string;
  expires_in: number;
  role: RoleCode;
}

export interface CurrentUser {
  id: string;
  email: string;
  full_name: string;
  phone: string | null;
  role_code: RoleCode;
  owner_id: string | null;
  status: "pending" | "active" | "disabled";
  last_login_at: string | null;
  created_at: string;
}

export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

let accessToken: string | null = null;
let refreshInFlight: Promise<boolean> | null = null;
let onSessionLost: (() => void) | null = null;

function readRefresh(): string | null {
  try {
    return sessionStorage.getItem(REFRESH_KEY);
  } catch {
    return null;
  }
}

function storeTokens(pair: TokenPair | null): void {
  accessToken = pair?.access_token ?? null;
  try {
    if (pair) sessionStorage.setItem(REFRESH_KEY, pair.refresh_token);
    else sessionStorage.removeItem(REFRESH_KEY);
  } catch {
    /* stockage indisponible : la session durera le temps de la page */
  }
}

export function setSessionLostHandler(handler: () => void): void {
  onSessionLost = handler;
}

export function hasStoredSession(): boolean {
  return readRefresh() !== null;
}

/** Transforme une réponse d'erreur FastAPI en message lisible. */
async function errorMessage(res: Response): Promise<string> {
  try {
    const body = await res.json();
    if (typeof body.detail === "string") return body.detail;
    if (Array.isArray(body.detail) && body.detail[0]?.msg) return String(body.detail[0].msg);
  } catch {
    /* corps non JSON */
  }
  if (res.status >= 500) return "Le serveur ne répond pas correctement. Réessayez dans un instant.";
  return `Erreur ${res.status}`;
}

async function rawFetch(path: string, init: RequestInit, withAuth: boolean): Promise<Response> {
  const headers = new Headers(init.headers);
  if (init.body && !headers.has("Content-Type")) headers.set("Content-Type", "application/json");
  if (withAuth && accessToken) headers.set("Authorization", `Bearer ${accessToken}`);
  try {
    return await fetch(`${API_BASE}${path}`, { ...init, headers });
  } catch {
    throw new ApiError(0, "Impossible de joindre le serveur. Vérifiez que l'API est lancée.");
  }
}

/** Rafraîchit la session ; un seul appel réseau même si plusieurs requêtes le demandent. */
export function refreshSession(): Promise<boolean> {
  if (refreshInFlight) return refreshInFlight;
  const token = readRefresh();
  if (!token) return Promise.resolve(false);

  refreshInFlight = (async () => {
    try {
      const res = await rawFetch("/auth/refresh", {
        method: "POST",
        body: JSON.stringify({ refresh_token: token }),
      }, false);
      if (!res.ok) {
        storeTokens(null);
        return false;
      }
      storeTokens((await res.json()) as TokenPair);
      return true;
    } catch {
      return false;
    } finally {
      refreshInFlight = null;
    }
  })();
  return refreshInFlight;
}

export async function api<T>(path: string, init: RequestInit = {}): Promise<T> {
  if (!accessToken && hasStoredSession()) await refreshSession();

  let res = await rawFetch(path, init, true);
  if (res.status === 401 && hasStoredSession()) {
    if (await refreshSession()) res = await rawFetch(path, init, true);
  }
  if (res.status === 401) {
    storeTokens(null);
    onSessionLost?.();
  }
  if (!res.ok) throw new ApiError(res.status, await errorMessage(res));
  if (res.status === 204) return undefined as T;
  return (await res.json()) as T;
}

/** Requête authentifiée qui renvoie un fichier (ex. image PNG du QR). */
export async function apiBlob(path: string, init: RequestInit = {}): Promise<Blob> {
  if (!accessToken && hasStoredSession()) await refreshSession();
  let res = await rawFetch(path, init, true);
  if (res.status === 401 && hasStoredSession() && (await refreshSession())) res = await rawFetch(path, init, true);
  if (!res.ok) throw new ApiError(res.status, await errorMessage(res));
  return res.blob();
}

/** Construit une query string en ignorant les valeurs vides. */
export function qs(params: Record<string, string | number | undefined | null>): string {
  const sp = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== null && v !== "") sp.set(k, String(v));
  }
  const s = sp.toString();
  return s ? `?${s}` : "";
}

// --- Authentification ---

export async function login(email: string, password: string): Promise<TokenPair> {
  const res = await rawFetch("/auth/login", {
    method: "POST",
    body: JSON.stringify({ email, password }),
  }, false);
  if (!res.ok) throw new ApiError(res.status, await errorMessage(res));
  const pair = (await res.json()) as TokenPair;
  storeTokens(pair);
  return pair;
}

export async function logout(): Promise<void> {
  const token = readRefresh();
  storeTokens(null);
  if (token) {
    await rawFetch("/auth/logout", { method: "POST", body: JSON.stringify({ refresh_token: token }) }, false)
      .catch(() => undefined);
  }
}

export function fetchMe(): Promise<CurrentUser> {
  return api<CurrentUser>("/auth/me");
}

export interface AccessRequest {
  email: string;
  full_name: string;
  phone?: string;
  password: string;
  requested_role: "agent" | "admin";
}

export async function requestAccess(body: AccessRequest): Promise<string> {
  const res = await rawFetch("/auth/register-request", { method: "POST", body: JSON.stringify(body) }, false);
  if (!res.ok) throw new ApiError(res.status, await errorMessage(res));
  const data = (await res.json()) as { detail: string };
  return data.detail;
}
