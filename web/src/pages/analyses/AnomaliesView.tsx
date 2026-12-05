import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import clsx from "clsx";
import { Check, CheckCircle2, ChevronRight, Loader2, Play, X } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router";

import { anomalies, type AnomalyItem, type RuleSummary, type Severity } from "@/api/anomalies";
import { ErrorNote, Pager, TableShell, Td, Th } from "@/components/ui/Table";

const SEV: Record<Severity, { label: string; cls: string }> = {
  high: { label: "Grave", cls: "bg-bad-bg text-bad-text" },
  medium: { label: "Moyenne", cls: "bg-warn-bg text-warn-text" },
  low: { label: "Faible", cls: "bg-canvas text-ink-2" },
};
const TYPE_FR: Record<string, string> = { bajaja: "Bajaja", cyclo_pousse: "Cyclo-pousse" };
const month = (iso: unknown) => new Date(`${String(iso)}T12:00:00`).toLocaleDateString("fr-FR", { month: "long", year: "numeric" });

/** Texte lisible de chaque détection : l'élément concerné et la preuve. */
function describe(a: AnomalyItem): { who: string; what: string } {
  const d = a.details as Record<string, never>;
  const list = (x: unknown) => (Array.isArray(x) ? x.filter(Boolean).join(" · ") : "");
  switch (a.rule) {
    case "duplicate_plate":
      return { who: d.plate, what: `Même plaque que : ${list((d.plates as string[]).filter((p) => p !== d.plate))}` };
    case "duplicate_owner":
      return { who: d.name, what: `${list(d.names)} — même téléphone ${d.phone} (similarité ${Math.round(Number(d.similarity) * 100)} %)` };
    case "driver_multiple_vehicles":
      return { who: d.name, what: `Conducteur déclaré sur : ${list(d.plates)}` };
    case "vehicle_without_driver":
      return { who: d.plate, what: `Aucun conducteur associé · ${d.zone ?? ""}` };
    case "no_valid_authorization":
    case "patent_issue":
    case "certificate_expired":
      return { who: d.plate, what: `${String(d.reason).charAt(0).toUpperCase()}${String(d.reason).slice(1)} · ${d.zone ?? ""}` };
    case "registration_in_future":
      return { who: d.plate, what: `Immatriculé le ${new Date(d.registered_at).toLocaleDateString("fr-FR")}` };
    case "retired_but_moving":
      return { who: d.plate, what: `Retiré, mais vu à ${new Date(d.last_seen).toLocaleTimeString("fr-FR")} (${d.speed_kmh} km/h)` };
    case "gps_out_of_area":
      return { who: d.plate, what: `Position ${d.lat}, ${d.lon}` };
    case "gps_speed_impossible":
      return { who: d.plate, what: `${d.speed_kmh} km/h (limite ${d.limit_kmh} km/h)` };
    case "registry_vs_census":
      return { who: `${d.zone} · ${TYPE_FR[d.vehicle_type]}`, what: `Registre ${d.registry} véhicules, attendu ${d.census} d'après le recensement (écart ${Number(d.gap) > 0 ? "+" : ""}${d.gap})` };
    case "series_flow_inconsistent":
      return { who: `${d.zone} · ${TYPE_FR[d.vehicle_type]}`, what: `${month(d.month)} : variation ${d.actual}, flux déclarés ${d.expected}` };
    case "series_jump":
      return { who: `${d.zone} · ${TYPE_FR[d.vehicle_type]}`, what: `${month(d.month)} : ${Number(d.change) > 0 ? "+" : ""}${d.change} véhicules en un mois (score ${d.robust_score})` };
    case "series_outlier":
      return { who: `${d.zone} · ${TYPE_FR[d.vehicle_type]}`, what: `${month(d.month)} : surtout ${d.main_factor} (${d.main_value})` };
    default:
      return { who: a.entity_id.slice(0, 8), what: JSON.stringify(d) };
  }
}

