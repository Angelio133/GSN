import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, Download, FilePlus2, Printer, RefreshCw } from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";
import { Link, useParams } from "react-router";

import { apiBlob } from "@/api/client";
import {
  DOC_LABEL,
  frDate,
  registry,
  STATUS_LABEL,
  TYPE_LABEL,
  type DocumentOut,
  type DocumentType,
  type HistoryEntry,
  type PersonRef,
  type VehicleDetail,
} from "@/api/registry";
import { PersonPicker } from "@/components/PersonPicker";
import { ComplianceBadge, DocBadge, OriginTag } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Field } from "@/components/ui/Field";
import { Modal } from "@/components/ui/Modal";
import { Select } from "@/components/ui/Select";
import { ErrorNote, TableShell, Td, Th } from "@/components/ui/Table";

const BAR: Record<string, string> = {
  valid: "bg-ok",
  expiring: "bg-warn",
  expired: "bg-bad",
  unpaid: "bg-bad",
  missing: "bg-bad",
  no_driver: "bg-warn",
};

export function VehicleDetailPage() {
  const { id = "" } = useParams();
  const qc = useQueryClient();
  const v = useQuery({ queryKey: ["vehicle", id], queryFn: () => registry.vehicle(id) });
  const [modal, setModal] = useState<null | "owner" | "driver" | "document">(null);

  const refresh = (data: VehicleDetail) => {
    qc.setQueryData(["vehicle", id], data);
    qc.invalidateQueries({ queryKey: ["vehicles"] });
    setModal(null);
  };

  if (v.isLoading) return <p className="text-muted">Chargement…</p>;
  if (v.error || !v.data) return <ErrorNote error={v.error ?? new Error("Véhicule introuvable")} />;
  const d = v.data;

  return (
    <section className="flex flex-col gap-5">
      <Link to="/registre" className="flex items-center gap-1.5 text-sm font-semibold text-sky-dark hover:text-navy">
        <ArrowLeft size={15} aria-hidden="true" /> Retour au registre
      </Link>

      <div className="flex flex-wrap items-center gap-4 rounded-3xl bg-navy px-7 py-6 text-white">
        <div className="flex-1">
          <p className="text-sm text-[#9FB0C8]">
            {TYPE_LABEL[d.vehicle_type]} · {d.zone ?? "quartier non renseigné"} · {STATUS_LABEL[d.status]}
          </p>
          <h2 className="mt-1 font-display text-4xl font-extrabold tracking-wide">{d.plate}</h2>
        </div>
        <div className="rounded-2xl bg-white px-4 py-3">
          <ComplianceBadge value={d.compliance} />
        </div>
        {d.origin === "synthetic" && (
          <span className="rounded-md border border-dashed border-white/40 px-2 py-1 text-xs text-white/80">
            Donnée de démonstration
          </span>
        )}
      </div>

      <div className="grid gap-4 md:grid-cols-3">
        {d.compliance_detail.items.map((item) => (
          <div key={item.doc_type} className="flex gap-3 rounded-2xl border border-line bg-white p-4">
            <span className={`w-1.5 rounded-full ${BAR[item.status]}`} aria-hidden="true" />
            <div className="flex flex-col gap-1">
              <span className="text-[13px] font-semibold">{DOC_LABEL[item.doc_type]}</span>
              <DocBadge value={item.status} />
              <span className="text-xs text-muted">
                {item.expires_at ? `Échéance ${frDate(item.expires_at)}` : "Pas de date d'échéance"}
              </span>
            </div>
          </div>
        ))}
      </div>

      <div className="grid gap-4 lg:grid-cols-[1fr_320px]">
        <div className="flex flex-col gap-4">
          <div className="grid gap-4 md:grid-cols-2">
            <ActorCard
              title="Propriétaire"
              person={d.owner}
              history={d.ownership_history}
              action="Changer de propriétaire"
              onAction={() => setModal("owner")}
            />
            <ActorCard
              title="Conducteur"
              person={d.driver}
              history={d.driver_history}
              action={d.driver ? "Changer de conducteur" : "Associer un conducteur"}
              onAction={() => setModal("driver")}
            />
          </div>

          <div className="flex items-center justify-between">
            <h3 className="font-display text-lg font-bold">Documents</h3>
            <Button variant="outline" onClick={() => setModal("document")}>
              <FilePlus2 size={16} aria-hidden="true" /> Ajouter un document
            </Button>
          </div>
          <DocumentsTable docs={[...d.documents, ...d.driver_documents]} />
        </div>

        <QrCard vehicle={d} onChanged={() => qc.invalidateQueries({ queryKey: ["vehicle", id] })} />
      </div>

      <Modal open={modal === "owner"} onClose={() => setModal(null)} title="Changer de propriétaire">
        <ChangePerson kind="owner" onSubmit={(p) => registry.transfer(id, p!.id)} onDone={refresh} />
      </Modal>
      <Modal open={modal === "driver"} onClose={() => setModal(null)} title="Conducteur du véhicule">
        <ChangePerson kind="driver" allowNone={!!d.driver} onSubmit={(p) => registry.assignDriver(id, p?.id ?? null)} onDone={refresh} />
      </Modal>
      <Modal open={modal === "document"} onClose={() => setModal(null)} title="Ajouter un document">
        <AddDocument vehicle={d} onDone={() => { qc.invalidateQueries({ queryKey: ["vehicle", id] }); setModal(null); }} />
      </Modal>
    </section>
  );
}

