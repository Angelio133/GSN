import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import clsx from "clsx";
import { ArrowRight, Check, Clock, Lightbulb, X } from "lucide-react";
import { useMemo, useState } from "react";

import {
  analytics,
  type Decision,
  type DecisionStatus,
  type DecisionSupport,
  type Profile,
  type Recommendation,
} from "@/api/analytics";
import { BrandLoader } from "@/components/Loading";
import { ErrorNote } from "@/components/ui/Table";

const PRIORITY = {
  haute: { label: "Priorité haute", cls: "bg-bad-bg text-bad-text" },
  moyenne: { label: "Priorité moyenne", cls: "bg-warn-bg text-warn-text" },
  basse: { label: "Priorité basse", cls: "bg-canvas text-ink-2" },
} as const;

const STATUS: Record<DecisionStatus, { label: string; cls: string; Icon: typeof Check }> = {
  acceptee: { label: "Acceptée", cls: "bg-ok-bg text-ok-text", Icon: Check },
  reportee: { label: "Reportée", cls: "bg-warn-bg text-warn-text", Icon: Clock },
  rejetee: { label: "Rejetée", cls: "bg-canvas text-ink-2", Icon: X },
};

const frDate = (iso: string) =>
  new Date(iso).toLocaleDateString("fr-FR", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
const n = (x: number, d = 1) => x.toLocaleString("fr-FR", { maximumFractionDigits: d });

/** Aide à la décision : l'IA regroupe les fokontany en profils et propose des mesures ; l'agent décide. */
export function DecisionView() {
  const q = useQuery({ queryKey: ["analytics", "decision-support"], queryFn: analytics.decisionSupport, staleTime: 300_000 });
  const journal = useQuery({ queryKey: ["analytics", "decisions"], queryFn: analytics.decisions });
  const [profile, setProfile] = useState<string | null>(null);
  const [priority, setPriority] = useState<"toutes" | "haute" | "moyenne" | "basse">("toutes");
  const [show, setShow] = useState<"todo" | "done">("todo");

  if (q.isLoading) return <BrandLoader label="Regroupement des fokontany et calcul des mesures (≈ 15 s la première fois)…" />;
  if (q.error) return <ErrorNote error={q.error} />;
  const d = q.data;
  if (!d?.available) return <p className="text-sm text-muted">Aucune série mensuelle importée.</p>;

  const colorOf = (name: string) => d.profiles.find((p) => p.name === name)?.color ?? "#5A6474";
  const recos = d.recommendations.filter(
    (r) =>
      (!profile || r.profile === profile) &&
      (priority === "toutes" || r.priority === priority) &&
      (show === "todo" ? !r.decision : !!r.decision),
  );
  const todo = d.recommendations.filter((r) => !r.decision).length;

  return (
    <div className="stagger flex flex-col gap-5">
      <div className="flex flex-wrap items-start gap-4 rounded-[20px] bg-beige px-5 py-4 text-sm text-ink-2">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-white text-teal-dark">
          <Lightbulb size={20} aria-hidden="true" />
        </span>
        <div className="max-w-4xl flex-1">
          <p className="font-display text-base font-bold text-navy">L'IA propose, la Commune décide.</p>
          <ul className="mt-1.5 flex flex-col gap-1">
            <li>
              <b className="text-navy">Profils</b> : {d.model} sur les {d.zones.length} fokontany (silhouette {n(d.silhouette, 2)}).
            </li>
            <li>
              <b className="text-navy">Mesures</b> : {d.impact_model.name}. Pour chaque fokontany, le modèle prédit le parc dans{" "}
              {d.impact_model.horizon_months} mois avec chaque mesure possible et retient celle qui le rapproche le plus de l'équilibre
              (niveau justifié par la demande de transport). Erreur au test : ±{n(d.impact_model.mae, 0)} véhicules
              (contre ±{n(d.impact_model.mae_no_change, 0)} sans modèle) ; une autorisation de plus par mois ={" "}
              {n(d.impact_model.effect_per_entry, 1)} véhicules en plus à {d.impact_model.horizon_months} mois.
            </li>
            <li>
              <b className="text-navy">Décision</b> : rien n'est appliqué automatiquement, chaque choix est enregistré avec son auteur.
              Données synthétiques.
            </li>
          </ul>
        </div>
        <div className="flex gap-3 text-center">
          <Count value={todo} label="à décider" tone="text-warn-text" />
          <Count value={d.recommendations.length - todo} label="décidées" tone="text-ok-text" />
        </div>
      </div>

      {/* Profils (k-moyennes) : servent aussi de légende et de filtre */}
      <section className={clsx("grid gap-3", d.profiles.length > 4 ? "md:grid-cols-3 xl:grid-cols-6" : "md:grid-cols-2 xl:grid-cols-4")}>
        {d.profiles.map((p) => (
          <ProfileCard key={p.key} p={p} active={profile === p.name} dim={!!profile && profile !== p.name}
                       onClick={() => setProfile((v) => (v === p.name ? null : p.name))} />
        ))}
      </section>

      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1.45fr)_minmax(0,1fr)]">
        <section className="flex flex-col gap-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-display text-xl font-bold">
              Mesures proposées{profile ? ` · ${profile}` : ""}
            </h2>
            <div className="flex flex-wrap gap-2">
              <Pills value={show} onChange={setShow} options={[["todo", `À décider (${todo})`], ["done", "Décidées"]]} />
              <Pills value={priority} onChange={setPriority}
                     options={[["toutes", "Toutes"], ["haute", "Haute"], ["moyenne", "Moyenne"], ["basse", "Basse"]]} />
            </div>
          </div>
          {recos.length === 0 && (
            <p className="rounded-[20px] bg-canvas px-5 py-10 text-center text-sm text-muted">
              {show === "todo" ? "Aucune mesure en attente pour ce filtre." : "Aucune décision pour ce filtre."}
            </p>
          )}
          {recos.map((r) => (
            <RecoCard key={`${r.fokontany}-${r.key}`} r={r} color={colorOf(r.profile)} />
          ))}
        </section>

        <aside className="flex flex-col gap-4">
          <Scatter d={d} active={profile} />
          <section className="rounded-[20px] border border-[#E9ECF1] bg-white p-5">
            <h2 className="font-display text-base font-bold">Journal des décisions</h2>
            <p className="mt-1 text-xs text-muted">Qui a décidé quoi, et pourquoi.</p>
            <ul className="mt-3 flex flex-col">
              {(journal.data ?? []).slice(0, 12).map((j) => {
                const st = STATUS[j.status];
                return (
                  <li key={j.id} className="flex gap-3 border-b border-[#F0F2F5] py-2.5 text-[13px] last:border-0">
                    <span className={clsx("mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-full", st.cls)}>
                      <st.Icon size={13} aria-hidden="true" />
                    </span>
                    <span className="min-w-0 flex-1">
                      <b className="text-navy">{j.fokontany}</b> · {j.title}
                      <span className="block text-xs text-muted">
                        {st.label} par {j.author ?? "—"}, {frDate(j.created_at)}
                        {j.note ? ` · « ${j.note} »` : ""}
                      </span>
                    </span>
                  </li>
                );
              })}
              {journal.data?.length === 0 && <li className="py-4 text-center text-[13px] text-muted">Aucune décision pour l'instant.</li>}
            </ul>
          </section>
        </aside>
      </div>
    </div>
  );
}

