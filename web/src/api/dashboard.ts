import { api, apiBlob } from "@/api/client";

export interface ZoneRow {
  zone: string;
  total: number;
  compliant: number;
  expiring: number;
  non_compliant: number;
}

export interface DayRow {
  day: string; // AAAA-MM-JJ
  ok: number;
  warning: number;
  offense: number;
}

export interface RecentIncident {
  id: string;
  kind: "anomaly" | "accident" | "offense";
  status: "open" | "in_progress" | "closed";
  description: string;
  plate: string | null;
  created_at: string;
}

export interface Dashboard {
  generated_at: string;
  total: number;
  by_compliance: { compliant: number; expiring: number; non_compliant: number };
  by_type: { bajaja: number; cyclo_pousse: number };
  by_type_compliance?: Record<"bajaja" | "cyclo_pousse", { compliant: number; expiring: number; non_compliant: number }>;
  without_driver: number;
  by_zone: ZoneRow[];
  inspections: DayRow[];
  expiring_docs: { authorization: number; patent: number; capacity_certificate: number };
  unpaid_patents: number;
  incidents_open: number;
  recent_incidents: RecentIncident[];
}

export interface ChatTurn {
  role: "user" | "assistant";
  text: string;
}

export interface ChatFact {
  label: string;
  value: string;
  tone?: "ok" | "warn" | "bad" | null;
}

export interface ChatReply {
  reply: string;
  voice_mg?: string | null;
  facts: ChatFact[];
  links: { label: string; to: string }[];
  suggestions: string[];
  engine: string;
}

export const dashboard = {
  get: () => api<Dashboard>("/stats/dashboard"),
  chat: (message: string, history: ChatTurn[] = []) =>
    api<ChatReply>("/assistant/chat", { method: "POST", body: JSON.stringify({ message, history }) }),
  assistantStatus: () => api<{ engine: string; voice: boolean }>("/assistant/status"),
  /** Audio WAV de la réponse en malagasy (service MMS-TTS-MLG). */
  voice: (text: string) => apiBlob("/assistant/voice", { method: "POST", body: JSON.stringify({ text }) }),
};

export const INCIDENT_LABEL: Record<RecentIncident["kind"], string> = {
  anomaly: "Anomalie",
  accident: "Accident",
  offense: "Infraction",
};
