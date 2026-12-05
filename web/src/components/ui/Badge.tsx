import clsx from "clsx";

import type { DataOrigin, DocStatus, Overall } from "@/api/registry";

const OVERALL: Record<Overall, { label: string; cls: string; dot: string }> = {
  compliant: { label: "Conforme", cls: "bg-ok-bg text-ok-text", dot: "bg-ok" },
  expiring: { label: "Expire bientôt", cls: "bg-warn-bg text-warn-text", dot: "bg-warn" },
  non_compliant: { label: "Non conforme", cls: "bg-bad-bg text-bad-text", dot: "bg-bad" },
};

const DOC: Record<DocStatus, { label: string; cls: string }> = {
  valid: { label: "Valide", cls: "bg-ok-bg text-ok-text" },
  expiring: { label: "Expire bientôt", cls: "bg-warn-bg text-warn-text" },
  expired: { label: "Expiré", cls: "bg-bad-bg text-bad-text" },
  unpaid: { label: "Impayé", cls: "bg-bad-bg text-bad-text" },
  missing: { label: "Absent", cls: "bg-bad-bg text-bad-text" },
  no_driver: { label: "Sans conducteur", cls: "bg-warn-bg text-warn-text" },
};

export function ComplianceBadge({ value }: { value: Overall }) {
  const o = OVERALL[value];
  return (
    <span className={clsx("inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-xs font-bold whitespace-nowrap", o.cls)}>
      <span className={clsx("size-1.5 rounded-full", o.dot)} aria-hidden="true" />
      {o.label}
    </span>
  );
}

export function DocBadge({ value }: { value: DocStatus | null }) {
  if (!value) return <span className="text-muted">—</span>;
  const d = DOC[value];
  return <span className={clsx("inline-flex rounded-md px-2 py-1 text-xs font-bold whitespace-nowrap", d.cls)}>{d.label}</span>;
}

/** Rappelle l'origine d'une donnée : jamais de simulation présentée comme une mesure réelle. */
export function OriginTag({ value }: { value: DataOrigin }) {
  if (value !== "synthetic" && value !== "gps_simulated") return null;
  return (
    <span className="rounded border border-dashed border-muted/50 px-1.5 py-0.5 text-[10px] font-semibold tracking-wide text-muted uppercase">
      {value === "synthetic" ? "démo" : "simulé"}
    </span>
  );
}
