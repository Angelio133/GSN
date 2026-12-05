import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import clsx from "clsx";
import { ChevronRight, Plus } from "lucide-react";
import { useState, type FormEvent } from "react";
import { useNavigate, useSearchParams } from "react-router";

import { api } from "@/api/client";
import { registry, TYPE_LABEL, type PersonRef, type VehicleType } from "@/api/registry";
import { PersonPicker } from "@/components/PersonPicker";
import { ComplianceBadge, OriginTag } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Field } from "@/components/ui/Field";
import { Modal } from "@/components/ui/Modal";
import { Select } from "@/components/ui/Select";
import { ErrorNote, Pager, SearchBox, TableShell, Td, Th } from "@/components/ui/Table";
import { useDebounced } from "@/hooks/useDebounced";

const PAGE_SIZE = 25;

interface Stats {
  total: number;
  by_compliance: { compliant: number; expiring: number; non_compliant: number };
  without_driver: number;
}

const CHIPS = [
  { value: "", label: "Tous", dot: "bg-navy" },
  { value: "compliant", label: "Conformes", dot: "bg-ok" },
  { value: "expiring", label: "Expirent sous 30 j", dot: "bg-warn" },
  { value: "non_compliant", label: "Non conformes", dot: "bg-bad" },
] as const;

export function VehiclesPage() {
  const navigate = useNavigate();
  // Filtres dans l'URL : un lien (ex. depuis l'accueil) ouvre la liste déjà filtrée, et le retour arrière les conserve
  const [params, setParams] = useSearchParams();
  const compliance = params.get("compliance") ?? "";
  const type = params.get("type") ?? "";
  const zone = params.get("zone") ?? "";
  const page = Number(params.get("page") ?? 1);
  const [search, setSearch] = useState(params.get("q") ?? "");
  const [creating, setCreating] = useState(false);
  const q = useDebounced(search);

  function setParam(key: string, value: string) {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value);
    else next.delete(key);
    if (key !== "page") next.delete("page");
    setParams(next, { replace: true });
  }

  const stats = useQuery({ queryKey: ["stats"], queryFn: () => api<Stats>("/stats/registry") });
  const zones = useQuery({ queryKey: ["zones"], queryFn: registry.zones, staleTime: 300_000 });
  const list = useQuery({
    queryKey: ["vehicles", q, type, zone, compliance, page],
    queryFn: () => registry.vehicles({ q, vehicle_type: type, zone_id: zone, compliance, page, page_size: PAGE_SIZE }),
    placeholderData: keepPreviousData,
  });

  const countFor = (v: string) =>
    !stats.data ? null : v === "" ? stats.data.total : stats.data.by_compliance[v as keyof Stats["by_compliance"]];

  return (
    <section className="flex flex-col gap-4">
      {/* Filtres rapides par conformité, avec les comptes */}
      <div className="flex flex-wrap gap-2" role="group" aria-label="Filtrer par conformité">
        {CHIPS.map((c) => (
          <button
            key={c.value}
            type="button"
            aria-pressed={compliance === c.value}
            onClick={() => setParam("compliance", c.value)}
            className={clsx(
              "flex min-h-10 items-center gap-2 rounded-full border px-4 text-[13px] font-semibold transition-colors",
              compliance === c.value ? "border-navy bg-navy text-white" : "border-line bg-white text-ink hover:border-navy",
            )}
          >
            <span className={clsx("size-2 rounded-full", c.dot, compliance === c.value && c.value === "" && "bg-white")} />
            {c.label}
            <span className={clsx("tabular-nums", compliance === c.value ? "text-white/70" : "text-muted")}>{countFor(c.value) ?? "…"}</span>
          </button>
        ))}
      </div>

      <div className="flex flex-wrap items-center gap-2.5">
        <SearchBox
          value={search}
          onChange={(v) => {
            setSearch(v);
            setParam("q", v);
          }}
          placeholder="Immatriculation, propriétaire, conducteur"
        />
        <Select aria-label="Type" value={type} onChange={(e) => setParam("type", e.target.value)}>
          <option value="">Tous les types</option>
          <option value="bajaja">Bajaja</option>
          <option value="cyclo_pousse">Cyclo-pousse</option>
        </Select>
        <Select aria-label="Quartier" value={zone} onChange={(e) => setParam("zone", e.target.value)}>
          <option value="">Tous les quartiers</option>
          {zones.data?.map((z) => (
            <option key={z.id} value={z.id}>
              {z.name}
            </option>
          ))}
        </Select>
        <Button onClick={() => setCreating(true)}>
          <Plus size={16} aria-hidden="true" />
          Enregistrer un véhicule
        </Button>
      </div>

      <ErrorNote error={list.error} />

      <TableShell
        footer={list.data && <Pager page={page} pageSize={PAGE_SIZE} total={list.data.total} onPage={(p) => setParam("page", String(p))} />}
      >
        <thead>
          <tr>
            <Th>Immatriculation</Th>
            <Th>Type</Th>
            <Th>Propriétaire</Th>
            <Th>Conducteur</Th>
            <Th>Quartier</Th>
            <Th>Conformité</Th>
            <Th />
          </tr>
        </thead>
        <tbody className={clsx(list.isPlaceholderData && "opacity-60 transition-opacity")}>
          {list.isLoading &&
            Array.from({ length: 6 }).map((_, i) => (
              <tr key={i}>
                <td colSpan={7} className="border-t border-[#F0F2F5] px-4 py-3">
                  <div className="h-4 animate-pulse rounded bg-canvas" />
                </td>
              </tr>
            ))}
          {list.data?.items.length === 0 && (
            <tr>
              <td colSpan={7} className="px-4 py-10 text-center text-muted">
                Aucun véhicule ne correspond à ces critères.
              </td>
            </tr>
          )}
          {list.data?.items.map((v) => (
            <tr
              key={v.id}
              tabIndex={0}
              onClick={() => navigate(`/registre/vehicules/${v.id}`)}
              onKeyDown={(e) => e.key === "Enter" && navigate(`/registre/vehicules/${v.id}`)}
              className="group cursor-pointer outline-none hover:bg-canvas focus-visible:bg-canvas"
            >
              <Td>
                <span className="font-bold text-navy group-hover:text-teal-dark">{v.plate}</span> <OriginTag value={v.origin} />
              </Td>
              <Td>{TYPE_LABEL[v.vehicle_type]}</Td>
              <Td>{v.owner?.full_name ?? "—"}</Td>
              <Td>{v.driver?.full_name ?? <span className="font-semibold text-warn-text">Non associé</span>}</Td>
              <Td>{v.zone ?? "—"}</Td>
              <Td>
                <ComplianceBadge value={v.compliance} />
              </Td>
              <Td className="w-8 text-muted">
                <ChevronRight size={16} className="transition-transform group-hover:translate-x-0.5" aria-hidden="true" />
              </Td>
            </tr>
          ))}
        </tbody>
      </TableShell>

      <CreateVehicleModal open={creating} onClose={() => setCreating(false)} zones={zones.data ?? []} />
    </section>
  );
}

