import { useQuery } from "@tanstack/react-query";
import clsx from "clsx";
import { ArrowRight, Box, Palette } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router";

import { api } from "@/api/client";
import { useAuth } from "@/auth/AuthContext";

type Mode = "maquette" | "couleurs";

interface Stats {
  total: number;
  by_compliance: { compliant: number; expiring: number; non_compliant: number };
  without_driver: number;
}

/** Accueil : tient sur un seul écran, sans défilement (hauteur = fenêtre moins l'en-tête). */
export function HomePage() {
  const { state } = useAuth();
  const [mode, setMode] = useState<Mode>("couleurs");
  const stats = useQuery({ queryKey: ["stats"], queryFn: () => api<Stats>("/stats/registry") });
  const firstName = state.user?.full_name.split(" ")[0];
  const s = stats.data;

  const cards = [
    {
      to: "/carte",
      tag: "En direct",
      tagClass: "text-teal-dark",
      title: "Carte 3D du parc",
      text: s ? `${s.total} véhicules suivis sur la carte` : "Positions et concentrations",
    },
    {
      to: "/registre?compliance=non_compliant",
      tag: "À traiter",
      tagClass: "text-bad-text",
      title: s ? `${s.by_compliance.non_compliant} non conformes` : "Non conformes",
      text: s ? `${s.by_compliance.expiring} expirent sous 30 jours` : "Documents à régulariser",
    },
    {
      to: "/controles",
      tag: "Terrain",
      tagClass: "text-sky-dark",
      title: "Contrôles des agents",
      text: "Synchronisés en temps réel",
    },
  ];

  return (
    <div className="mx-auto flex h-[calc(100dvh-80px)] min-h-[560px] w-full max-w-7xl flex-col gap-5 overflow-hidden px-8 pb-6">
      <section className="flex min-h-0 flex-1 items-center gap-6">
        <div className="flex w-[42%] shrink-0 flex-col gap-5">
          <p className="text-xs font-bold tracking-[0.12em] text-teal-dark uppercase">
            Commune urbaine de Toamasina{firstName ? ` · Bonjour ${firstName}` : ""}
          </p>
          <h1 className="font-display text-[clamp(38px,4.6vw,60px)] leading-[1.04] font-extrabold tracking-[-0.03em]">
            <span className="bg-[linear-gradient(transparent_62%,var(--color-teal-tint)_62%,var(--color-teal-tint)_90%,transparent_90%)]">
              Recenser,
            </span>{" "}
            réguler, anticiper.
          </h1>
          <p className="max-w-[420px] text-base leading-relaxed text-ink-2">
            Bajaja et cyclo-pousse de Toamasina : qui circule, avec quels papiers, et où.
          </p>
          <div className="flex flex-wrap items-center gap-6">
            <Link
              to="/carte"
              className="flex items-center gap-3.5 rounded-full bg-navy py-1.5 pr-1.5 pl-5.5 text-[13px] font-semibold tracking-wide text-white transition-colors hover:bg-navy-soft"
            >
              Ouvrir la carte en direct
              <span className="flex size-9 items-center justify-center rounded-full bg-white">
                <ArrowRight size={16} strokeWidth={2.2} className="text-navy" aria-hidden="true" />
              </span>
            </Link>
            <Link to="/registre" className="text-[13px] font-semibold tracking-wide text-sky-dark hover:text-navy">
              Consulter le registre
            </Link>
          </div>
        </div>

        <div className="flex h-full min-h-0 min-w-0 flex-1 flex-col items-center justify-center gap-2">
          <img
            src={mode === "couleurs" ? "/illustrations/toamasina-couleurs.svg" : "/illustrations/toamasina-maquette.svg"}
            alt="Rue de Toamasina en maquette 3D : bâtiments coloniaux, Bazar Be, front de mer et phare, bajaja et cyclo-pousse"
            className="min-h-0 w-full flex-1 object-contain"
          />
          <div
            role="group"
            aria-label="Rendu de la maquette"
            className="flex shrink-0 gap-1 rounded-full border border-line bg-white p-1 shadow-[0_8px_24px_rgba(15,31,61,0.07)]"
          >
            {(
              [
                { id: "maquette", label: "Maquette", Icon: Box },
                { id: "couleurs", label: "Couleurs", Icon: Palette },
              ] as const
            ).map(({ id, label, Icon }) => (
              <button
                key={id}
                type="button"
                aria-pressed={mode === id}
                onClick={() => setMode(id)}
                className={clsx(
                  "flex min-h-[38px] items-center gap-1.5 rounded-full px-4 text-xs font-semibold transition-colors",
                  mode === id ? "bg-navy text-white" : "text-ink-2 hover:text-navy",
                )}
              >
                <Icon size={14} aria-hidden="true" />
                {label}
              </button>
            ))}
          </div>
        </div>
      </section>

      <section className="grid shrink-0 grid-cols-3 gap-4">
        {cards.map((c) => (
          <Link
            key={c.to}
            to={c.to}
            className="group flex items-center justify-between gap-3 rounded-[20px] border border-[#E9ECF1] bg-white px-5 py-4 transition-colors hover:border-teal-dark"
          >
            <span className="flex min-w-0 flex-col gap-1">
              <span className={clsx("text-[11px] font-bold tracking-[0.1em] uppercase", c.tagClass)}>{c.tag}</span>
              <span className="truncate font-display text-lg font-bold">{c.title}</span>
              <span className="truncate text-[13px] text-muted">{c.text}</span>
            </span>
            <ArrowRight size={18} className="shrink-0 text-muted transition-transform group-hover:translate-x-1 group-hover:text-navy" aria-hidden="true" />
          </Link>
        ))}
      </section>
    </div>
  );
}