function Count({ value, label, tone }: { value: number; label: string; tone: string }) {
  return (
    <div className="rounded-2xl bg-white px-4 py-2">
      <p className={clsx("font-display text-2xl font-extrabold tabular-nums", tone)}>{value}</p>
      <p className="text-[11px] font-semibold text-muted">{label}</p>
    </div>
  );
}

function Pills<T extends string>({ value, onChange, options }: { value: T; onChange: (v: T) => void; options: [T, string][] }) {
  return (
    <div className="flex gap-1 rounded-full border border-line bg-white p-1">
      {options.map(([v, label]) => (
        <button key={v} type="button" aria-pressed={value === v} onClick={() => onChange(v)}
                className={clsx("min-h-8 rounded-full px-3.5 text-[12px] font-semibold", value === v ? "bg-navy text-white" : "text-ink-2 hover:text-navy")}>
          {label}
        </button>
      ))}
    </div>
  );
}

function ProfileCard({ p, active, dim, onClick }: { p: Profile; active: boolean; dim: boolean; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} aria-pressed={active}
            className={clsx("flex flex-col gap-2 rounded-[20px] border bg-white p-4 text-left transition-all",
                            active ? "border-navy shadow-md" : "border-[#E9ECF1] hover:border-teal-dark", dim && "opacity-55")}>
      <span className="flex items-center gap-2">
        <span className="size-3 rounded-full" style={{ background: p.color }} aria-hidden="true" />
        <b className="text-[14px] text-navy">{p.name}</b>
        <span className="ml-auto rounded-full bg-canvas px-2 py-0.5 text-[11px] font-bold text-ink-2">{p.count}</span>
      </span>
      <span className="text-[12px] leading-snug text-ink-2">{p.description}</span>
      <span className="mt-auto flex items-center gap-1 text-[12px] font-semibold text-teal-dark">
        <ArrowRight size={12} aria-hidden="true" /> {p.action}
      </span>
    </button>
  );
}

