import { useFocusEffect } from "expo-router";
import { useCallback, useRef, useState } from "react";

import { OfflineError } from "@/lib/api";

/**
 * Affiche tout de suite la dernière donnée connue, puis l'actualise en arrière-plan
 * à chaque retour sur l'écran. Plus d'écran vide ni de saut à chaque navigation.
 */
const memory = new Map<string, unknown>();

export function useCached<T>(key: string, fetcher: () => Promise<T>) {
  const [data, setData] = useState<T | undefined>(() => memory.get(key) as T | undefined);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fetcherRef = useRef(fetcher);
  fetcherRef.current = fetcher;

  const load = useCallback(
    async (pull = false) => {
      if (pull) setRefreshing(true);
      try {
        const fresh = await fetcherRef.current();
        memory.set(key, fresh);
        setData(fresh);
        setError(null);
      } catch (e) {
        setError(e instanceof OfflineError ? "Hors ligne : dernières données connues." : e instanceof Error ? e.message : "Erreur");
      } finally {
        if (pull) setRefreshing(false);
      }
    },
    [key],
  );

  useFocusEffect(
    useCallback(() => {
      setData(memory.get(key) as T | undefined);
      void load();
    }, [key, load]),
  );

  return { data, error, refreshing, reload: () => load(true) };
}

export function invalidate(prefix: string) {
  for (const k of memory.keys()) if (k.startsWith(prefix)) memory.delete(k);
}