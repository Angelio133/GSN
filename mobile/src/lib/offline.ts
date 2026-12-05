/**
 * Mode hors ligne de l'agent (SQLite sur le téléphone) :
 * - cache des véhicules et de leur conformité + clé publique des QR ;
 * - file d'attente des contrôles faits sans réseau, envoyée dès que possible.
 * L'envoi est idempotent (client_uuid) : renvoyer deux fois ne crée pas de doublon.
 */
import * as Crypto from "expo-crypto";
import * as SQLite from "expo-sqlite";

import { api, post } from "@/lib/api";
import type { DocStatus, Overall } from "@/lib/theme";

export interface CachedVehicle {
  id: string;
  plate: string;
  vehicle_type: "bajaja" | "cyclo_pousse";
  qr_serial: number;
  zone: string | null;
  owner: string | null;
  driver: string | null;
  compliance: {
    overall: Overall;
    items: { doc_type: string; status: DocStatus; label: string; expires_at: string | null }[];
  };
}

export type InspectionResult = "ok" | "warning" | "offense";

export interface PendingInspection {
  client_uuid: string;
  vehicle_id: string;
  plate: string;
  result: InspectionResult;
  notes: string | null;
  performed_at: string;
  error: string | null;
  lat: number | null;
  lon: number | null;
}

let dbPromise: Promise<SQLite.SQLiteDatabase> | null = null;

function db(): Promise<SQLite.SQLiteDatabase> {
  if (!dbPromise) {
    dbPromise = (async () => {
      const d = await SQLite.openDatabaseAsync("sm501.db");
      await d.execAsync(`
        PRAGMA journal_mode = WAL;
        CREATE TABLE IF NOT EXISTS vehicles (id TEXT PRIMARY KEY NOT NULL, plate TEXT NOT NULL, data TEXT NOT NULL);
        CREATE INDEX IF NOT EXISTS idx_vehicles_plate ON vehicles(plate);
        CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY NOT NULL, value TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS queue (
          client_uuid TEXT PRIMARY KEY NOT NULL, vehicle_id TEXT NOT NULL, plate TEXT NOT NULL,
          result TEXT NOT NULL, notes TEXT, performed_at TEXT NOT NULL, error TEXT
        );
      `);
      // Position GPS des contrôles (colonnes ajoutées après coup : sans effet si elles existent)
      for (const col of ["lat REAL", "lon REAL"]) {
        await d.execAsync(`ALTER TABLE queue ADD COLUMN ${col}`).catch(() => undefined);
      }
      return d;
    })();
  }
  return dbPromise;
}

/** Télécharge le registre pour contrôler sans réseau. */
export async function refreshSnapshot(): Promise<number> {
  const snap = await api<{ generated_at: string; public_key_pem: string; vehicles: CachedVehicle[] }>("/offline/snapshot");
  const d = await db();
  await d.withTransactionAsync(async () => {
    await d.runAsync("DELETE FROM vehicles");
    for (const v of snap.vehicles) {
      await d.runAsync("INSERT INTO vehicles (id, plate, data) VALUES (?, ?, ?)", v.id, v.plate.toUpperCase(), JSON.stringify(v));
    }
    await d.runAsync("INSERT OR REPLACE INTO meta (key, value) VALUES ('public_key', ?)", snap.public_key_pem);
    await d.runAsync("INSERT OR REPLACE INTO meta (key, value) VALUES ('snapshot_at', ?)", snap.generated_at);
  });
  return snap.vehicles.length;
}

export async function meta(key: "public_key" | "snapshot_at"): Promise<string | null> {
  const row = await (await db()).getFirstAsync<{ value: string }>("SELECT value FROM meta WHERE key = ?", key);
  return row?.value ?? null;
}

export async function cachedVehicle(id: string): Promise<CachedVehicle | null> {
  const row = await (await db()).getFirstAsync<{ data: string }>("SELECT data FROM vehicles WHERE id = ?", id);
  return row ? (JSON.parse(row.data) as CachedVehicle) : null;
}

export async function cachedVehicleByPlate(plate: string): Promise<CachedVehicle | null> {
  const norm = plate.trim().replace(/\s+/g, " ").toUpperCase();
  const row = await (await db()).getFirstAsync<{ data: string }>("SELECT data FROM vehicles WHERE plate = ?", norm);
  return row ? (JSON.parse(row.data) as CachedVehicle) : null;
}

export async function queueInspection(
  v: { id: string; plate: string },
  result: InspectionResult,
  notes: string | null,
  pos?: { lat: number; lon: number } | null,
) {
  const item = {
    client_uuid: Crypto.randomUUID(),
    vehicle_id: v.id,
    plate: v.plate,
    result,
    notes,
    performed_at: new Date().toISOString(),
    lat: pos?.lat ?? null,
    lon: pos?.lon ?? null,
  };
  await (await db()).runAsync(
    "INSERT INTO queue (client_uuid, vehicle_id, plate, result, notes, performed_at, lat, lon) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
    item.client_uuid, item.vehicle_id, item.plate, item.result, item.notes, item.performed_at, item.lat, item.lon,
  );
  return item;
}

export async function pending(): Promise<PendingInspection[]> {
  return (await db()).getAllAsync<PendingInspection>("SELECT * FROM queue ORDER BY performed_at DESC");
}

/** Envoie la file. Renvoie le nombre de contrôles transmis ; lève OfflineError sans réseau. */
export async function flushQueue(): Promise<number> {
  const items = (await pending()).filter((i) => !i.error);
  if (items.length === 0) return 0;
  const res = await api<{ accepted: number; duplicates: number; rejected: { client_uuid: string; reason: string }[] }>(
    "/inspections/sync",
    post({
      items: items.map(({ client_uuid, vehicle_id, result, notes, performed_at, lat, lon }) => ({
        client_uuid, vehicle_id, result, notes, performed_at,
        ...(lat != null && lon != null ? { lat, lon } : {}),
      })),
    }),
  );
  const d = await db();
  const rejected = new Map(res.rejected.map((r) => [r.client_uuid, r.reason]));
  await d.withTransactionAsync(async () => {
    for (const i of items) {
      const reason = rejected.get(i.client_uuid);
      if (reason) await d.runAsync("UPDATE queue SET error = ? WHERE client_uuid = ?", reason, i.client_uuid);
      else await d.runAsync("DELETE FROM queue WHERE client_uuid = ?", i.client_uuid);
    }
  });
  return res.accepted + res.duplicates;
}

export async function clearOfflineData(): Promise<void> {
  const d = await db();
  await d.execAsync("DELETE FROM vehicles; DELETE FROM meta;");
}
