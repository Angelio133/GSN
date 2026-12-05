import { useFocusEffect } from "expo-router";
import { useCallback, useState } from "react";

import { OfflineError } from "@/lib/api";
import { flushQueue, meta, pending, refreshSnapshot } from "@/lib/offline";

export type SyncInfo = { online: boolean; pending: number; snapshotAt: string | null; busy: boolean; message: string | null };

/** Envoie les contrôles en attente et met à jour le registre hors ligne (au plus une fois par heure, sauf demande). */
export function useSync() {
  const [sync, setSync] = useState<SyncInfo>({ online: true, pending: 0, snapshotAt: null, busy: false, message: null });

  const synchronize = useCallback(async (manual = false) => {
    setSync((s) => ({ ...s, busy: true, message: null }));
    let online = true;
    let message: string | null = null;
    try {
      const sent = await flushQueue();
      const snapAt = await meta("snapshot_at");
      const stale = !snapAt || Date.now() - Date.parse(snapAt) > 60 * 60 * 1000;
      if (manual || stale) {
        const n = await refreshSnapshot();
        message = `${n} véhicules à jour${sent ? ` · ${sent} contrôle(s) envoyé(s)` : ""}`;
      } else if (sent) message = `${sent} contrôle(s) envoyé(s)`;
    } catch (e) {
      if (e instanceof OfflineError) online = false;
      else message = e instanceof Error ? e.message : "Synchronisation impossible";
    }
    setSync({ online, pending: (await pending()).length, snapshotAt: await meta("snapshot_at"), busy: false, message });
  }, []);

  useFocusEffect(
    useCallback(() => {
      void synchronize(false);
    }, [synchronize]),
  );

  return { sync, synchronize };
}
