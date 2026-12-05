import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Plus } from "lucide-react";
import { useState, type ChangeEvent, type FormEvent } from "react";

import { registry, type Driver, type Owner } from "@/api/registry";
import { DocBadge, OriginTag } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Field } from "@/components/ui/Field";
import { Modal } from "@/components/ui/Modal";
import { ErrorNote, Pager, SearchBox, TableShell, Td, Th } from "@/components/ui/Table";
import { useDebounced } from "@/hooks/useDebounced";

const PAGE_SIZE = 25;

export function OwnersPage() {
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [creating, setCreating] = useState(false);
  const q = useDebounced(search);
  const list = useQuery({
    queryKey: ["owners", q, page],
    queryFn: () => registry.owners({ q, page, page_size: PAGE_SIZE }),
    placeholderData: keepPreviousData,
  });

  return (
    <section className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-2.5">
        <SearchBox value={search} onChange={(v) => { setSearch(v); setPage(1); }} placeholder="Nom, CIN ou téléphone" />
        <Button onClick={() => setCreating(true)}>
          <Plus size={16} aria-hidden="true" /> Nouveau propriétaire
        </Button>
      </div>
      <ErrorNote error={list.error} />
      <TableShell footer={list.data && <Pager page={page} pageSize={PAGE_SIZE} total={list.data.total} onPage={setPage} />}>
        <thead>
          <tr>
            <Th>Nom</Th>
            <Th>CIN</Th>
            <Th>Téléphone</Th>
            <Th>Adresse</Th>
            <Th className="text-right">Véhicules</Th>
          </tr>
        </thead>
        <tbody>
          {list.data?.items.map((o) => (
            <tr key={o.id}>
              <Td className="font-semibold">{o.full_name} <OriginTag value={o.origin} /></Td>
              <Td>{o.cin ?? <span className="text-warn-text">Non renseigné</span>}</Td>
              <Td>{o.phone ?? "—"}</Td>
              <Td>{o.address ?? "—"}</Td>
              <Td className="text-right font-semibold">{o.vehicle_count}</Td>
            </tr>
          ))}
          {list.data?.items.length === 0 && (
            <tr><td colSpan={5} className="px-4 py-10 text-center text-muted">Aucun propriétaire trouvé.</td></tr>
          )}
        </tbody>
      </TableShell>
      <PersonModal kind="owner" open={creating} onClose={() => setCreating(false)} />
    </section>
  );
}

export function DriversPage() {
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [creating, setCreating] = useState(false);
  const q = useDebounced(search);
  const list = useQuery({
    queryKey: ["drivers", q, page],
    queryFn: () => registry.drivers({ q, page, page_size: PAGE_SIZE }),
    placeholderData: keepPreviousData,
  });

  return (
    <section className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-2.5">
        <SearchBox value={search} onChange={(v) => { setSearch(v); setPage(1); }} placeholder="Nom, CIN ou téléphone" />
        <Button onClick={() => setCreating(true)}>
          <Plus size={16} aria-hidden="true" /> Nouveau conducteur
        </Button>
      </div>
      <ErrorNote error={list.error} />
      <TableShell footer={list.data && <Pager page={page} pageSize={PAGE_SIZE} total={list.data.total} onPage={setPage} />}>
        <thead>
          <tr>
            <Th>Nom</Th>
            <Th>CIN</Th>
            <Th>Téléphone</Th>
            <Th>Véhicule actuel</Th>
            <Th>Certificat de capacité</Th>
          </tr>
        </thead>
        <tbody>
          {list.data?.items.map((d) => (
            <tr key={d.id}>
              <Td className="font-semibold">{d.full_name} <OriginTag value={d.origin} /></Td>
              <Td>{d.cin ?? <span className="text-warn-text">Non renseigné</span>}</Td>
              <Td>{d.phone ?? "—"}</Td>
              <Td>{d.current_vehicle ?? <span className="text-muted">Aucun</span>}</Td>
              <Td><DocBadge value={d.certificate_status} /></Td>
            </tr>
          ))}
          {list.data?.items.length === 0 && (
            <tr><td colSpan={5} className="px-4 py-10 text-center text-muted">Aucun conducteur trouvé.</td></tr>
          )}
        </tbody>
      </TableShell>
      <PersonModal kind="driver" open={creating} onClose={() => setCreating(false)} />
    </section>
  );
}

function PersonModal({ kind, open, onClose }: { kind: "owner" | "driver"; open: boolean; onClose: () => void }) {
  const qc = useQueryClient();
  const [f, setF] = useState({ full_name: "", cin: "", phone: "", address: "" });
  const set = (k: keyof typeof f) => (e: ChangeEvent<HTMLInputElement>) => setF((s) => ({ ...s, [k]: e.target.value }));

  const m = useMutation({
        mutationFn: (): Promise<Owner | Driver> => {
      const base = { full_name: f.full_name, cin: f.cin || undefined, phone: f.phone || undefined };
      return kind === "owner" ? registry.createOwner({ ...base, address: f.address || undefined }) : registry.createDriver(base);
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: [kind === "owner" ? "owners" : "drivers"] });
      setF({ full_name: "", cin: "", phone: "", address: "" });
      onClose();
    },
  });

  function submit(e: FormEvent) {
    e.preventDefault();
    m.mutate();
  }

  return (
    <Modal open={open} onClose={onClose} title={kind === "owner" ? "Nouveau propriétaire" : "Nouveau conducteur"}>
      <form onSubmit={submit} className="flex flex-col gap-4">
        <Field label="Nom complet" required value={f.full_name} onChange={set("full_name")} />
        <div className="grid grid-cols-2 gap-3">
          <Field label="N° CIN" value={f.cin} onChange={set("cin")} />
          <Field label="Téléphone" type="tel" value={f.phone} onChange={set("phone")} />
        </div>
        {kind === "owner" && <Field label="Adresse" value={f.address} onChange={set("address")} />}
        <ErrorNote error={m.error} />
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={onClose}>Annuler</Button>
          <Button type="submit" disabled={f.full_name.trim().length < 2 || m.isPending}>Enregistrer</Button>
        </div>
      </form>
    </Modal>
  );
}