function CreateVehicleModal({
  open,
  onClose,
  zones,
}: {
  open: boolean;
  onClose: () => void;
  zones: { id: string; name: string }[];
}) {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [plate, setPlate] = useState("");
  const [type, setType] = useState<VehicleType>("bajaja");
  const [brand, setBrand] = useState("");
  const [zone, setZone] = useState("");
  const [owner, setOwner] = useState<PersonRef | null>(null);
  const [driver, setDriver] = useState<PersonRef | null>(null);

  const create = useMutation({
    mutationFn: () =>
      registry.createVehicle({
        plate,
        vehicle_type: type,
        brand: brand || undefined,
        zone_id: zone || undefined,
        owner_id: owner!.id,
        driver_id: driver?.id,
      }),
    onSuccess: (v) => {
      qc.invalidateQueries({ queryKey: ["vehicles"] });
      qc.invalidateQueries({ queryKey: ["stats"] });
      setPlate("");
      setBrand("");
      setOwner(null);
      setDriver(null);
      onClose();
      navigate(`/registre/vehicules/${v.id}`);
    },
  });

  function submit(e: FormEvent) {
    e.preventDefault();
    if (owner) create.mutate();
  }

  return (
    <Modal open={open} onClose={onClose} title="Enregistrer un véhicule">
      <form onSubmit={submit} className="flex flex-col gap-4">
        <div className="grid grid-cols-2 gap-3">
          <Field label="Immatriculation" required value={plate} onChange={(e) => setPlate(e.target.value)} placeholder="TMV 1187-A" autoFocus />
          <Select label="Type" value={type} onChange={(e) => setType(e.target.value as VehicleType)}>
            <option value="bajaja">Bajaja</option>
            <option value="cyclo_pousse">Cyclo-pousse</option>
          </Select>
          <Field label="Marque (facultatif)" value={brand} onChange={(e) => setBrand(e.target.value)} />
          <Select label="Quartier" value={zone} onChange={(e) => setZone(e.target.value)}>
            <option value="">Non renseigné</option>
            {zones.map((z) => (
              <option key={z.id} value={z.id}>
                {z.name}
              </option>
            ))}
          </Select>
        </div>
        <PersonPicker kind="owner" label="Propriétaire" value={owner} onChange={setOwner} />
        <PersonPicker kind="driver" label="Conducteur (facultatif)" value={driver} onChange={setDriver} />
        <ErrorNote error={create.error} />
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={onClose}>
            Annuler
          </Button>
          <Button type="submit" disabled={!plate || !owner || create.isPending}>
            {create.isPending ? "Enregistrement…" : "Enregistrer"}
          </Button>
        </div>
        <p className="text-xs text-muted">
          Le propriétaire et le conducteur doivent exister dans le registre (onglets Propriétaires et Conducteurs).
        </p>
      </form>
    </Modal>
  );
}