export function AnomaliesView() {
  const qc = useQueryClient();
  const [rule, setRule] = useState<string | null>(null);
  const [page, setPage] = useState(1);
  const [showCheck, setShowCheck] = useState(false);

  const summary = useQuery({ queryKey: ["anomalies", "summary"], queryFn: anomalies.summary });
  const check = useQuery({ queryKey: ["anomalies", "verification"], queryFn: anomalies.verification });
  const list = useQuery({
    queryKey: ["anomalies", "list", rule, page],
    queryFn: () => anomalies.list(rule!, page),
    enabled: !!rule,
    placeholderData: keepPreviousData,
  });

  const run = useMutation({
    mutationFn: anomalies.run,
    onSuccess: (s) => {
      qc.setQueryData(["anomalies", "summary"], s);
      qc.invalidateQueries({ queryKey: ["anomalies"] });
    },
  });
  const resolve = useMutation({
    mutationFn: anomalies.resolve,
    onSuccess: () => qc.invalidateQueries({ queryKey: ["anomalies"] }),
  });

  const s = summary.data;
  const fired = s?.rules.filter((r) => r.open > 0).length ?? 0;
  const current = s?.rules.find((r) => r.rule === rule);

  return (
    <div className="flex flex-col gap-5">
      <ErrorNote error={summary.error ?? run.error} />

      {/* Barre d'action */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-[20px] bg-beige px-5 py-4">
        <p className="text-sm text-ink-2">
          <b className="text-navy">Règles métier explicables</b>, complétées par un modèle statistique (Isolation Forest) sur les séries mensuelles.
          {s?.last_run ? ` Dernière analyse : ${new Date(s.last_run).toLocaleString("fr-FR")}.` : " Aucune analyse lancée pour l'instant."}
        </p>
        <button
          type="button"
          onClick={() => run.mutate()}
          disabled={run.isPending}
          className="flex min-h-11 items-center gap-2 rounded-full bg-navy px-5 text-sm font-semibold text-white hover:bg-navy-soft disabled:bg-navy/60"
        >
          {run.isPending ? <Loader2 size={16} className="animate-spin" aria-hidden="true" /> : <Play size={15} aria-hidden="true" />}
          {run.isPending ? "Analyse en cours (≈ 30 s)…" : "Lancer l'analyse"}
        </button>
      </div>

      {/* Chiffres clés */}
      <section className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Kpi label="Anomalies ouvertes" value={s?.total_open} />
        <Kpi label="Graves" value={s?.high_open} tone="bad" />
        <Kpi label="Règles déclenchées" value={s ? `${fired} / ${s.rules.length}` : undefined} />
        <button
          type="button"
          onClick={() => setShowCheck((v) => !v)}
          className="flex flex-col gap-1 rounded-[20px] bg-navy px-5 py-4 text-left text-white"
        >
          <span className="text-[11px] font-bold tracking-[0.1em] text-teal-tint uppercase">Erreurs injectées retrouvées</span>
          <span className="font-display text-[34px] leading-tight font-extrabold tabular-nums">
            {check.data?.available ? `${check.data.found} / ${check.data.total}` : "—"}
          </span>
          <span className="text-[13px] text-white/70">{showCheck ? "Masquer le détail" : "Voir le détail de la vérification"}</span>
        </button>
      </section>

      {showCheck && check.data?.available && (
        <section className="rounded-[20px] border border-[#E9ECF1] bg-white p-5">
          <h2 className="font-display text-base font-bold">Vérification sur les erreurs placées volontairement dans les données de démo</h2>
          <ul className="mt-3 grid gap-x-6 gap-y-1.5 text-[13px] md:grid-cols-2">
            {check.data.items.map((i, k) => (
              <li key={k} className="flex items-start gap-2">
                {i.found ? <Check size={15} className="mt-0.5 shrink-0 text-ok" aria-label="retrouvée" /> : <X size={15} className="mt-0.5 shrink-0 text-bad" aria-label="manquée" />}
                <span><b>{i.label}</b> · {(i.plates ?? i.names ?? []).join(" / ")}</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {/* Règles, par niveau */}
      {s && (["registre", "séries"] as const).map((level) => (
        <section key={level} className="flex flex-col gap-3">
          <h2 className="text-[11px] font-bold tracking-[0.12em] text-muted uppercase">
            {level === "registre" ? "Registre : véhicules, personnes, documents, GPS" : "Séries mensuelles du recensement"}
          </h2>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {s.rules.filter((r) => r.level === level).map((r) => (
              <RuleCard key={r.rule} r={r} active={rule === r.rule} onClick={() => { setRule(r.rule); setPage(1); }} />
            ))}
          </div>
        </section>
      ))}

      {/* Détail de la règle choisie */}
      {current && (
        <section className="flex flex-col gap-3">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="font-display text-xl font-bold">{current.label}</h2>
            <p className="text-[13px] text-muted">{current.why}</p>
          </div>
          <TableShell footer={list.data && list.data.total > 0 && <Pager page={page} pageSize={20} total={list.data.total} onPage={setPage} />}>
            <thead>
              <tr>
                <Th>Élément</Th>
                <Th>Preuve</Th>
                <Th>Gravité</Th>
                <Th />
              </tr>
            </thead>
            <tbody className={clsx(list.isPlaceholderData && "opacity-60")}>
              {list.data?.items.length === 0 && (
                <tr><td colSpan={4} className="px-4 py-10 text-center text-muted">Aucune anomalie ouverte pour cette règle.</td></tr>
              )}
              {list.data?.items.map((a) => {
                const { who, what } = describe(a);
                return (
                  <tr key={a.id} className="hover:bg-canvas">
                    <Td className="font-semibold text-navy">
                      {a.entity_type === "vehicle" ? <Link to={`/registre/vehicules/${a.entity_id}`} className="hover:text-teal-dark">{who}</Link> : who}
                    </Td>
                    <Td className="text-ink-2">{what}</Td>
                    <Td><span className={clsx("rounded-full px-2.5 py-1 text-xs font-semibold", SEV[a.severity].cls)}>{SEV[a.severity].label}</span></Td>
                    <Td className="w-36 text-right">
                      <button
                        type="button"
                        onClick={() => resolve.mutate(a.id)}
                        disabled={resolve.isPending}
                        className="inline-flex items-center gap-1.5 text-xs font-semibold text-sky-dark hover:text-navy"
                      >
                        <CheckCircle2 size={14} aria-hidden="true" /> Marquer résolue
                      </button>
                    </Td>
                  </tr>
                );
              })}
            </tbody>
          </TableShell>
        </section>
      )}
    </div>
  );
}

function Kpi({ label, value, tone }: { label: string; value: number | string | undefined; tone?: "bad" }) {
  return (
    <div className="flex flex-col gap-1 rounded-[20px] border border-[#E9ECF1] bg-white px-5 py-4">
      <span className="text-[11px] font-bold tracking-[0.1em] text-muted uppercase">{label}</span>
      <span className={clsx("font-display text-[34px] leading-tight font-extrabold tabular-nums", tone === "bad" ? "text-bad-text" : "text-navy")}>
        {value ?? "—"}
      </span>
    </div>
  );
}

function RuleCard({ r, active, onClick }: { r: RuleSummary; active: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={clsx(
        "group flex flex-col gap-2 rounded-[18px] border bg-white p-4 text-left transition-colors",
        active ? "border-navy ring-2 ring-navy/10" : "border-[#E9ECF1] hover:border-teal-dark",
        r.open === 0 && "opacity-70",
      )}
    >
      <span className="flex items-center justify-between gap-2">
        <span className={clsx("rounded-full px-2 py-0.5 text-[11px] font-semibold", SEV[r.severity].cls)}>{SEV[r.severity].label}</span>
        <span className="text-[11px] text-muted">{r.method}</span>
      </span>
      <span className="text-[13px] font-semibold leading-snug">{r.label}</span>
      <span className="flex items-end justify-between">
        <span className={clsx("font-display text-2xl font-extrabold tabular-nums", r.open ? "text-navy" : "text-muted")}>{r.open}</span>
        <ChevronRight size={16} className="text-muted transition-transform group-hover:translate-x-0.5" aria-hidden="true" />
      </span>
    </button>
  );
}
