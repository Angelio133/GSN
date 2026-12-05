import { useQuery } from "@tanstack/react-query";
import clsx from "clsx";
import { useMemo, useState } from "react";

import { analytics, monthLabel, TYPE_COLOR, TYPE_LABEL, type VType } from "@/api/analytics";
import { LineChart } from "@/components/charts/LineChart";
import { BrandLoader } from "@/components/Loading";
import { ErrorNote, TableShell, Td, Th } from "@/components/ui/Table";

const HORIZONS = [1, 3, 6, 12] as const;
const TYPES: VType[] = ["bajaja", "cyclo_pousse"];
type Level = "arrondissement" | "quartier" | "fokontany";

const fmt = (n: number) => Math.round(n).toLocaleString("fr-FR");
const pct = (a: number, b: number) => (b ? ((a / b - 1) * 100) : 0);

/** Prévision du parc à 1, 3, 6 et 12 mois (modèle Ridge de l'équipe data, prolongé mois après mois). */
export function PrevisionView() {
  const [h, setH] = useState<(typeof HORIZONS)[number]>(3);
  const [level, setLevel] = useState<Level>("arrondissement");
  const q = useQuery({ queryKey: ["analytics", "forecast"], queryFn: analytics.forecast, staleTime: 3_600_000 });
  const f = q.data;

  const months = useMemo(() => (f?.available ? [...new Set(f.forecast.map((r) => r.month))].sort() : []), [f]);
  const target = months[h - 1];

  const totals = useMemo(() => {
    if (!f?.available || !target) return null;
    const cur = Object.fromEntries(TYPES.map((t) => [t, f.current.filter((r) => r.type === t).reduce((s, r) => s + r.count, 0)]));
    const at = (t: VType, k: "pred" | "low" | "high") => f.forecast.filter((r) => r.month === target && r.type === t).reduce((s, r) => s + r[k], 0);
    return TYPES.map((t) => ({ t, cur: cur[t], pred: at(t, "pred"), low: at(t, "low"), high: at(t, "high") }));
  }, [f, target]);

  const chart = useMemo(() => {
    if (!f?.available) return null;
    const hist = f.history.slice(-24);
    const labels = [...hist.map((r) => monthLabel(r.month)), ...months.map((m) => monthLabel(m))];
    const series = TYPES.flatMap((t) => {
      const fut = months.map((m) => f.forecast.filter((r) => r.month === m && r.type === t));
      const sum = (k: "pred" | "low" | "high") => fut.map((rows) => rows.reduce((s, r) => s + r[k], 0));
      const histVals = hist.map((r) => r[t]);
      const pad = Array(hist.length - 1).fill(null);
      return [
        { name: `${TYPE_LABEL[t]} (recensement)`, color: TYPE_COLOR[t], values: [...histVals, ...Array(months.length).fill(null)] },
        {
          name: `${TYPE_LABEL[t]} (prévision)`, color: TYPE_COLOR[t], dashed: true,
          values: [...pad, histVals[histVals.length - 1], ...sum("pred")],
          band: { low: [...pad, histVals[histVals.length - 1], ...sum("low")], high: [...pad, histVals[histVals.length - 1], ...sum("high")] },
        },
      ];
    });
    return { labels, series, divider: hist.length - 1 };
  }, [f, months]);

  const table = useMemo(() => {
    if (!f?.available || !target) return [];
    const map = new Map<string, { name: string; parent: string; cur: Record<VType, number>; pred: Record<VType, number> }>();
    const key = (r: { arrondissement: string; quartier: string; fokontany: string }) => r[level];
    const parent = (r: { arrondissement: string; quartier: string }) => (level === "arrondissement" ? "" : level === "quartier" ? r.arrondissement : `${r.quartier} · ${r.arrondissement}`);
    for (const r of f.current) {
      const e = map.get(key(r)) ?? { name: key(r), parent: parent(r), cur: { bajaja: 0, cyclo_pousse: 0 }, pred: { bajaja: 0, cyclo_pousse: 0 } };
      e.cur[r.type] += r.count;
      map.set(key(r), e);
    }
    for (const r of f.forecast.filter((x) => x.month === target)) map.get(key(r))!.pred[r.type] += r.pred;
    return [...map.values()].sort((a, b) => b.cur.bajaja + b.cur.cyclo_pousse - (a.cur.bajaja + a.cur.cyclo_pousse));
  }, [f, target, level]);

  if (q.isLoading) {
    return (
      <BrandLoader label="Entraînement du modèle et calcul des prévisions (≈ 10 s, une seule fois)…" />
    );
  }
  if (q.error) return <ErrorNote error={q.error} />;
  if (!f?.available) return <p className="text-sm text-muted">Aucune série mensuelle importée.</p>;

  return (
    <div className="stagger flex flex-col gap-5">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-[20px] bg-beige px-5 py-4 text-sm text-ink-2">
        <p>
          <b className="text-navy">Modèle de l'équipe data</b> : {f.model}. Sur les 12 derniers mois jamais vus à l'entraînement : erreur moyenne{" "}
          <b className="text-navy">{f.metrics.mape_pct.toLocaleString("fr-FR")} %</b> par fokontany, soit {f.metrics.mae.toLocaleString("fr-FR")} véhicule ;{" "}
          {f.metrics.skill_vs_naive_pct.toLocaleString("fr-FR")} % plus précis que « parc inchangé ». Données synthétiques.
        </p>
        <div role="group" aria-label="Horizon" className="flex gap-1 rounded-full border border-line bg-white p-1">
          {HORIZONS.map((x) => (
            <button key={x} type="button" aria-pressed={h === x} onClick={() => setH(x)}
              className={clsx("min-h-9 rounded-full px-4 text-[13px] font-semibold", h === x ? "bg-navy text-white" : "text-ink-2 hover:text-navy")}>
              {x} mois
            </button>
          ))}
        </div>
      </div>

      <section className="grid gap-4 md:grid-cols-3">
        {totals?.map((r) => (
          <div key={r.t} className="flex flex-col gap-1 rounded-[20px] border border-[#E9ECF1] bg-white px-5 py-4">
            <span className="flex items-center gap-2 text-[11px] font-bold tracking-[0.1em] text-muted uppercase">
              <span className="size-2.5 rounded-full border-2" style={{ borderColor: TYPE_COLOR[r.t] }} /> {TYPE_LABEL[r.t]} en {monthLabel(target!, true)}
            </span>
            <span className="font-display text-[34px] leading-tight font-extrabold tabular-nums">{fmt(r.pred)}</span>
            <span className="text-[13px] text-ink-2">
              aujourd'hui {fmt(r.cur)} ({pct(r.pred, r.cur) >= 0 ? "+" : ""}{pct(r.pred, r.cur).toFixed(1)} %) · fourchette {fmt(r.low)} – {fmt(r.high)}
            </span>
          </div>
        ))}
        {totals && (
          <div className="flex flex-col gap-1 rounded-[20px] bg-navy px-5 py-4 text-white">
            <span className="text-[11px] font-bold tracking-[0.1em] text-teal-tint uppercase">Parc total en {monthLabel(target!, true)}</span>
            <span className="font-display text-[34px] leading-tight font-extrabold tabular-nums">{fmt(totals.reduce((s, r) => s + r.pred, 0))}</span>
            <span className="text-[13px] text-white/70">aujourd'hui {fmt(totals.reduce((s, r) => s + r.cur, 0))} véhicules</span>
          </div>
        )}
      </section>

      {chart && (
        <section className="rounded-[20px] border border-[#E9ECF1] bg-white p-5">
          <h2 className="mb-3 font-display text-base font-bold">Parc de la commune : 24 derniers mois et 12 mois prévus</h2>
          <LineChart labels={chart.labels} series={chart.series} divider={chart.divider} height={280} />
          <p className="mt-2 text-xs text-muted">Zone colorée : fourchette à 80 %, qui s'élargit avec l'horizon. Au-delà de 3 mois, la prévision est indicative.</p>
        </section>
      )}

      <section className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-display text-xl font-bold">Par zone, dans {h} mois</h2>
          <div role="group" aria-label="Niveau" className="flex gap-1 rounded-full border border-line bg-white p-1">
            {(["arrondissement", "quartier", "fokontany"] as Level[]).map((l) => (
              <button key={l} type="button" aria-pressed={level === l} onClick={() => setLevel(l)}
                className={clsx("min-h-9 rounded-full px-4 text-[13px] font-semibold capitalize", level === l ? "bg-navy text-white" : "text-ink-2 hover:text-navy")}>
                {l}
              </button>
            ))}
          </div>
        </div>
        <TableShell>
          <thead>
            <tr>
              <Th className="capitalize">{level}</Th>
              <Th>Bajaja aujourd'hui → prévu</Th>
              <Th>Cyclo-pousse aujourd'hui → prévu</Th>
              <Th>Total</Th>
            </tr>
          </thead>
          <tbody>
            {table.map((r) => {
              const cur = r.cur.bajaja + r.cur.cyclo_pousse;
              const pred = r.pred.bajaja + r.pred.cyclo_pousse;
              const p = pct(pred, cur);
              return (
                <tr key={r.name} className="hover:bg-canvas">
                  <Td><b className="text-navy">{r.name}</b>{r.parent && <span className="block text-xs text-muted">{r.parent}</span>}</Td>
                  <Td className="tabular-nums">{fmt(r.cur.bajaja)} → <b>{fmt(r.pred.bajaja)}</b></Td>
                  <Td className="tabular-nums">{fmt(r.cur.cyclo_pousse)} → <b>{fmt(r.pred.cyclo_pousse)}</b></Td>
                  <Td className="tabular-nums">
                    {fmt(pred)} <span className={clsx("text-xs font-semibold", p > 0.5 ? "text-warn-text" : p < -0.5 ? "text-sky-dark" : "text-muted")}>({p >= 0 ? "+" : ""}{p.toFixed(1)} %)</span>
                  </Td>
                </tr>
              );
            })}
          </tbody>
        </TableShell>
      </section>
    </div>
  );
}
