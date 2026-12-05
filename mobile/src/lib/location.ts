/**
 * Position GPS de l'agent pour les contrôles et les signalements (aide à repérer les endroits dangereux).
 * Jamais bloquant : sans autorisation, sans signal ou après 5 s, on continue sans position.
 */
import * as Location from "expo-location";

export interface Position {
  lat: number;
  lon: number;
  accuracy: number | null;
}

export async function locationAllowed(ask = true): Promise<boolean> {
  try {
    const current = await Location.getForegroundPermissionsAsync();
    if (current.granted) return true;
    if (!ask || !current.canAskAgain) return false;
    return (await Location.requestForegroundPermissionsAsync()).granted;
  } catch {
    return false;
  }
}

export async function currentPosition(timeoutMs = 5000, ask = true): Promise<Position | null> {
  if (!(await locationAllowed(ask))) return null;
  try {
    const last = await Location.getLastKnownPositionAsync({ maxAge: 120_000 }).catch(() => null);
    const fresh = Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced }).catch(() => null);
    const timeout = new Promise<null>((resolve) => setTimeout(() => resolve(null), timeoutMs));
    const pos = (await Promise.race([fresh, timeout])) ?? last;
    if (!pos) return null;
    return { lat: pos.coords.latitude, lon: pos.coords.longitude, accuracy: pos.coords.accuracy ?? null };
  } catch {
    return null;
  }
}
