import clsx from "clsx";

/** Icône seule (carré au bajaja) : en-tête de la carte, petits espaces. */
export function LogoMark({ className }: { className?: string }) {
  return <img src="/favicon.svg" alt="" aria-hidden="true" className={clsx("size-9 shrink-0", className)} />;
}

/** Logo complet (bajaja avec traînées de vitesse) et nom de la plateforme. */
export function Logo({ className }: { className?: string }) {
  return (
    <span className={clsx("flex items-center gap-2", className)}>
      <img src="/logo-bajaja.svg" alt="" aria-hidden="true" className="h-10 w-12 shrink-0" />
      <span className="font-display text-base font-extrabold tracking-tight text-navy">
        Smart Mobility <span className="text-teal-dark">501</span>
      </span>
    </span>
  );
}
