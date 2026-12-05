import { useQuery } from "@tanstack/react-query";
import clsx from "clsx";
import { useMemo, useState } from "react";

import { analytics, monthLabel, TYPE_LABEL, type SimSeries, type VType } from "@/api/analytics";
import { LineChart } from "@/components/charts/LineChart";
import { ErrorNote, TableShell, Td, Th } from "@/components/ui/Table";

const HORIZON = 12;
const fmt = (n: number) => Math.round(n).toLocaleString("fr-FR");

interface Scenario {
  id: string;
  name: string;
  color: string;
  extra: number; // nouvelles autorisations accordées au mois 1
  freeze: boolean; // gel : plus aucune nouvelle immatriculation
}

const PRESETS: Scenario[] = [
  { id: "base", name: "Situation actuelle", color: "#0F1F3D", extra: 0, freeze: false },
  { id: "p10", name: "+10 autorisations", color: "#1FB6C1", extra: 10, freeze: false },
  { id: "p30", name: "+30 autorisations", color: "#3BA3E0", extra: 30, freeze: false },
  { id: "p100", name: "+100 autorisations", color: "#8E6BBF", extra: 100, freeze: false },
  { id: "gel", name: "Gel des autorisations", color: "#7A8B99", extra: 0, freeze: true },
];

type TypeChoice = VType | "both";

/**
 * Simulateur de régulation (règles, pas d'apprentissage automatique, comme demandé) :
 *   F(t+1) = F(t) + N(t) − R(t)
 * F : parc ; N : nouvelles entrées (moyenne des 12 derniers mois, 0 en cas de gel, + autorisations du scénario au mois 1) ;
 * R : retraits (moyenne des 12 derniers mois). Les nouvelles autorisations sont réparties dans la zone choisie,
 * au prorata du parc actuel du type choisi.
 */
function simulate(series: SimSeries[], sc: Scenario, type: TypeChoice, zone: string) {
  const inZone = (s: SimSeries) => !zone || s.arrondissement === zone || s.quartier === zone || s.fokontany === zone;
  const targets = series.filter((s) => inZone(s) && (type === "both" || s.type === type));
  const base = targets.reduce((a, s) => a + s.current, 0) || 1;
  const finals = new Map<SimSeries, number>();
  const totals = Array(HORIZON + 1).fill(0);
  for (const s of series) {
    let f = s.current;
    totals[0] += f;
    const share = targets.includes(s) ? (sc.extra * s.current) / base : 0;
    for (let t = 1; t <= HORIZON; t++) {
      const n = (sc.freeze ? 0 : s.mean_new) + (t === 1 ? share : 0);
      f = Math.max(0, f + n - s.mean_retired);
      totals[t] += f;
    }
    finals.set(s, f);
  }
  return { totals, finals };
}

