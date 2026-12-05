import { api, qs } from "@/api/client";

export type VehicleType = "bajaja" | "cyclo_pousse";
export type VehicleStatus = "active" | "suspended" | "retired";
export type DocumentType = "authorization" | "patent" | "capacity_certificate";
export type DocStatus = "valid" | "expiring" | "expired" | "unpaid" | "missing" | "no_driver";
export type Overall = "compliant" | "expiring" | "non_compliant";
export type DataOrigin = "official" | "synthetic" | "manual" | "gps_real" | "gps_simulated";

export interface Page<T> {
  items: T[];
  total: number;
  page: number;
  page_size: number;
}

export interface PersonRef {
  id: string;
  full_name: string;
}

export interface Owner {
  id: string;
  full_name: string;
  cin: string | null;
  phone: string | null;
  address: string | null;
  origin: DataOrigin;
  vehicle_count: number;
  created_at: string;
}

export interface Driver {
  id: string;
  full_name: string;
  cin: string | null;
  phone: string | null;
  origin: DataOrigin;
  current_vehicle: string | null;
  certificate_status: DocStatus | null;
  created_at: string;
}

export interface Zone {
  id: string;
  name: string;
  reference_capacity: number | null;
  origin: DataOrigin;
}

export interface VehicleListItem {
  id: string;
  plate: string;
  vehicle_type: VehicleType;
  status: VehicleStatus;
  zone: string | null;
  owner: PersonRef | null;
  driver: PersonRef | null;
  compliance: Overall;
  origin: DataOrigin;
}

export interface ComplianceItem {
  doc_type: DocumentType;
  status: DocStatus;
  label: string;
  expires_at: string | null;
  document_id: string | null;
}

export interface DocumentOut {
  id: string;
  doc_type: DocumentType;
  number: string | null;
  vehicle_id: string | null;
  driver_id: string | null;
  issued_at: string | null;
  expires_at: string | null;
  paid: boolean;
  amount_due: string | null;
  origin: DataOrigin;
  created_at: string;
}

export interface HistoryEntry {
  person: PersonRef;
  started_at: string;
  ended_at: string | null;
}

export interface VehicleDetail extends VehicleListItem {
  brand: string | null;
  model: string | null;
  color: string | null;
  zone_id: string | null;
  qr_serial: number;
  registered_at: string | null;
  compliance_detail: { overall: Overall; items: ComplianceItem[] };
  documents: DocumentOut[];
  driver_documents: DocumentOut[];
  ownership_history: HistoryEntry[];
  driver_history: HistoryEntry[];
}

export const TYPE_LABEL: Record<VehicleType, string> = { bajaja: "Bajaja", cyclo_pousse: "Cyclo-pousse" };
export const DOC_LABEL: Record<DocumentType, string> = {
  authorization: "Autorisation d'exploitation",
  patent: "Patente",
  capacity_certificate: "Certificat de capacité",
};
export const STATUS_LABEL: Record<VehicleStatus, string> = { active: "Actif", suspended: "Suspendu", retired: "Retiré" };

const json = (body: unknown) => ({ body: JSON.stringify(body) });

export const registry = {
  zones: () => api<Zone[]>("/zones"),

  vehicles: (p: { q?: string; vehicle_type?: string; zone_id?: string; compliance?: string; page?: number; page_size?: number }) =>
    api<Page<VehicleListItem>>(`/vehicles${qs(p)}`),
  vehicle: (id: string) => api<VehicleDetail>(`/vehicles/${id}`),
  createVehicle: (body: {
    plate: string; vehicle_type: VehicleType; brand?: string; model?: string; color?: string;
    zone_id?: string; owner_id: string; driver_id?: string;
  }) => api<VehicleDetail>("/vehicles", { method: "POST", ...json(body) }),
  updateVehicle: (id: string, body: Partial<{ brand: string; model: string; color: string; zone_id: string; status: VehicleStatus }>) =>
    api<VehicleDetail>(`/vehicles/${id}`, { method: "PATCH", ...json(body) }),
  transfer: (id: string, owner_id: string) =>
    api<VehicleDetail>(`/vehicles/${id}/transfer`, { method: "POST", ...json({ owner_id }) }),
  assignDriver: (id: string, driver_id: string | null) =>
    api<VehicleDetail>(`/vehicles/${id}/assign-driver`, { method: "POST", ...json({ driver_id }) }),

  owners: (p: { q?: string; page?: number; page_size?: number }) => api<Page<Owner>>(`/owners${qs(p)}`),
  createOwner: (body: { full_name: string; cin?: string; phone?: string; address?: string }) =>
    api<Owner>("/owners", { method: "POST", ...json(body) }),
  ownerVehicles: (id: string) => api<VehicleListItem[]>(`/owners/${id}/vehicles`),

  drivers: (p: { q?: string; page?: number; page_size?: number }) => api<Page<Driver>>(`/drivers${qs(p)}`),
  createDriver: (body: { full_name: string; cin?: string; phone?: string }) =>
    api<Driver>("/drivers", { method: "POST", ...json(body) }),

  createDocument: (body: {
    doc_type: DocumentType; number?: string; vehicle_id?: string; driver_id?: string;
    issued_at?: string; expires_at?: string; paid?: boolean; amount_due?: number;
  }) => api<DocumentOut>("/documents", { method: "POST", ...json(body) }),
  updateDocument: (id: string, body: Partial<{ number: string; issued_at: string; expires_at: string; paid: boolean; amount_due: number }>) =>
    api<DocumentOut>(`/documents/${id}`, { method: "PATCH", ...json(body) }),

  regenerateQr: (id: string) => api<{ payload: string; qr_serial: number }>(`/vehicles/${id}/qr/regenerate`, { method: "POST" }),
};

/** Date ISO → JJ/MM/AAAA, sans décalage de fuseau. */
export function frDate(iso: string | null | undefined): string {
  if (!iso) return "—";
  const [y, m, d] = iso.slice(0, 10).split("-");
  return `${d}/${m}/${y}`;
}