function ActorCard({
  title, person, history, action, onAction,
}: { title: string; person: PersonRef | null; history: HistoryEntry[]; action: string; onAction: () => void }) {
  const past = history.filter((h) => h.ended_at);
  return (
    <div className="flex flex-col gap-3 rounded-2xl border border-line bg-white p-5">
      <p className="text-[11px] font-bold tracking-[0.1em] text-muted uppercase">{title}</p>
      <p className="font-display text-lg font-bold">{person?.full_name ?? <span className="text-warn-text">Aucun</span>}</p>
      {past.length > 0 && (
        <details className="text-[13px] text-ink-2">
          <summary className="cursor-pointer font-semibold">Historique ({past.length})</summary>
          <ul className="mt-2 flex flex-col gap-1">
            {past.map((h) => (
              <li key={h.started_at}>
                {h.person.full_name} · {frDate(h.started_at)} → {frDate(h.ended_at)}
              </li>
            ))}
          </ul>
        </details>
      )}
      <button type="button" onClick={onAction} className="self-start text-[13px] font-semibold text-sky-dark hover:text-navy">
        {action}
      </button>
    </div>
  );
}

function DocumentsTable({ docs }: { docs: DocumentOut[] }) {
  return (
    <TableShell>
      <thead>
        <tr>
          <Th>Document</Th>
          <Th>Numéro</Th>
          <Th>Délivré</Th>
          <Th>Échéance</Th>
          <Th>Paiement</Th>
        </tr>
      </thead>
      <tbody>
        {docs.length === 0 && (
          <tr>
            <td colSpan={5} className="px-4 py-8 text-center text-muted">Aucun document enregistré.</td>
          </tr>
        )}
        {docs.map((doc) => (
          <tr key={doc.id}>
            <Td className="font-semibold">
              {DOC_LABEL[doc.doc_type]} <OriginTag value={doc.origin} />
            </Td>
            <Td>{doc.number ?? "—"}</Td>
            <Td>{frDate(doc.issued_at)}</Td>
            <Td>{frDate(doc.expires_at)}</Td>
            <Td>
              {doc.paid ? (
                <span className="text-ok-text">Payé</span>
              ) : (
                <span className="font-semibold text-bad-text">
                  Impayé{doc.amount_due ? ` · ${Number(doc.amount_due).toLocaleString("fr-FR")} Ar` : ""}
                </span>
              )}
            </Td>
          </tr>
        ))}
      </tbody>
    </TableShell>
  );
}

function ChangePerson({
  kind, allowNone = false, onSubmit, onDone,
}: {
  kind: "owner" | "driver";
  allowNone?: boolean;
  onSubmit: (p: PersonRef | null) => Promise<VehicleDetail>;
  onDone: (d: VehicleDetail) => void;
}) {
  const [person, setPerson] = useState<PersonRef | null>(null);
  const m = useMutation({ mutationFn: (p: PersonRef | null) => onSubmit(p), onSuccess: onDone });
  return (
    <div className="flex flex-col gap-4">
      <PersonPicker kind={kind} label={kind === "owner" ? "Nouveau propriétaire" : "Nouveau conducteur"} value={person} onChange={setPerson} />
      <p className="text-xs text-muted">L'ancienne association est conservée dans l'historique.</p>
      <ErrorNote error={m.error} />
      <div className="flex justify-between gap-2">
        {allowNone ? (
          <Button variant="ghost" onClick={() => m.mutate(null)} disabled={m.isPending}>Retirer le conducteur</Button>
        ) : <span />}
        <Button onClick={() => person && m.mutate(person)} disabled={!person || m.isPending}>Confirmer</Button>
      </div>
    </div>
  );
}

