import { useQuery } from "@tanstack/react-query";
import clsx from "clsx";
import { Minus, TrendingDown, TrendingUp } from "lucide-react";
import { useMemo, useState } from "react";

import { analytics, monthLabel, TYPE_COLOR, TYPE_LABEL, type Trend, type VType } from "@/api/analytics";
import { LineChart } from "@/components/charts/LineChart";
import { BrandLoader } from "@/components/Loading";
import { ErrorNote, SearchBox, TableShell, Td, Th } from "@/components/ui/Table";

const HORIZONS = [1, 3, 6] as const;
type TypeChoice = VType | "both";
const TYPE_CHOICES: { id: TypeChoice; label: string }[] = [
  { id: "both", label: "Les deux" },
  { id: "bajaja", label: "Bajaja" },
  { id: "cyclo_pousse", label: "Cyclo-pousse" },
];

const TREND: Record<Trend, { label: string; Icon: typeof TrendingUp; cls: string }> = {
  hausse: { label: "Hausse", Icon: TrendingUp, cls: "bg-warn-bg text-warn-text" },
  stable: { label: "Stable", Icon: Minus, cls: "bg-canvas text-ink-2" },
  baisse: { label: "Baisse", Icon: TrendingDown, cls: "bg-ok-bg text-ok-text" },
};

const fmt = (n: number) => Math.round(n).toLocaleString("fr-FR");
const fmtPct = (n: number) => `${n >= 0 ? "+" : ""}${n.toLocaleString("fr-FR", { maximumFractionDigits: 1 })} %`;

interface Row {
  fokontany: string;
  quartier: string;
  arrondissement: string;
  current: number;
  pred: number;
  pct: number;
  trend: Trend;
}

function TrendBadge({ trend }: { trend: Trend }) {
  const { label, Icon, cls } = TREND[trend];
  return (
    <span className={clsx("inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-semibold", cls)}>
      <Icon size={13} aria-hidden="true" /> {label}
    </span>
  );
}

