import { useQuery } from "@tanstack/react-query";
import clsx from "clsx";
import { AlertTriangle, ArrowRight, MessageSquare, Minus, TrendingDown, TrendingUp } from "lucide-react";
import { useState, type ReactNode } from "react";
import { Link } from "react-router";

import { analytics, monthLabel, TYPE_COLOR, TYPE_LABEL, type VType } from "@/api/analytics";
import { INCIDENT_LABEL, type Dashboard, type DayRow, type ZoneRow } from "@/api/dashboard";

/* Couleurs de statut (les mêmes que la carte et les badges), toujours accompagnées d'un libellé */
const STATUS = [
  { key: "compliant", label: "Conformes", color: "var(--color-ok)" },
  { key: "expiring", label: "Expirent sous 30 j", color: "var(--color-warn)" },
  { key: "non_compliant", label: "Non conformes", color: "var(--color-bad)" },
] as const;

const RESULTS = [
  { key: "ok", label: "En règle", color: "var(--color-ok)" },
  { key: "warning", label: "Avertissement", color: "var(--color-warn)" },
  { key: "offense", label: "Infraction", color: "var(--color-bad)" },
] as const;

const pct = (n: number, total: number) => (total ? Math.round((n / total) * 100) : 0);
const dayLabel = (iso: string) =>
  new Date(`${iso}T12:00:00`).toLocaleDateString("fr-FR", { day: "numeric", month: "short" });