function AddDocument({ vehicle, onDone }: { vehicle: VehicleDetail; onDone: () => void }) {
  const [type, setType] = useState<DocumentType>("authorization");
  const [number, setNumber] = useState("");
  const [issued, setIssued] = useState("");
  const [expires, setExpires] = useState("");
  const [paid, setPaid] = useState(true);
  const [amount, setAmount] = useState("");
  const forDriver = type === "capacity_certificate";

  const m = useMutation({
    mutationFn: () =>
      registry.createDocument({
        doc_type: type,
        number: number || undefined,
        vehicle_id: forDriver ? undefined : vehicle.id,
        driver_id: forDriver ? vehicle.driver?.id : undefined,
        issued_at: issued || undefined,
        expires_at: expires || undefined,
        paid,
        amount_due: !paid && amount ? Number(amount) : undefined,
      }),
    onSuccess: onDone,
  });

  function submit(e: FormEvent) {
    e.preventDefault();
    m.mutate();
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-4">
      <Select label="Type de document" value={type} onChange={(e) => setType(e.target.value as DocumentType)}>
        <option value="authorization">Autorisation d'exploitation</option>
        <option value="patent">Patente</option>
        <option value="capacity_certificate">Certificat de capacité (conducteur)</option>
      </Select>
      {forDriver && !vehicle.driver && (
        <p className="rounded-xl bg-warn-bg px-4 py-3 text-sm text-warn-text">Associez d'abord un conducteur au véhicule.</p>
      )}
      {forDriver && vehicle.driver && <p className="text-sm text-ink-2">Pour le conducteur {vehicle.driver.full_name}.</p>}
      <Field label="Numéro" value={number} onChange={(e) => setNumber(e.target.value)} />
      <div className="grid grid-cols-2 gap-3">
        <Field label="Délivré le" type="date" value={issued} onChange={(e) => setIssued(e.target.value)} />
        <Field label="Expire le" type="date" value={expires} onChange={(e) => setExpires(e.target.value)} />
      </div>
      {type === "patent" && (
        <div className="grid grid-cols-2 items-end gap-3">
          <label className="flex min-h-11 items-center gap-2 text-sm font-semibold">
            <input type="checkbox" checked={paid} onChange={(e) => setPaid(e.target.checked)} className="size-4 accent-teal" />
            Patente payée
          </label>
          {!paid && <Field label="Montant dû (Ar)" type="number" min={0} value={amount} onChange={(e) => setAmount(e.target.value)} />}
        </div>
      )}
      <ErrorNote error={m.error} />
      <div className="flex justify-end">
        <Button type="submit" disabled={m.isPending || (forDriver && !vehicle.driver)}>
          {m.isPending ? "Enregistrement…" : "Enregistrer le document"}
        </Button>
      </div>
    </form>
  );
}

function QrCard({ vehicle, onChanged }: { vehicle: VehicleDetail; onChanged: () => void }) {
  const [url, setUrl] = useState<string | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [confirm, setConfirm] = useState(false);

  useEffect(() => {
    let objectUrl: string | null = null;
    let cancelled = false;
    setError(null);
    apiBlob(`/vehicles/${vehicle.id}/qr.png`)
      .then((blob) => {
        if (cancelled) return;
        objectUrl = URL.createObjectURL(blob);
        setUrl(objectUrl);
      })
      .catch((e) => !cancelled && setError(e));
    return () => {
      cancelled = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [vehicle.id, vehicle.qr_serial]);

  const regen = useMutation({
    mutationFn: () => registry.regenerateQr(vehicle.id),
    onSuccess: () => {
      setConfirm(false);
      onChanged();
    },
  });

  return (
    <aside className="flex h-fit flex-col items-center gap-3 rounded-2xl border border-line bg-white p-5 text-center print:border-0">
      <p className="self-start text-[11px] font-bold tracking-[0.1em] text-muted uppercase">QR code signé</p>
      <div className="flex aspect-square w-full max-w-[240px] items-center justify-center rounded-xl bg-canvas">
        {url ? <img src={url} alt={`QR code du véhicule ${vehicle.plate}`} className="w-full rounded-xl" /> : <span className="text-sm text-muted">…</span>}
      </div>
      <p className="font-display text-xl font-extrabold tracking-wide">{vehicle.plate}</p>
      <p className="text-xs text-muted">Version n° {vehicle.qr_serial} · vérifiable hors ligne par l'agent</p>
      <ErrorNote error={error ?? regen.error} />
      <div className="flex w-full gap-2 print:hidden">
        <a
          href={url ?? undefined}
          download={`qr-${vehicle.plate.replace(/\s+/g, "_")}.png`}
          className="flex min-h-10 flex-1 items-center justify-center gap-1.5 rounded-full border border-navy text-[13px] font-semibold"
        >
          <Download size={15} aria-hidden="true" /> Télécharger
        </a>
        <button
          type="button"
          onClick={() => window.print()}
          className="flex min-h-10 flex-1 items-center justify-center gap-1.5 rounded-full border border-navy text-[13px] font-semibold"
        >
          <Printer size={15} aria-hidden="true" /> Imprimer
        </button>
      </div>
      {!confirm ? (
        <button type="button" onClick={() => setConfirm(true)} className="flex items-center gap-1.5 text-[13px] font-semibold text-sky-dark hover:text-navy print:hidden">
          <RefreshCw size={14} aria-hidden="true" /> Émettre un nouveau QR
        </button>
      ) : (
        <div className="flex w-full flex-col gap-2 rounded-xl bg-warn-bg p-3 text-left text-[13px] text-warn-text print:hidden">
          L'ancien QR collé sur le véhicule ne sera plus accepté au contrôle.
          <div className="flex gap-2">
            <Button variant="outline" className="min-h-9 flex-1" onClick={() => setConfirm(false)}>Annuler</Button>
            <Button className="min-h-9 flex-1" onClick={() => regen.mutate()} disabled={regen.isPending}>Confirmer</Button>
          </div>
        </div>
      )}
    </aside>
  );
}