/** Hausse ou baisse du parc par fokontany (forêt aléatoire) : classement, détail d'une zone, facteurs du modèle. */
export function HausseView() {
  const [h, setH] = useState<(typeof HORIZONS)[number]>(3);
  const [type, setType] = useState<TypeChoice>("both");
  const [search, setSearch] = useState("");
  const [selected, setSelected] = useState<string | null>(null);
  const q = useQuery({ queryKey: ["analytics", "zone-growth"], queryFn: analytics.zoneGrowth, staleTime: 3_600_000 });
  const g = q.data;
  const hz = g?.available ? g.horizons[String(h)] : undefined;

  const rows = useMemo<Row[]>(() => {
    if (!hz) return [];
    const map = new Map<string, Row>();
    for (const z of hz.zones) {
      if (type !== "both" && z.type !== type) continue;
      const r = map.get(z.fokontany) ?? { fokontany: z.fokontany, quartier: z.quartier, arrondissement: z.arrondissement, current: 0, pred: 0, pct: 0, trend: "stable" as Trend };
      r.current += z.current;
      r.pred += z.pred;
      map.set(z.fokontany, r);
    }
    const th = hz.threshold_pct;
    return [...map.values()]
      .map((r) => {
        const pct = r.current ? (r.pred / r.current - 1) * 100 : 0;
        return { ...r, pct, trend: (pct >= th ? "hausse" : pct <= -th ? "baisse" : "stable") as Trend };
      })
      .sort((a, b) => b.pct - a.pct);
  }, [hz, type]);

  const counts = useMemo(() => {
    const c: Record<Trend, number> = { hausse: 0, stable: 0, baisse: 0 };
    rows.forEach((r) => c[r.trend]++);
    return c;
  }, [rows]);

  const shown = useMemo(() => {
    const s = search.trim().toLowerCase();
    return s ? rows.filter((r) => `${r.fokontany} ${r.quartier} ${r.arrondissement}`.toLowerCase().includes(s)) : rows;
  }, [rows, search]);

  const current = rows.find((r) => r.fokontany === selected) ?? rows[0];

  const chart = useMemo(() => {
    if (!g?.available || !hz || !current) return null;
    const types: VType[] = type === "both" ? ["bajaja", "cyclo_pousse"] : [type];
    const n = g.history_months.length;
    const hist = Array.from({ length: n }, (_, i) =>
      types.reduce((s, t) => s + (g.history[`${current.fokontany}|${t}`]?.[i] ?? 0), 0),
    );
    const labels = [...g.history_months.map((m) => monthLabel(m)), monthLabel(hz.target_month)];
    const color = type === "both" ? "#0F1F3D" : TYPE_COLOR[type];
    return {
      labels,
      divider: n - 1,
      series: [
        { name: "Recensement", color, values: [...hist, null] },
        {
          name: `Prévision à ${h} mois`,
          color: "#1FB6C1",
          dashed: true,
          values: [...Array(n - 1).fill(null), hist[n - 1], current.pred],
        },
      ],
    };
  }, [g, hz, current, type, h]);

  if (q.isLoading) {
    return (
      <BrandLoader label="Entraînement de la forêt aléatoire sur 3 horizons (≈ 10 s, une seule fois)…" />
    );
  }
  if (q.error) return <ErrorNote error={q.error} />;
  if (!g?.available || !hz) return <p className="text-sm text-muted">Aucune série mensuelle importée.</p>;

  const m = hz.metrics;
  const maxW = Math.max(...hz.importances.map((i) => i.weight), 0.001);

  return (
    <div className="stagger flex flex-col gap-5">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-[20px] bg-beige px-5 py-4 text-sm text-ink-2">
        <p className="max-w-3xl">
          <b className="text-navy">Forêt aléatoire</b> : pour chaque fokontany, variation du parc prévue d'ici{" "}
          {monthLabel(hz.target_month, true)}. Testé sur 12 mois jamais vus : tendance juste dans{" "}
          <b className="text-navy">{m.trend_accuracy_pct.toLocaleString("fr-FR")} %</b> des cas (contre{" "}
          {m.trend_accuracy_no_change_pct.toLocaleString("fr-FR")} % pour « rien ne change »), erreur moyenne{" "}
          <b className="text-navy">{m.mae_vehicles.toLocaleString("fr-FR")} véhicules</b> (contre {m.mae_no_change.toLocaleString("fr-FR")}).
          Seuil : ±{hz.threshold_pct} %. Données synthétiques.
        </p>
        <div className="flex flex-wrap gap-2">
          <div role="group" aria-label="Type" className="flex gap-1 rounded-full border border-line bg-white p-1">
            {TYPE_CHOICES.map((t) => (
              <button key={t.id} type="button" aria-pressed={type === t.id} onClick={() => setType(t.id)}
                className={clsx("min-h-9 rounded-full px-4 text-[13px] font-semibold", type === t.id ? "bg-navy text-white" : "text-ink-2 hover:text-navy")}>
                {t.label}
              </button>
            ))}
          </div>
          <div role="group" aria-label="Horizon" className="flex gap-1 rounded-full border border-line bg-white p-1">
            {HORIZONS.map((x) => (
              <button key={x} type="button" aria-pressed={h === x} onClick={() => setH(x)}
                className={clsx("min-h-9 rounded-full px-4 text-[13px] font-semibold", h === x ? "bg-navy text-white" : "text-ink-2 hover:text-navy")}>
                {x} mois
              </button>
            ))}
          </div>
        </div>
      </div>

      <section className="grid gap-4 sm:grid-cols-3">
        {(["hausse", "stable", "baisse"] as Trend[]).map((t) => {
          const { label, Icon } = TREND[t];
          return (
            <div key={t} className="flex items-center gap-4 rounded-[20px] border border-[#E9ECF1] bg-white px-5 py-4">
              <span className={clsx("flex size-11 items-center justify-center rounded-full", TREND[t].cls)}>
                <Icon size={20} aria-hidden="true" />
              </span>
              <div>
                <p className="text-[11px] font-bold tracking-[0.1em] text-muted uppercase">Fokontany en {label.toLowerCase()}</p>
                <p className="font-display text-[30px] leading-tight font-extrabold tabular-nums">{counts[t]}</p>
              </div>
            </div>
          );
        })}
      </section>

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
        <section className="flex flex-col gap-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-display text-xl font-bold">Classement des fokontany</h2>
            <div className="w-64">
              <SearchBox value={search} onChange={setSearch} placeholder="Fokontany, quartier…" />
            </div>
          </div>
          <TableShell>
            <thead>
              <tr>
                <Th>Fokontany</Th>
                <Th>Aujourd'hui</Th>
                <Th>Prévu</Th>
                <Th>Variation</Th>
                <Th>Tendance</Th>
              </tr>
            </thead>
            <tbody>
              {shown.map((r) => (
                <tr
                  key={r.fokontany}
                  onClick={() => setSelected(r.fokontany)}
                  className={clsx("cursor-pointer hover:bg-canvas", current?.fokontany === r.fokontany && "bg-canvas")}
                >
                  <Td>
                    <b className="text-navy">{r.fokontany}</b>
                    <span className="block text-xs text-muted">{r.quartier} · {r.arrondissement}</span>
                  </Td>
                  <Td className="tabular-nums">{fmt(r.current)}</Td>
                  <Td className="tabular-nums font-semibold">{fmt(r.pred)}</Td>
                  <Td className="tabular-nums">{fmtPct(r.pct)}</Td>
                  <Td><TrendBadge trend={r.trend} /></Td>
                </tr>
              ))}
            </tbody>
          </TableShell>
        </section>

        <aside className="flex flex-col gap-4">
          {current && chart && (
            <section className="rounded-[20px] border border-[#E9ECF1] bg-white p-5">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h2 className="font-display text-lg font-bold">{current.fokontany}</h2>
                  <p className="text-xs text-muted">
                    {current.quartier} · {current.arrondissement} · {type === "both" ? "bajaja et cyclo-pousse" : TYPE_LABEL[type].toLowerCase()}
                  </p>
                </div>
                <TrendBadge trend={current.trend} />
              </div>
              <p className="mt-3 text-sm text-ink-2">
                {fmt(current.current)} véhicules aujourd'hui, <b className="text-navy">{fmt(current.pred)}</b> prévus en{" "}
                {monthLabel(hz.target_month, true)} ({fmtPct(current.pct)}).
              </p>
              <div className="mt-3">
                <LineChart labels={chart.labels} series={chart.series} divider={chart.divider} height={200} />
              </div>
            </section>
          )}

          <section className="rounded-[20px] border border-[#E9ECF1] bg-white p-5">
            <h2 className="font-display text-base font-bold">Ce qui pèse le plus dans la prévision</h2>
            <p className="mt-1 text-xs text-muted">Importance des variables dans la forêt aléatoire, horizon {h} mois.</p>
            <ul className="mt-3 flex flex-col gap-2.5">
              {hz.importances.map((i) => (
                <li key={i.label} className="flex flex-col gap-1">
                  <div className="flex justify-between gap-2 text-[13px]">
                    <span className="text-ink">{i.label}</span>
                    <span className="tabular-nums text-muted">{Math.round(i.weight * 100)} %</span>
                  </div>
                  <span className="h-2 overflow-hidden rounded-full bg-canvas">
                    <span className="block h-full rounded-full bg-teal" style={{ width: `${(i.weight / maxW) * 100}%` }} />
                  </span>
                </li>
              ))}
            </ul>
          </section>
        </aside>
      </div>
    </div>
  );
}
