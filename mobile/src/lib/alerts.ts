import type { IconName } from "@/components/ui";
import { C } from "@/lib/theme";

/** Apparence et rubrique de chaque type de notification du propriétaire. */
export function alertStyle(kind: string): { icon: IconName; fg: string; bg: string; group: string } {
  switch (kind) {
    case "unpaid":
    case "expired":
    case "missing":
      return { icon: "card-outline", fg: C.badText, bg: C.badBg, group: "À régler" };
    case "offense":
      return { icon: "hand-left-outline", fg: C.badText, bg: C.badBg, group: "Contrôles et signalements" };
    case "incident":
      return { icon: "warning-outline", fg: C.badText, bg: C.badBg, group: "Contrôles et signalements" };
    case "warning":
      return { icon: "alert-circle-outline", fg: C.warnText, bg: C.warnBg, group: "Contrôles et signalements" };
    case "inspection":
      return { icon: "shield-checkmark-outline", fg: C.okText, bg: C.okBg, group: "Contrôles et signalements" };
    case "expiring":
      return { icon: "time-outline", fg: C.warnText, bg: C.warnBg, group: "Échéances" };
    case "no_driver":
    case "driver":
      return { icon: "person-outline", fg: C.skyDark, bg: C.skyTint, group: "Conducteurs" };
    default:
      return { icon: "notifications-outline", fg: C.skyDark, bg: C.skyTint, group: "Autres" };
  }
}

export const ALERT_GROUPS = ["Contrôles et signalements", "À régler", "Échéances", "Conducteurs", "Autres"];