export function StatsView({ data, onAsk }: { data: Dashboard; onAsk: (question?: string) => void }) {
  const c = data.by_compliance;
  const e = data.expiring_docs;

  return (
    <div className="stagger flex flex-col gap-5">
      {/* Chiffres clés */}
      <section className="grid grid-cols-2 gap-4 lg:grid-cols-4" aria-label="Chiffres clés">
        <Kpi to="/registre" label="Véhicules en service" value={data.total}
             detail={`${data.by_type.bajaja} bajaja · ${data.by_type.cyclo_pousse} cyclo-pousse`} />
        <Kpi to="/registre?compliance=non_compliant" label="Non conformes" value={c.non_compliant} tone="bad"
             detail={`${pct(c.non_compliant, data.total)} % du parc`} />
        <Kpi to="/registre?compliance=expiring" label="Expirent sous 30 jours" value={c.expiring} tone="warn"
             detail={`${data.unpaid_patents} patente(s) impayée(s)`} />
        <Kpi to="/controles" label="Signalements ouverts" value={data.incidents_open} tone={data.incidents_open ? "bad" : undefined}
             detail={`${data.without_driver} véhicule(s) sans conducteur`} />
      </section>

      <section className="grid items-start gap-4 lg:grid-cols-[1.15fr_1fr]">
        <Card title="Conformité par quartier" legend={STATUS}>
          <ZoneChart rows={data.by_zone} />
        </Card>
        <div className="flex flex-col gap-4">
          <Card title="Contrôles des 14 derniers jours" legend={RESULTS}>
            <InspectionsChart days={data.inspections} />
          </Card>
          {data.by_type_compliance && (
            <Card title="Conformité par type de véhicule">
              <TypeCompliance data={data.by_type_compliance} />
            </Card>
          )}
          <TrendCard />
        </div>
      </section>

      <section className="grid gap-4 lg:grid-cols-3">
        <Card title="Échéances sous 30 jours">
          <ul className="flex flex-col">
            {[
              { label: "Autorisations d'exploitation", n: e.authorization },
              { label: "Patentes", n: e.patent },
              { label: "Certificats de capacité", n: e.capacity_certificate },
              { label: "Patentes impayées", n: data.unpaid_patents, bad: true },
            ].map((r) => (
              <li key={r.label} className="flex items-center justify-between border-b border-[#F0F2F5] py-2.5 text-[13px] last:border-0">
                <span className="text-ink-2">{r.label}</span>
                <span className={clsx("font-display text-lg font-bold tabular-nums", r.n > 0 && (r.bad ? "text-bad-text" : "text-warn-text"))}>
                  {r.n}
                </span>
              </li>
            ))}
          </ul>
          <Link to="/registre?compliance=expiring" className="mt-3 inline-flex items-center gap-1.5 text-[13px] font-semibold text-sky-dark hover:text-navy">
            Voir les véhicules concernés <ArrowRight size={14} aria-hidden="true" />
          </Link>
        </Card>

        <Card title="Derniers signalements">
          {data.recent_incidents.length === 0 ? (
            <p className="py-6 text-center text-[13px] text-muted">Aucun signalement pour le moment.</p>
          ) : (
            <ul className="flex flex-col">
              {data.recent_incidents.map((i) => (
                <li key={i.id} className="flex gap-3 border-b border-[#F0F2F5] py-2.5 last:border-0">
                  <AlertTriangle size={16} className={clsx("mt-0.5 shrink-0", i.status === "closed" ? "text-muted" : "text-bad")} aria-hidden="true" />
                  <span className="min-w-0 flex-1 text-[13px]">
                    <span className="font-semibold">{INCIDENT_LABEL[i.kind]}</span>
                    {i.plate && <span className="text-muted"> · {i.plate}</span>}
                    <span className="block truncate text-ink-2">{i.description}</span>
                  </span>
                  <span className="shrink-0 text-xs text-muted">{new Date(i.created_at).toLocaleDateString("fr-FR")}</span>
                </li>
              ))}
            </ul>
          )}
        </Card>

        {/* Passerelle vers l'assistant */}
        <div className="flex flex-col justify-between gap-4 rounded-[20px] bg-navy p-5 text-white">
          <div>
            <MessageSquare size={20} className="text-teal-tint" aria-hidden="true" />
            <h2 className="mt-3 font-display text-lg font-bold">Une question sur ces chiffres ?</h2>
            <p className="mt-1 text-[13px] text-white/70">L'assistant répond à partir du registre, en français ou en malagasy, avec la réponse lue à voix haute.</p>
          </div>
          <div className="flex flex-col gap-2">
            {["Quel quartier a le plus de non conformes ?", "Quels documents expirent ce mois-ci ?"].map((q) => (
              <button key={q} type="button" onClick={() => onAsk(q)}
                      className="rounded-xl bg-white/10 px-3 py-2 text-left text-[13px] transition-colors hover:bg-white/20">
                {q}
              </button>
            ))}
            <button type="button" onClick={() => onAsk()}
                    className="mt-1 flex items-center justify-center gap-2 rounded-full bg-white py-2.5 text-[13px] font-semibold text-navy hover:bg-teal-tint">
              Ouvrir l'assistant <ArrowRight size={14} aria-hidden="true" />
            </button>
          </div>
        </div>
      </section>
    </div>
  );
}

function Kpi({ to, label, value, detail, tone }: { to: string; label: string; value: number; detail: string; tone?: "bad" | "warn" }) {
  return (
    <Link to={to} className="group flex flex-col gap-1 rounded-[20px] border border-[#E9ECF1] bg-white px-5 py-4 transition-colors hover:border-teal-dark">
      <span className="flex items-center justify-between text-[11px] font-bold tracking-[0.1em] text-muted uppercase">
        {label}
        <ArrowRight size={14} className="transition-transform group-hover:translate-x-0.5 group-hover:text-navy" aria-hidden="true" />
      </span>
      <span className={clsx("font-display text-[34px] leading-tight font-extrabold tabular-nums",
                            tone === "bad" ? "text-bad-text" : tone === "warn" ? "text-warn-text" : "text-navy")}>
        {value}
      </span>
      <span className="text-[13px] text-ink-2">{detail}</span>
    </Link>
  );
}

