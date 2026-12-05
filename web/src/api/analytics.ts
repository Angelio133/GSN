import { api } from "@/api/client";

export type VType = "bajaja" | "cyclo_pousse";

export interface ForecastRow {
  month: string;
  fokontany: string;
  quartier: string;
  arrondissement: string;
  type: VType;
  pred: number;
  low: number;
  high: number;
}

export interface Forecast {
  available: boolean;
  synthetic: boolean;
  model: string;
  metrics: { mae: number; mape_pct: number; skill_vs_naive_pct: number };
  last_month: string;
  history: { month: string; bajaja: number; cyclo_pousse: number }[];
  current: { fokontany: string; quartier: string; arrondissement: string; type: VType; count: number }[];
  forecast: ForecastRow[];
}

export interface SimSeries {
  fokontany: string;
  quartier: string;
  arrondissement: string;
  reference_capacity: number | null;
  type: VType;
  current: number;
  mean_new: number;
  mean_retired: number;
  mean_requests: number;
}

export type Trend = "hausse" | "stable" | "baisse";

export interface GrowthZone {
  fokontany: string;
  quartier: string;
  arrondissement: string;
  type: VType;
  current: number;
  pred: number;
  pct: number;
  trend: Trend;
}

export interface GrowthHorizon {
  horizon: number;
  threshold_pct: number;
  target_month: string;
  metrics: {
    test_rows: number;
    train_rows: number;
    mae_vehicles: number;
    mae_no_change: number;
    mae_recent_trend: number;
    trend_accuracy_pct: number;
    trend_accuracy_no_change_pct: number;
    trend_accuracy_recent_pct: number;
  };
  importances: { label: string; weight: number }[];
  zones: GrowthZone[];
}

export interface ZoneGrowth {
  available: boolean;
  synthetic: boolean;
  model: string;
  last_month: string;
  history_months: string[];
  history: Record<string, number[]>; // clé « fokontany|type »
  horizons: Record<string, GrowthHorizon>;
}

export type DecisionStatus = "acceptee" | "reportee" | "rejetee";
export type Feature = "saturation" | "croissance_12m" | "prevision_3m" | "tension" | "non_conformite" | "incidents";

export interface Profile {
  key: string;
  name: string;
  color: string;
  description: string;
  action: string;
  count: number;
  fokontany: string[];
  means: Record<Feature, number>;
  z: Record<Feature, number>;
}

export interface ZoneProfile extends Record<Feature, number> {
  fokontany: string;
  quartier: string;
  arrondissement: string;
  profile: string;
  parc: number;
}

export interface Decision {
  id?: string;
  fokontany: string;
  action_key: string;
  title?: string;
  status: DecisionStatus;
  note: string | null;
  created_at: string;
  author: string | null;
}

export interface Recommendation {
  key: "gel" | "ouvrir" | "controle" | "plafond";
  title: string;
  why: string[];
  impact: { label: string; without: number; with: number; note?: string };
  score: number;
  priority: "haute" | "moyenne" | "basse";
  basis: string;
  alternatives?: Record<string, number>; // parc prévu par le modèle pour chaque mesure testée
  fokontany: string;
  quartier: string;
  arrondissement: string;
  profile: string;
  decision: Decision | null;
}

export interface DecisionSupport {
  available: boolean;
  synthetic: boolean;
  model: string;
  silhouette: number;
  features: Record<Feature, string>;
  profiles: Profile[];
  zones: ZoneProfile[];
  recommendations: Recommendation[];
  impact_model: {
    name: string;
    horizon_months: number;
    mae: number;
    mae_flux: number;
    mae_no_change: number;
    train_rows: number;
    test_rows: number;
    effect_per_entry: number;
    growth_model: string | null;
  };
}

export const analytics = {
  decisionSupport: () => api<DecisionSupport>("/analytics/decision-support"),
  decisions: () => api<(Decision & { id: string; title: string; score: number | null })[]>("/analytics/decisions"),
  decide: (body: { fokontany: string; action_key: string; title: string; status: DecisionStatus; note?: string; score?: number }) =>
    api<Decision>("/analytics/decisions", { method: "POST", body: JSON.stringify(body) }),
  zoneGrowth: () => api<ZoneGrowth>("/analytics/zone-growth"),
  forecast: () => api<Forecast>("/analytics/forecast"),
  simulationBase: () => api<{ last_month: string | null; series: SimSeries[] }>("/analytics/simulation/base"),
};

export const TYPE_LABEL: Record<VType, string> = { bajaja: "Bajaja", cyclo_pousse: "Cyclo-pousse" };
// Mêmes couleurs que les contours des véhicules sur la carte
export const TYPE_COLOR: Record<VType, string> = { bajaja: "#1FB6C1", cyclo_pousse: "#0F1F3D" };
export const monthLabel = (iso: string, long = false) =>
  new Date(`${iso.slice(0, 10)}T12:00:00`).toLocaleDateString("fr-FR", { month: long ? "long" : "short", year: long ? "numeric" : "2-digit" });
