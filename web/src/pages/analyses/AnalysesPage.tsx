import clsx from "clsx";
import { AlertTriangle, Lightbulb, LineChart, SlidersHorizontal, TrendingUp } from "lucide-react";
import { useSearchParams } from "react-router";

import { AnomaliesView } from "@/pages/analyses/AnomaliesView";
import { DecisionView } from "@/pages/analyses/DecisionView";
import { HausseView } from "@/pages/analyses/HausseView";
import { PrevisionView } from "@/pages/analyses/PrevisionView";
import { SimulateurView } from "@/pages/analyses/SimulateurView";

const TABS = [
  { id: "decision", label: "Aide à la décision", Icon: Lightbulb },
  { id: "anomalies", label: "Anomalies", Icon: AlertTriangle },
  { id: "prevision", label: "Prévision", Icon: LineChart },
  { id: "hausse", label: "Hausse par zone", Icon: TrendingUp },
  { id: "simulateur", label: "Simulateur", Icon: SlidersHorizontal },
] as const;
type Tab = (typeof TABS)[number]["id"];

/** Analyses : aide à la décision (profils de zones et mesures proposées), anomalies (registre + séries), prévision du parc, hausse par zone, simulateur de régulation. */
export function AnalysesPage() {
  const [params, setParams] = useSearchParams();
  const tab = (TABS.find((t) => t.id === params.get("onglet"))?.id ?? "decision") as Tab;

  return (
    <div className="mx-auto flex w-full max-w-7xl flex-col gap-5 px-8 pb-10">
      <header className="flex flex-wrap items-end justify-between gap-4 pt-2">
        <div>
          <p className="text-xs font-bold tracking-[0.12em] text-teal-dark uppercase">Données de la Commune</p>
          <h1 className="font-display text-3xl font-extrabold tracking-tight">Analyses</h1>
        </div>
        <div role="tablist" aria-label="Analyses" className="flex gap-1 rounded-full border border-line bg-white p-1">
          {TABS.map(({ id, label, Icon }) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={tab === id}
              onClick={() => setParams({ onglet: id }, { replace: true })}
              className={clsx(
                "flex min-h-10 items-center gap-2 rounded-full px-5 text-[13px] font-semibold transition-colors",
                tab === id ? "bg-navy text-white" : "text-ink-2 hover:text-navy",
              )}
            >
              <Icon size={15} aria-hidden="true" />
              {label}
            </button>
          ))}
        </div>
      </header>

      {tab === "anomalies" && <AnomaliesView />}
      {tab === "decision" && <DecisionView />}
      {tab === "prevision" && <PrevisionView />}
      {tab === "hausse" && <HausseView />}
      {tab === "simulateur" && <SimulateurView />}
    </div>
  );
}
