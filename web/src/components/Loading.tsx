import { useIsFetching, useIsMutating } from "@tanstack/react-query";
import { useEffect, useState } from "react";

/** Chargeur de la plateforme : le bajaja du logo qui roule sur une route en pointillés. */
export function BrandLoader({ label, compact = false }: { label: string; compact?: boolean }) {
  return (
    <div role="status" aria-live="polite" className={compact ? "flex flex-col items-center gap-3 py-6" : "flex flex-col items-center gap-4 rounded-[20px] bg-canvas py-14"}>
      <div className="flex flex-col items-center gap-1.5">
        <img src="/logo-bajaja.svg" alt="" aria-hidden="true" className={`loader-ride ${compact ? "h-10 w-12" : "h-16 w-20"}`} />
        <span className={`block h-[3px] overflow-hidden rounded-full opacity-25 ${compact ? "w-14" : "w-24"}`}>
          <span className="loader-road block h-full w-[200%]" />
        </span>
      </div>
      <p className="text-sm text-muted">{label}</p>
    </div>
  );
}

/** Barre turquoise fine en haut de l'écran tant qu'une requête est en cours (affichée après 200 ms). */
export function TopProgress() {
  const busy = useIsFetching() + useIsMutating() > 0;
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    if (!busy) {
      setVisible(false);
      return;
    }
    const t = window.setTimeout(() => setVisible(true), 200);
    return () => window.clearTimeout(t);
  }, [busy]);

  return (
    <div
      aria-hidden="true"
      className={`pointer-events-none fixed inset-x-0 top-0 z-50 h-[3px] overflow-hidden transition-opacity duration-300 ${visible ? "opacity-100" : "opacity-0"}`}
    >
      <div className="top-progress h-full w-1/3 rounded-full bg-teal" />
    </div>
  );
}
