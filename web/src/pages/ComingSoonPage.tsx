import { Construction } from "lucide-react";
import { Link } from "react-router";

/** Écran honnête pour un module pas encore développé : aucune donnée inventée. */
export function ComingSoonPage({ title, description }: { title: string; description: string }) {
  return (
    <div className="mx-auto flex w-full max-w-7xl flex-1 flex-col px-8 pt-6 pb-10">
      <div className="flex flex-1 flex-col items-start justify-center gap-4 rounded-3xl bg-canvas p-10">
        <span className="flex size-12 items-center justify-center rounded-2xl bg-white text-teal-dark">
          <Construction size={22} aria-hidden="true" />
        </span>
        <p className="text-xs font-bold tracking-[0.12em] text-teal-dark uppercase">Module en cours de développement</p>
        <h1 className="font-display text-4xl font-extrabold tracking-tight">{title}</h1>
        <p className="max-w-xl text-ink-2">{description}</p>
        <Link to="/" className="mt-2 text-sm font-semibold text-sky-dark hover:text-navy">
          Retour à l'accueil
        </Link>
      </div>
    </div>
  );
}
