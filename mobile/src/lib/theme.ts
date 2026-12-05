/** Charte de la plateforme web : fond blanc, texte bleu marine, accents turquoise. */
export const C = {
  navy: "#0F1F3D",
  navySoft: "#13223A",
  night: "#0A1424",
  teal: "#0E8C83",
  tealDark: "#0B7A72",
  sky: "#3BA3E0",
  skyDark: "#1E6FB0",
  beige: "#F6F2EA",
  canvas: "#F4F6F9",
  white: "#FFFFFF",
  line: "#E6E9EE",
  ink: "#0F1F3D",
  ink2: "#4A5568",
  muted: "#5A6474",
  ok: "#0E8C83",
  okText: "#0B6B64",
  okBg: "#E3F3F1",
  warn: "#D9822B",
  warnText: "#9A5B12",
  warnBg: "#FCF0E2",
  bad: "#C2413A",
  badText: "#B0412F",
  badBg: "#FBEAE7",
  tealTint: "#E3F3F1",
  skyTint: "#EAF1FB",
  soft: "#F0F2F5",
  field: "#F4F6F9",
};

/** Ombre douce des cartes (comme le web : bordure claire + ombre légère). */
export const SHADOW = {
  shadowColor: "#0F1F3D",
  shadowOpacity: 0.07,
  shadowRadius: 14,
  shadowOffset: { width: 0, height: 6 },
  elevation: 3,
} as const;

export type Overall = "compliant" | "expiring" | "non_compliant";
export type DocStatus = "valid" | "expiring" | "expired" | "unpaid" | "missing" | "no_driver";

export const OVERALL: Record<Overall, { label: string; fg: string; bg: string; solid: string }> = {
  compliant: { label: "Conforme", fg: C.okText, bg: C.okBg, solid: C.ok },
  expiring: { label: "Expire bientôt", fg: C.warnText, bg: C.warnBg, solid: C.warn },
  non_compliant: { label: "Non conforme", fg: C.badText, bg: C.badBg, solid: C.bad },
};

export const DOC_STATUS: Record<DocStatus, { label: string; fg: string; bar: string }> = {
  valid: { label: "Valide", fg: C.okText, bar: C.ok },
  expiring: { label: "Expire bientôt", fg: C.warnText, bar: C.warn },
  expired: { label: "Expiré", fg: C.badText, bar: C.bad },
  unpaid: { label: "Impayé", fg: C.badText, bar: C.bad },
  missing: { label: "Absent", fg: C.badText, bar: C.bad },
  no_driver: { label: "Aucun conducteur", fg: C.warnText, bar: C.warn },
};

export const DOC_LABEL: Record<string, string> = {
  authorization: "Autorisation d'exploitation",
  patent: "Patente",
  capacity_certificate: "Certificat de capacité",
};

export function frDate(iso: string | null | undefined): string {
  if (!iso) return "—";
  const [y, m, d] = iso.slice(0, 10).split("-");
  return `${d}/${m}/${y}`;
}

export function frDateTime(iso: string): string {
  const d = new Date(iso);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${p(d.getDate())}/${p(d.getMonth() + 1)} ${p(d.getHours())}:${p(d.getMinutes())}`;
}
