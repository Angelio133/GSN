import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import clsx from "clsx";
import { useState } from "react";
import { Link } from "react-router";

import { api, qs } from "@/api/client";
import { frDate, type Page } from "@/api/registry";
import { Select } from "@/components/ui/Select";
import { ErrorNote, Pager, TableShell, Td, Th } from "@/components/ui/Table";

interface Inspection {
  id: string;
  vehicle_id: string;
  plate: string;
  agent: { full_name: string };
  result: "ok" | "warning" | "offense";
  notes: string | null;
  performed_at: string;
  synced_at: string;
}
interface Incident {
  id: string;
  vehicle_id: string | null;
  plate: string | null;
  reporter: { full_name: string };
  kind: "anomaly" | "accident" | "offense";
  description: string;
  status: "open" | "in_progress" | "closed";
  created_at: string;
}

const RESULT = {
  ok: { label: "En règle", cls: "bg-ok-bg text-ok-text" },
  warning: { label: "Avertissement", cls: "bg-warn-bg text-warn-text" },
  offense: { label: "Infraction", cls: "bg-bad-bg text-bad-text" },
};
const KIND = { anomaly: "Anomalie", accident: "Accident", offense: "Infraction" };
const STATUS = { open: "Ouvert", in_progress: "En cours", closed: "Clos" };
const PAGE_SIZE = 25;

function time(iso: string) {
  return `${frDate(iso)} ${iso.slice(11, 16)}`;
}

export function ControlsPage() {
  const [tab, setTab] = useState<"inspections" | "incidents">("inspections");
  return (
    <div className="mx-auto flex w-full max-w-7xl flex-1 flex-col gap-6 px-8 pt-4 pb-12">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="mb-2 text-xs font-bold tracking-[0.12em] text-teal-dark uppercase">Terrain</p>
          <h1 className="font-display text-[34px] font-extrabold tracking-tight">Contrôles et signalements</h1>
        </div>
        <div className="flex gap-1 rounded-full border border-line bg-white p-1">
          {(["inspections", "incidents"] as const).map((t) => (
            <button
              key={t}
              type="button"
              aria-pressed={tab === t}
              onClick={() => setTab(t)}
              className={clsx("min-h-10 rounded-full px-4 text-[13px] font-semibold", tab === t ? "bg-navy text-white" : "text-ink-2")}
            >
              {t === "inspections" ? "Contrôles" : "Signalements"}
            </button>
          ))}
        </div>
      </div>
      {tab === "inspections" ? <Inspections /> : <Incidents />}
    </div>
  );
}

function Inspections() {
  const [result, setResult] = useState("");
  const [page, setPage] = useState(1);
  const q = useQuery({
    queryKey: ["inspections", result, page],
    queryFn: () => api<Page<Inspection>>(`/inspections${qs({ result, page, page_size: PAGE_SIZE })}`),
    placeholderData: keepPreviousData,
    refetchInterval: 15_000, // les contrôles synchronisés apparaissent sans recharger
  });
  return (
    <section className="flex flex-col gap-4">
      <div className="flex gap-2">
        <Select aria-label="Résultat" value={result} onChange={(e) => { setResult(e.target.value); setPage(1); }}>
          <option value="">Tous les résultats</option>
          <option value="ok">En règle</option>
          <option value="warning">Avertissement</option>
          <option value="offense">Infraction</option>
        </Select>
      </div>
      <ErrorNote error={q.error} />
      <TableShell footer={q.data && <Pager page={page} pageSize={PAGE_SIZE} total={q.data.total} onPage={setPage} note="actualisé toutes les 15 s" />}>
        <thead>
          <tr><Th>Date</Th><Th>Véhicule</Th><Th>Résultat</Th><Th>Motif</Th><Th>Agent</Th><Th>Reçu</Th></tr>
        </thead>
        <tbody>
          {q.data?.items.length === 0 && <tr><td colSpan={6} className="px-4 py-10 text-center text-muted">Aucun contrôle pour l'instant.</td></tr>}
          {q.data?.items.map((i) => (
            <tr key={i.id}>
              <Td>{time(i.performed_at)}</Td>
              <Td><Link to={`/registre/vehicules/${i.vehicle_id}`} className="font-bold text-navy hover:text-teal-dark">{i.plate}</Link></Td>
              <Td><span className={clsx("rounded-md px-2 py-1 text-xs font-bold", RESULT[i.result].cls)}>{RESULT[i.result].label}</span></Td>
              <Td className="max-w-xs truncate">{i.notes ?? "—"}</Td>
              <Td>{i.agent.full_name}</Td>
              <Td className="text-muted">{time(i.synced_at)}</Td>
            </tr>
          ))}
        </tbody>
      </TableShell>
    </section>
  );
}

function Incidents() {
  const qc = useQueryClient();
  const [page, setPage] = useState(1);
  const q = useQuery({
    queryKey: ["incidents", page],
    queryFn: () => api<Page<Incident>>(`/incidents${qs({ page, page_size: PAGE_SIZE })}`),
    placeholderData: keepPreviousData,
    refetchInterval: 15_000,
  });
  const m = useMutation({
    mutationFn: ({ id, status }: { id: string; status: Incident["status"] }) =>
      api<Incident>(`/incidents/${id}`, { method: "PATCH", body: JSON.stringify({ status }) }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["incidents"] }),
  });
  return (
    <section className="flex flex-col gap-4">
      <ErrorNote error={q.error ?? m.error} />
      <TableShell footer={q.data && <Pager page={page} pageSize={PAGE_SIZE} total={q.data.total} onPage={setPage} />}>
        <thead>
          <tr><Th>Date</Th><Th>Type</Th><Th>Véhicule</Th><Th>Description</Th><Th>Agent</Th><Th>Statut</Th></tr>
        </thead>
        <tbody>
          {q.data?.items.length === 0 && <tr><td colSpan={6} className="px-4 py-10 text-center text-muted">Aucun signalement.</td></tr>}
          {q.data?.items.map((i) => (
            <tr key={i.id}>
              <Td>{time(i.created_at)}</Td>
              <Td className="font-semibold">{KIND[i.kind]}</Td>
              <Td>{i.plate && i.vehicle_id ? <Link to={`/registre/vehicules/${i.vehicle_id}`} className="font-bold text-navy">{i.plate}</Link> : "—"}</Td>
              <Td className="max-w-sm truncate">{i.description}</Td>
              <Td>{i.reporter.full_name}</Td>
              <Td>
                <Select aria-label="Statut" value={i.status} onChange={(e) => m.mutate({ id: i.id, status: e.target.value as Incident["status"] })} className="min-h-9">
                  {Object.entries(STATUS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
                </Select>
              </Td>
            </tr>
          ))}
        </tbody>
      </TableShell>
    </section>
  );
}