function RecoCard({ r, color }: { r: Recommendation; color: string }) {
  const qc = useQueryClient();
  const [note, setNote] = useState("");
  const [editing, setEditing] = useState(false);
  const m = useMutation({
    mutationFn: (status: DecisionStatus) =>
      analytics.decide({ fokontany: r.fokontany, action_key: r.key, title: r.title, status, note: note.trim() || undefined, score: r.score }),
    onSuccess: () => {
      setEditing(false);
      setNote("");
      void qc.invalidateQueries({ queryKey: ["analytics", "decision-support"] });
      void qc.invalidateQueries({ queryKey: ["analytics", "decisions"] });
    },
  });
  const delta = r.impact.with - r.impact.without;
  const decision: Decision | null = r.decision;

  return (
    <article className="flex flex-col gap-3 rounded-[20px] border border-[#E9ECF1] bg-white p-5">
      <div className="flex flex-wrap items-center gap-2">
        <span className={clsx("rounded-full px-2.5 py-1 text-[11px] font-bold", PRIORITY[r.priority].cls)}>
          {PRIORITY[r.priority].label} · {r.score}
        </span>
        <span className="flex items-center gap-1.5 rounded-full bg-canvas px-2.5 py-1 text-[11px] font-semibold text-ink-2">
          <span className="size-2 rounded-full" style={{ background: color }} aria-hidden="true" /> {r.profile}
        </span>
        <span className="ml-auto text-xs text-muted">{r.quartier} · {r.arrondissement}</span>
      </div>
      <div>
        <p className="text-[13px] font-semibold text-teal-dark">{r.fokontany}</p>
        <h3 className="font-display text-lg leading-snug font-bold text-navy">{r.title}</h3>
      </div>
      <div className="grid gap-3 sm:grid-cols-[1.2fr_1fr]">
        <div>
          <p className="text-[11px] font-bold tracking-[0.08em] text-muted uppercase">Pourquoi</p>
          <ul className="mt-1.5 flex flex-wrap gap-1.5">
            {r.why.map((w) => (
              <li key={w} className="rounded-lg bg-canvas px-2 py-1 text-[12px] text-ink">{w}</li>
            ))}
          </ul>
        </div>
        <div className="rounded-xl bg-canvas px-3 py-2">
          <p className="text-[11px] font-bold tracking-[0.08em] text-muted uppercase">Effet attendu · {r.impact.label}</p>
          <p className="mt-1 text-[13px] text-ink-2">
            Sans mesure <b className="text-ink tabular-nums">{n(r.impact.without, 0)}</b>
            <ArrowRight size={12} className="mx-1.5 inline" aria-hidden="true" />
            avec <b className="text-navy tabular-nums">{n(r.impact.with, 0)}</b>
            <span className={clsx("ml-1.5 font-semibold tabular-nums", delta < 0 ? "text-ok-text" : delta > 0 ? "text-sky-dark" : "text-muted")}>
              ({delta > 0 ? "+" : ""}{n(delta, 0)})
            </span>
          </p>
          {r.impact.note && <p className="text-[12px] text-muted">{r.impact.note}</p>}
        </div>
      </div>
      {r.alternatives && <Alternatives alt={r.alternatives} chosen={r.impact.with} target={r.impact.note} />}
      <p className="text-[11px] text-muted">Base de la proposition : {r.basis}</p>

      {decision && !editing ? (
        <div className="flex flex-wrap items-center gap-2 border-t border-[#F0F2F5] pt-3">
          <span className={clsx("inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[12px] font-bold", STATUS[decision.status].cls)}>
            {(() => {
              const I = STATUS[decision.status].Icon;
              return <I size={13} aria-hidden="true" />;
            })()}
            {STATUS[decision.status].label}
          </span>
          <span className="text-[12px] text-muted">
            par {decision.author ?? "—"}, {frDate(decision.created_at)}{decision.note ? ` · « ${decision.note} »` : ""}
          </span>
          <button type="button" onClick={() => setEditing(true)} className="ml-auto text-[12px] font-semibold text-sky-dark hover:text-navy">
            Revoir la décision
          </button>
        </div>
      ) : (
        <div className="flex flex-col gap-2 border-t border-[#F0F2F5] pt-3">
          <input value={note} onChange={(e) => setNote(e.target.value)} maxLength={500}
                 placeholder="Motif ou précision (facultatif) : visible dans le journal"
                 className="min-h-10 rounded-xl border border-line bg-white px-3 text-[13px] outline-none focus:border-teal-dark" />
          <div className="flex flex-wrap gap-2">
            <button type="button" disabled={m.isPending} onClick={() => m.mutate("acceptee")}
                    className="inline-flex min-h-10 items-center gap-1.5 rounded-full bg-teal-dark px-4 text-[13px] font-semibold text-white hover:bg-navy disabled:opacity-50">
              <Check size={15} aria-hidden="true" /> Accepter
            </button>
            <button type="button" disabled={m.isPending} onClick={() => m.mutate("reportee")}
                    className="inline-flex min-h-10 items-center gap-1.5 rounded-full border border-line px-4 text-[13px] font-semibold text-ink hover:border-navy disabled:opacity-50">
              <Clock size={15} aria-hidden="true" /> Reporter
            </button>
            <button type="button" disabled={m.isPending} onClick={() => m.mutate("rejetee")}
                    className="inline-flex min-h-10 items-center gap-1.5 rounded-full border border-line px-4 text-[13px] font-semibold text-bad-text hover:border-bad disabled:opacity-50">
              <X size={15} aria-hidden="true" /> Rejeter
            </button>
            {editing && (
              <button type="button" onClick={() => setEditing(false)} className="ml-auto text-[12px] font-semibold text-muted hover:text-navy">
                Annuler
              </button>
            )}
          </div>
          {m.error && <ErrorNote error={m.error} />}
        </div>
      )}
    </article>
  );
}