function Card({ title, legend, children }: { title: string; legend?: readonly { key: string; label: string; color: string }[]; children: ReactNode }) {
  return (
    <section className="flex flex-col rounded-[20px] border border-[#E9ECF1] bg-white p-5">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-display text-base font-bold">{title}</h2>
        {legend && (
          <ul className="flex flex-wrap gap-3 text-xs text-ink-2">
            {legend.map((l) => (
              <li key={l.key} className="flex items-center gap-1.5">
                <span className="size-2.5 rounded-[3px]" style={{ background: l.color }} aria-hidden="true" />
                {l.label}
              </li>
            ))}
          </ul>
        )}
      </div>
      {children}
    </section>
  );
}

/** Barres horizontales empilées : une ligne par quartier, longueur proportionnelle au nombre de véhicules. */
const ZONE_ROWS = 12;

function ZoneChart({ rows: all }: { rows: ZoneRow[] }) {
  const [hover, setHover] = useState<string | null>(null);
  const [expanded, setExpanded] = useState(false);
  const rows = expanded ? all : all.slice(0, ZONE_ROWS);
  const max = Math.max(1, ...rows.map((r) => r.total));
  if (rows.length === 0) return <p className="py-6 text-center text-[13px] text-muted">Aucun véhicule recensé.</p>;

  return (
    <>
      <ul className="flex flex-col gap-1" onMouseLeave={() => setHover(null)}>
        {rows.map((r) => (
          <li
            key={r.zone}
            onMouseEnter={() => setHover(r.zone)}
            className={clsx("relative grid grid-cols-[110px_1fr_36px] items-center gap-3 rounded-lg px-1.5 py-1.5", hover === r.zone && "bg-canvas")}
          >
            <span className="truncate text-[13px] font-medium">{r.zone}</span>
            <span className="flex h-3.5 gap-[2px]" style={{ width: `${(r.total / max) * 100}%` }}>
              {STATUS.map((s) =>
                r[s.key] > 0 ? (
                  <span key={s.key} className="h-full rounded-[4px]" style={{ flexGrow: r[s.key], background: s.color }} />
                ) : null,
              )}
            </span>
            <span className="text-right text-[13px] font-semibold tabular-nums">{r.total}</span>
            {hover === r.zone && (
              <span role="tooltip" className="pointer-events-none absolute top-full left-[120px] z-10 mt-1 rounded-xl bg-navy px-3 py-2 text-xs text-white shadow-lg">
                <b className="block">{r.zone}</b>
                {STATUS.map((s) => (
                  <span key={s.key} className="flex items-center gap-1.5">
                    <span className="size-2 rounded-[2px]" style={{ background: s.color }} />
                    {s.label} : {r[s.key]}
                  </span>
                ))}
              </span>
            )}
          </li>
        ))}
      </ul>
      {all.length > ZONE_ROWS && (
        <button type="button" onClick={() => setExpanded((v) => !v)}
                className="mt-2 self-start text-[13px] font-semibold text-sky-dark hover:text-navy">
          {expanded ? "Afficher les 12 premiers" : `Afficher les ${all.length} quartiers`}
        </button>
      )}
      <table className="sr-only">
        <caption>Conformité par quartier</caption>
        <thead><tr><th>Quartier</th><th>Conformes</th><th>Expirent</th><th>Non conformes</th><th>Total</th></tr></thead>
        <tbody>{all.map((r) => <tr key={r.zone}><td>{r.zone}</td><td>{r.compliant}</td><td>{r.expiring}</td><td>{r.non_compliant}</td><td>{r.total}</td></tr>)}</tbody>
      </table>
    </>
  );
}

