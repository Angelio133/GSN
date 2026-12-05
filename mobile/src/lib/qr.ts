/**
 * Vérification HORS LIGNE des QR signés (Ed25519).
 * Format : SM501.<vehicle_id>.<qr_serial>.<signature base64url>
 * La clé publique vient du serveur (cache hors ligne) ; la clé privée ne quitte jamais le serveur.
 */
import nacl from "tweetnacl";

export interface QrClaims {
  vehicleId: string;
  serial: number;
}

function b64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function b64urlToBytes(s: string): Uint8Array {
  const b64 = s.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - (s.length % 4)) % 4);
  return b64ToBytes(b64);
}

function ascii(s: string): Uint8Array {
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i) & 0xff;
  return out;
}

/** Clé publique PEM (SubjectPublicKeyInfo) → 32 octets bruts : ce sont les 32 derniers octets du DER. */
export function rawPublicKey(pem: string): Uint8Array {
  const body = pem.replace(/-----[^-]+-----/g, "").replace(/\s+/g, "");
  const der = b64ToBytes(body);
  return der.slice(der.length - 32);
}

export function parseQr(payload: string): (QrClaims & { message: string; signature: string }) | null {
  const parts = payload.trim().split(".");
  if (parts.length !== 4 || parts[0] !== "SM501") return null;
  const serial = Number(parts[2]);
  if (!/^[0-9a-f-]{36}$/i.test(parts[1]) || !Number.isInteger(serial)) return null;
  return { vehicleId: parts[1], serial, message: parts.slice(0, 3).join("."), signature: parts[3] };
}

export function verifyQrOffline(payload: string, publicKeyPem: string): QrClaims | null {
  const p = parseQr(payload);
  if (!p) return null;
  try {
    const ok = nacl.sign.detached.verify(ascii(p.message), b64urlToBytes(p.signature), rawPublicKey(publicKeyPem));
    return ok ? { vehicleId: p.vehicleId, serial: p.serial } : null;
  } catch {
    return null;
  }
}