const ALT_LABEL = (k: string) =>
  k === "aucune" ? "Aucune mesure" : k === "gel" ? "Gel" : k === "plafond" ? "Plafond" : k.replace("ouvrir", "Ouvrir");

/** Mesures testées par le modèle : parc prévu pour chacune, la mesure retenue en évidence. */
function Alternatives({ alt, chosen }: { alt: Record<string, number>; chosen: number; target?: string }) {
  const [open, setOpen] = useState(false);
  const entries = Object.entries(alt);
  const max = Math.max(...entries.map(([, v]) => v));
  const min = Math.min(...entries.map(([, v]) => v));
  return (
    <div>
      <button type="button" onClick={() => setOpen((v) => !v)} className="text-[12px] font-semibold text-sky-dark hover:text-navy">
        {open ? "Masquer" : "Voir"} les {entries.length} mesures testées par le modèle
      </button>
      {open && (
        <ul className="mt-2 flex flex-col gap-1">
          {entries.map(([k, v]) => (
            <li key={k} className="grid grid-cols-[100px_1fr_44px] items-center gap-2 text-[12px]">
              <span className={clsx(v === chosen ? "font-bold text-navy" : "text-ink-2")}>{ALT_LABEL(k)}</span>
              <span className="h-2.5 overflow-hidden rounded-full bg-canvas">
                <span className={clsx("block h-full rounded-full", v === chosen ? "bg-teal-dark" : "bg-[#C9D3E3]")}
                      style={{ width: `${max === min ? 100 : 15 + ((v - min) / (max - min)) * 85}%` }} />
              </span>
              <span className={clsx("text-right tabular-nums", v === chosen ? "font-bold text-navy" : "text-ink-2")}>{v}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** Nuage de points : évolution prévue à 3 mois (x) et saturation (y), une couleur par profil. */
function Scatter({ d, active }: { d: DecisionSupport; active: string | null }) {
  const [hover, setHover] = useState<number | null>(null);
  const W = 420, H = 300, P = { l: 44, r: 14, t: 14, b: 38 };
  const { xs, ys, sx, sy, xt, yt } = useMemo(() => {
    const xs = d.zones.map((z) => z.prevision_3m);
    const ys = d.zones.map((z) => z.saturation);
    const pad = (a: number, b: number) => [a - (b - a) * 0.08 || a - 1, b + (b - a) * 0.08 || b + 1];
    const [x0, x1] = pad(Math.min(...xs), Math.max(...xs));
    const [y0, y1] = pad(Math.min(...ys), Math.max(...ys));
    const sx = (v: number) => P.l + ((v - x0) / (x1 - x0)) * (W - P.l - P.r);
    const sy = (v: number) => H - P.b - ((v - y0) / (y1 - y0)) * (H - P.t - P.b);
    const ticks = (a: number, b: number) => [0, 0.5, 1].map((f) => a + (b - a) * f);
    return { xs, ys, sx, sy, xt: ticks(x0, x1), yt: ticks(y0, y1) };
  }, [d]);
  const colorOf = (name: string) => d.profiles.find((p) => p.name === name)?.color ?? "#5A6474";
  const h = hover !== null ? d.zones[hover] : null;

  return (
    <section className="rounded-[20px] border border-[#E9ECF1] bg-white p-5">
      <h2 className="font-display text-base font-bold">Carte des profils</h2>
      <p className="mt-1 text-xs text-muted">Chaque point est un fokontany, coloré selon son profil.</p>
      <div className="relative mt-3" onMouseLeave={() => setHover(null)}>
        <svg viewBox={`0 0 ${W} ${H}`} className="w-full" role="img" aria-label="Nuage des fokontany : évolution prévue et saturation">
          {yt.map((v) => (
            <g key={`y${v}`}>
              <line x1={P.l} x2={W - P.r} y1={sy(v)} y2={sy(v)} stroke="#EEF0F3" />
              <text x={P.l - 6} y={sy(v) + 4} textAnchor="end" fontSize="10" fill="#5A6474">{n(v, 1)}×</text>
            </g>
          ))}
          {xt.map((v) => (
            <text key={`x${v}`} x={sx(v)} y={H - P.b + 16} textAnchor="middle" fontSize="10" fill="#5A6474">
              {v > 0 ? "+" : ""}{n(v, 1)} %
            </text>
          ))}
          <text x={(P.l + W - P.r) / 2} y={H - 4} textAnchor="middle" fontSize="10.5" fill="#4A5568">Évolution prévue à 3 mois</text>
          <text x={12} y={(P.t + H - P.b) / 2} textAnchor="middle" fontSize="10.5" fill="#4A5568"
                transform={`rotate(-90 12 ${(P.t + H - P.b) / 2})`}>Saturation (1 = médiane)</text>
          {d.zones.map((z, i) => (
            <circle key={z.fokontany} cx={sx(xs[i])} cy={sy(ys[i])} r={hover === i ? 8 : 6}
                    fill={colorOf(z.profile)} stroke="#fff" strokeWidth={2}
                    opacity={active && active !== z.profile ? 0.18 : 1}
                    onMouseEnter={() => setHover(i)} style={{ cursor: "pointer" }} />
          ))}
        </svg>
        {h && (
          <div role="tooltip" className="pointer-events-none absolute z-10 rounded-xl bg-navy px-3 py-2 text-xs text-white shadow-lg"
               style={{ left: `min(${(sx(xs[hover!]) / W) * 100}%, calc(100% - 190px))`, top: `${(sy(ys[hover!]) / H) * 100}%`, transform: "translateY(12px)" }}>
            <b className="block">{h.fokontany}</b>
            <span className="block">{h.profile} · {h.parc} véhicules</span>
            <span className="block">Saturation {n(h.saturation, 2)}× · évolution {h.prevision_3m > 0 ? "+" : ""}{n(h.prevision_3m, 1)} %</span>
            <span className="block">Non conformes {n(h.non_conformite, 0)} % · {h.incidents} signalement(s)</span>
          </div>
        )}
      </div>
      <table className="sr-only">
        <caption>Fokontany par profil</caption>
        <thead><tr><th>Fokontany</th><th>Profil</th><th>Saturation</th><th>Évolution prévue</th></tr></thead>
        <tbody>{d.zones.map((z) => <tr key={z.fokontany}><td>{z.fokontany}</td><td>{z.profile}</td><td>{z.saturation}</td><td>{z.prevision_3m}</td></tr>)}</tbody>
      </table>
    </section>
  );
}