/** Colonnes empilées par jour : en règle, avertissements, infractions. */
function InspectionsChart({ days }: { days: DayRow[] }) {
  const [hover, setHover] = useState<number | null>(null);
  const totals = days.map((d) => d.ok + d.warning + d.offense);
  const max = Math.max(...totals);

  if (max === 0) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-1 rounded-xl bg-canvas py-10 text-center">
        <p className="text-[13px] font-semibold">Aucun contrôle enregistré sur la période</p>
        <p className="max-w-xs text-xs text-muted">Les contrôles saisis par les agents sur l'application mobile apparaîtront ici dès leur synchronisation.</p>
      </div>
    );
  }

  const top = Math.max(4, Math.ceil(max / 4) * 4);
  const H = 170;

  return (
    <>
      <div className="relative flex gap-2" onMouseLeave={() => setHover(null)}>
        {/* Axe vertical discret */}
        <div className="relative w-6 shrink-0 text-right text-[11px] text-muted" style={{ height: H }}>
          {[0, 0.5, 1].map((f) => (
            <span key={f} className="absolute right-0 -translate-y-1/2 tabular-nums" style={{ top: H - f * H }}>{Math.round(top * f)}</span>
          ))}
        </div>
        <div className="relative flex-1">
          {[0, 0.5, 1].map((f) => (
            <span key={f} className="absolute right-0 left-0 border-t border-[#EEF0F3]" style={{ top: H - f * H }} />
          ))}
          <div className="relative flex items-end gap-1.5" style={{ height: H }}>
            {days.map((d, i) => (
              <button
                key={d.day}
                type="button"
                onMouseEnter={() => setHover(i)}
                onFocus={() => setHover(i)}
                aria-label={`${dayLabel(d.day)} : ${totals[i]} contrôles`}
                className={clsx("flex h-full flex-1 flex-col-reverse items-stretch gap-[2px] rounded-md", hover === i && "bg-canvas")}
              >
                {RESULTS.map((r) =>
                  d[r.key] > 0 ? (
                    <span key={r.key} className="rounded-[4px]" style={{ height: (d[r.key] / top) * H, background: r.color }} />
                  ) : null,
                )}
              </button>
            ))}
          </div>
          <div className="mt-1.5 flex gap-1.5 text-[11px] text-muted">
            {days.map((d, i) => (
              <span key={d.day} className="flex-1 text-center">{i % 2 === 1 ? dayLabel(d.day) : ""}</span>
            ))}
          </div>
          {hover !== null && (
            <span
              role="tooltip"
              className="pointer-events-none absolute top-0 z-10 rounded-xl bg-navy px-3 py-2 text-xs text-white shadow-lg"
              style={{ left: `min(${(hover / days.length) * 100}%, calc(100% - 150px))` }}
            >
              <b className="block">{dayLabel(days[hover].day)} · {totals[hover]} contrôle(s)</b>
              {RESULTS.map((r) => (
                <span key={r.key} className="flex items-center gap-1.5">
                  <span className="size-2 rounded-[2px]" style={{ background: r.color }} />
                  {r.label} : {days[hover][r.key]}
                </span>
              ))}
            </span>
          )}
        </div>
      </div>
      <table className="sr-only">
        <caption>Contrôles par jour</caption>
        <thead><tr><th>Jour</th><th>En règle</th><th>Avertissements</th><th>Infractions</th></tr></thead>
        <tbody>{days.map((d) => <tr key={d.day}><td>{d.day}</td><td>{d.ok}</td><td>{d.warning}</td><td>{d.offense}</td></tr>)}</tbody>
      </table>
    </>
  );
}