export function SimulateurView() {
  const q = useQuery({ queryKey: ["analytics", "simulation"], queryFn: analytics.simulationBase, staleTime: 3_600_000 });
  const [type, setType] = useState<TypeChoice>("bajaja");
  const [zone, setZone] = useState("");
  const [extra, setExtra] = useState(50);
  const [freeze, setFreeze] = useState(false);

  const series = q.data?.series ?? [];
  const zones = useMemo(() => {
    const arr = [...new Set(series.map((s) => s.arrondissement))].sort();
    const qua = [...new Set(series.map((s) => s.quartier))].sort();
    return { arr, qua };
  }, [series]);
  const hasCapacity = series.some((s) => s.reference_capacity);

  const scenarios: Scenario[] = [...PRESETS, { id: "custom", name: "Votre scénario", color: "#D9822B", extra, freeze }];
  const results = useMemo(
    () => scenarios.map((sc) => ({ sc, ...simulate(series, sc, type, zone) })),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [series, type, zone, extra, freeze],
  );

  if (q.error) return <ErrorNote error={q.error} />;
  if (!q.data) return <p className="text-sm text-muted">Chargement…</p>;

  const start = q.data.last_month!;
  const labels = Array.from({ length: HORIZON + 1 }, (_, i) => {
    const d = new Date(`${start}T12:00:00`);
    d.setMonth(d.getMonth() + i);
    return monthLabel(d.toISOString());
  });
  const baseline = results[0].totals[HORIZON];
  const custom = results[results.length - 1];

  // Détail du scénario personnalisé par arrondissement
  const byArr = zones.arr.map((a) => {
    const rows = series.filter((s) => s.arrondissement === a && (type === "both" || s.type === type));
    const now = rows.reduce((s, r) => s + r.current, 0);
    const base = rows.reduce((s, r) => s + results[0].finals.get(r)!, 0);
    const sim = rows.reduce((s, r) => s + custom.finals.get(r)!, 0);
    return { a, now, base, sim };
  });

  return (
    <div className="flex flex-col gap-5">
      <p className="rounded-[20px] bg-beige px-5 py-4 text-sm text-ink-2">
        <b className="text-navy">Simulateur à base de règles</b> : F(t+1) = F(t) + N(t) − R(t), avec les entrées N et les retraits R moyens
        des 12 derniers mois de chaque fokontany. Ce n'est pas une prévision : il compare des choix de régulation.
        {!hasCapacity && " La Commune n'a pas encore fourni de capacité de référence par zone : aucun indicateur de pression n'est calculé."}
      </p>

      {/* Réglages du scénario personnalisé */}
      <section className="grid gap-4 rounded-[20px] border border-[#E9ECF1] bg-white p-5 md:grid-cols-4">
        <label className="flex flex-col gap-1.5 text-[13px] font-semibold">
          Type de véhicule
          <select value={type} onChange={(e) => setType(e.target.value as TypeChoice)} className="min-h-10 rounded-[10px] border border-[#D5DAE1] bg-white px-2.5 font-normal">
            <option value="bajaja">Bajaja</option>
            <option value="cyclo_pousse">Cyclo-pousse</option>
            <option value="both">Les deux</option>
          </select>
        </label>
        <label className="flex flex-col gap-1.5 text-[13px] font-semibold">
          Zone des nouvelles autorisations
          <select value={zone} onChange={(e) => setZone(e.target.value)} className="min-h-10 rounded-[10px] border border-[#D5DAE1] bg-white px-2.5 font-normal">
            <option value="">Toute la commune</option>
            <optgroup label="Arrondissements">{zones.arr.map((a) => <option key={a} value={a}>{a}</option>)}</optgroup>
            <optgroup label="Quartiers">{zones.qua.map((x) => <option key={x} value={x}>{x}</option>)}</optgroup>
          </select>
        </label>
        <label className="flex flex-col gap-1.5 text-[13px] font-semibold">
          Nouvelles autorisations : <span className="font-display text-lg text-navy">{extra}</span>
          <input type="range" min={0} max={300} step={5} value={extra} onChange={(e) => setExtra(Number(e.target.value))} className="accent-navy" />
        </label>
        <label className="flex cursor-pointer items-center gap-2.5 self-end pb-2 text-[13px] font-semibold">
          <input type="checkbox" checked={freeze} onChange={(e) => setFreeze(e.target.checked)} className="size-4 accent-navy" />
          Geler les immatriculations habituelles
        </label>
      </section>

      <section className="rounded-[20px] border border-[#E9ECF1] bg-white p-5">
        <h2 className="mb-3 font-display text-base font-bold">
          Parc {type === "both" ? "total" : TYPE_LABEL[type].toLowerCase()} selon le scénario, sur 12 mois
        </h2>
        <LineChart
          labels={labels}
          height={260}
          series={results.map((r) => ({
            name: r.sc.name,
            color: r.sc.color,
            dashed: r.sc.id !== "custom" && r.sc.id !== "base",
            values: r.totals,
          }))}
        />
        <p className="mt-2 text-xs text-muted">Le graphique montre tout le parc de la commune ; les autorisations s'appliquent au type et à la zone choisis.</p>
      </section>

      <div className="grid gap-4 lg:grid-cols-2">
        <TableShell>
          <thead>
            <tr>
              <Th>Scénario</Th>
              <Th>Parc dans 12 mois</Th>
              <Th>Écart avec la situation actuelle</Th>
            </tr>
          </thead>
          <tbody>
            {results.map((r) => {
              const v = r.totals[HORIZON];
              const d = v - baseline;
              return (
                <tr key={r.sc.id} className={clsx(r.sc.id === "custom" && "bg-warn-bg/40")}>
                  <Td>
                    <span className="flex items-center gap-2 font-semibold">
                      <span className="size-2.5 rounded-full" style={{ background: r.sc.color }} /> {r.sc.name}
                    </span>
                  </Td>
                  <Td className="tabular-nums font-semibold">{fmt(v)}</Td>
                  <Td className="tabular-nums">{r.sc.id === "base" ? "—" : `${d >= 0 ? "+" : ""}${fmt(d)} véhicules`}</Td>
                </tr>
              );
            })}
          </tbody>
        </TableShell>

        <TableShell>
          <thead>
            <tr>
              <Th>Arrondissement ({type === "both" ? "tous types" : TYPE_LABEL[type]})</Th>
              <Th>Aujourd'hui</Th>
              <Th>Situation actuelle</Th>
              <Th>Votre scénario</Th>
            </tr>
          </thead>
          <tbody>
            {byArr.map((r) => (
              <tr key={r.a}>
                <Td className="font-semibold text-navy">{r.a}</Td>
                <Td className="tabular-nums">{fmt(r.now)}</Td>
                <Td className="tabular-nums">{fmt(r.base)}</Td>
                <Td className="tabular-nums font-semibold">
                  {fmt(r.sim)} <span className="text-xs text-muted">({r.sim - r.base >= 0 ? "+" : ""}{fmt(r.sim - r.base)})</span>
                </Td>
              </tr>
            ))}
          </tbody>
        </TableShell>
      </div>
    </div>
  );
}
