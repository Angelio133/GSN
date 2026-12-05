import { api } from "@/api/client";

export type Severity = "high" | "medium" | "low";

export interface RuleSummary {
  rule: string;
  label: string;
  level: "registre" | "séries";
  severity: Severity;
  method: string;
  why: string;
  open: number;
  resolved: number;
}

export interface AnomalySummary {
  last_run: string | null;
  total_open: number;
  high_open: number;
  rules: RuleSummary[];
}

export interface AnomalyItem {
  id: string;
  rule: string;
  severity: Severity;
  entity_type: "vehicle" | "owner" | "driver" | "zone";
  entity_id: string;
  details: Record<string, unknown>;
}

export interface Verification {
  available: boolean;
  found?: number;
  total?: number;
  items: { rule: string; label: string; explication: string; plates?: string[]; names?: string[]; found: boolean }[];
}

export const anomalies = {
  summary: () => api<AnomalySummary>("/anomalies/summary"),
  run: () => api<AnomalySummary>("/anomalies/run", { method: "POST" }),
  list: (rule: string, page: number, pageSize = 20) =>
    api<{ items: AnomalyItem[]; total: number; page: number; page_size: number }>(
      `/anomalies?rule=${encodeURIComponent(rule)}&page=${page}&page_size=${pageSize}`,
    ),
  resolve: (id: string) => api<{ ok: boolean }>(`/anomalies/${id}/resolve`, { method: "POST" }),
  verification: () => api<Verification>("/anomalies/verification"),
};