/** Une barre empilée par type : conformes, expirent, non conformes, avec le taux de conformité. */
function TypeCompliance({ data }: { data: NonNullable<Dashboard["by_type_compliance"]> }) {
  return (
    <ul className="flex flex-col gap-4">
      {(["bajaja", "cyclo_pousse"] as VType[]).map((t) => {
        const r = data[t];
        const total = r.compliant + r.expiring + r.non_compliant;
        return (
          <li key={t} className="flex flex-col gap-1.5">
            <div className="flex items-baseline justify-between gap-2 text-[13px]">
              <span className="flex items-center gap-2 font-semibold">
                <span className="size-2.5 rounded-full border-2" style={{ borderColor: TYPE_COLOR[t] }} aria-hidden="true" />
                {TYPE_LABEL[t]} <span className="font-normal text-muted">· {total}</span>
              </span>
              <span className="text-ink-2"><b className="text-navy">{pct(r.compliant, total)} %</b> conformes</span>
            </div>
            <div className="flex h-3.5 gap-[2px]" role="img"
                 aria-label={`${TYPE_LABEL[t]} : ${r.compliant} conformes, ${r.expiring} expirent, ${r.non_compliant} non conformes`}>
              {STATUS.map((s) => (r[s.key] > 0 ? (
                <span key={s.key} title={`${s.label} : ${r[s.key]}`} className="h-full rounded-[4px]"
                      style={{ flexGrow: r[s.key], background: s.color }} />
              ) : null))}
            </div>
          </li>
        );
      })}
    </ul>
  );
}

const TREND_ICON = { hausse: TrendingUp, stable: Minus, baisse: TrendingDown } as const;

/** Les fokontany où le parc devrait le plus monter dans 3 mois (modèle « Hausse par zone »). */
function TrendCard() {
  const q = useQuery({ queryKey: ["analytics", "zone-growth"], queryFn: analytics.zoneGrowth, staleTime: 3_600_000 });
  const hz = q.data?.available ? q.data.horizons["3"] : undefined;

  const rows = (() => {
    if (!hz) return [];
    const map = new Map<string, { name: string; cur: number; pred: number }>();
    for (const z of hz.zones) {
      const e = map.get(z.fokontany) ?? { name: z.fokontany, cur: 0, pred: 0 };
      e.cur += z.current;
      e.pred += z.pred;
      map.set(z.fokontany, e);
    }
    return [...map.values()].map((e) => ({ ...e, pct: e.cur ? (e.pred / e.cur - 1) * 100 : 0 })).sort((a, b) => b.pct - a.pct);
  })();
  const th = hz?.threshold_pct ?? 2;
  const up = rows.filter((r) => r.pct >= th).length;
  const down = rows.filter((r) => r.pct <= -th).length;

  return (
    <Card title={hz ? `Tendance d'ici ${monthLabel(hz.target_month, true)}` : "Tendance à 3 mois"}>
      {q.isLoading ? (
        <div className="h-24 animate-pulse rounded-xl bg-canvas" aria-label="Calcul en cours" />
      ) : !hz ? (
        <p className="text-[13px] text-muted">Prévision indisponible.</p>
      ) : (
        <>
          <p className="text-[13px] text-ink-2">
            <b className="text-warn-text">{up}</b> fokontany en hausse, <b className="text-ok-text">{down}</b> en baisse, les autres stables.
          </p>
          <ul className="mt-2 flex flex-col">
            {rows.slice(0, 3).map((r) => {
              const trend = r.pct >= th ? "hausse" : r.pct <= -th ? "baisse" : "stable";
              const Icon = TREND_ICON[trend];
              return (
                <li key={r.name} className="flex items-center justify-between gap-2 border-b border-[#F0F2F5] py-2 text-[13px] last:border-0">
                  <span className="flex min-w-0 items-center gap-2">
                    <Icon size={15} className={trend === "hausse" ? "text-warn-text" : trend === "baisse" ? "text-ok-text" : "text-muted"} aria-hidden="true" />
                    <span className="truncate font-medium">{r.name}</span>
                  </span>
                  <span className="shrink-0 tabular-nums text-ink-2">
                    {Math.round(r.cur)} → <b className="text-navy">{Math.round(r.pred)}</b> ({r.pct >= 0 ? "+" : ""}{r.pct.toFixed(1)} %)
                  </span>
                </li>
              );
            })}
          </ul>
          <Link to="/analyses?onglet=hausse" className="mt-2 inline-flex items-center gap-1.5 text-[13px] font-semibold text-sky-dark hover:text-navy">
            Voir toutes les zones <ArrowRight size={14} aria-hidden="true" />
          </Link>
        </>
      )}
    </Card>
  );
}
