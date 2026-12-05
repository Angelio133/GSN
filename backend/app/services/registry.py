"""Accès au registre : propriétaire et conducteur actuels, conformité calculée en lot."""
import uuid
from collections import defaultdict
from datetime import date

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.models import (
    Document,
    DocumentType,
    Driver,
    DriverAssignment,
    Owner,
    Vehicle,
    VehicleOwnership,
)
from app.schemas.registry import (
    Compliance,
    ComplianceItem,
    DocumentOut,
    HistoryEntry,
    PersonRef,
    VehicleDetail,
    VehicleListItem,
)
from app.services.compliance_rules import (
    LABELS_FR,
    DocFacts,
    DocStatus,
    document_status,
    overall_status,
)


def current_owners(db: Session, vehicle_ids: list[uuid.UUID]) -> dict[uuid.UUID, Owner]:
    if not vehicle_ids:
        return {}
    rows = db.execute(
        select(VehicleOwnership.vehicle_id, Owner)
        .join(Owner, Owner.id == VehicleOwnership.owner_id)
        .where(VehicleOwnership.vehicle_id.in_(vehicle_ids), VehicleOwnership.ended_at.is_(None))
    ).all()
    return {vid: owner for vid, owner in rows}


def current_drivers(db: Session, vehicle_ids: list[uuid.UUID]) -> dict[uuid.UUID, Driver]:
    if not vehicle_ids:
        return {}
    rows = db.execute(
        select(DriverAssignment.vehicle_id, Driver)
        .join(Driver, Driver.id == DriverAssignment.driver_id)
        .where(DriverAssignment.vehicle_id.in_(vehicle_ids), DriverAssignment.ended_at.is_(None))
    ).all()
    return {vid: driver for vid, driver in rows}


def _latest(docs: list[Document]) -> Document | None:
    return max(docs, key=lambda d: d.expires_at or date.max) if docs else None


def compliance_for(
    db: Session, vehicle_ids: list[uuid.UUID], drivers: dict[uuid.UUID, Driver]
) -> dict[uuid.UUID, Compliance]:
    """Conformité de plusieurs véhicules en 2 requêtes."""
    today = date.today()
    soon = get_settings().expiring_soon_days

    vehicle_docs: dict[tuple[uuid.UUID, DocumentType], list[Document]] = defaultdict(list)
    for doc in db.scalars(select(Document).where(Document.vehicle_id.in_(vehicle_ids))) if vehicle_ids else []:
        vehicle_docs[(doc.vehicle_id, doc.doc_type)].append(doc)

    driver_ids = [d.id for d in drivers.values()]
    certs: dict[uuid.UUID, list[Document]] = defaultdict(list)
    if driver_ids:
        for doc in db.scalars(select(Document).where(Document.driver_id.in_(driver_ids),
                                                     Document.doc_type == DocumentType.capacity_certificate)):
            certs[doc.driver_id].append(doc)

    result: dict[uuid.UUID, Compliance] = {}
    for vid in vehicle_ids:
        items: list[ComplianceItem] = []
        for doc_type, must_pay in ((DocumentType.authorization, False), (DocumentType.patent, True)):
            doc = _latest(vehicle_docs.get((vid, doc_type), []))
            s = document_status(DocFacts(doc.expires_at, doc.paid) if doc else None, today, soon, must_pay)
            items.append(ComplianceItem(doc_type=doc_type, status=s, label=LABELS_FR[s],
                                        expires_at=doc.expires_at if doc else None,
                                        document_id=doc.id if doc else None))
        driver = drivers.get(vid)
        if driver is None:
            s, cert = DocStatus.no_driver, None
        else:
            cert = _latest(certs.get(driver.id, []))
            s = document_status(DocFacts(cert.expires_at, cert.paid) if cert else None, today, soon)
        items.append(ComplianceItem(doc_type=DocumentType.capacity_certificate, status=s, label=LABELS_FR[s],
                                    expires_at=cert.expires_at if cert else None,
                                    document_id=cert.id if cert else None))
        result[vid] = Compliance(overall=overall_status([i.status for i in items]), items=items)
    return result


def ref(person: Owner | Driver | None) -> PersonRef | None:
    return PersonRef(id=person.id, full_name=person.full_name) if person else None


def list_items(db: Session, vehicles: list[Vehicle]) -> list[VehicleListItem]:
    ids = [v.id for v in vehicles]
    owners, drivers = current_owners(db, ids), current_drivers(db, ids)
    comp = compliance_for(db, ids, drivers)
    return [
        VehicleListItem(
            id=v.id, plate=v.plate, vehicle_type=v.vehicle_type, status=v.status,
            zone=v.zone.name if v.zone else None, owner=ref(owners.get(v.id)), driver=ref(drivers.get(v.id)),
            compliance=comp[v.id].overall, origin=v.origin,
        )
        for v in vehicles
    ]


def vehicle_detail(db: Session, v: Vehicle) -> VehicleDetail:
    owners, drivers = current_owners(db, [v.id]), current_drivers(db, [v.id])
    comp = compliance_for(db, [v.id], drivers)[v.id]
    driver = drivers.get(v.id)

    docs = list(db.scalars(select(Document).where(Document.vehicle_id == v.id)
                           .order_by(Document.expires_at.desc().nulls_first())))
    driver_docs = list(db.scalars(select(Document).where(Document.driver_id == driver.id)
                                  .order_by(Document.expires_at.desc().nulls_first()))) if driver else []

    own_hist = db.execute(select(VehicleOwnership, Owner).join(Owner, Owner.id == VehicleOwnership.owner_id)
                          .where(VehicleOwnership.vehicle_id == v.id)
                          .order_by(VehicleOwnership.started_at.desc())).all()
    drv_hist = db.execute(select(DriverAssignment, Driver).join(Driver, Driver.id == DriverAssignment.driver_id)
                          .where(DriverAssignment.vehicle_id == v.id)
                          .order_by(DriverAssignment.started_at.desc())).all()

    return VehicleDetail(
        id=v.id, plate=v.plate, vehicle_type=v.vehicle_type, status=v.status,
        zone=v.zone.name if v.zone else None, zone_id=v.zone_id,
        owner=ref(owners.get(v.id)), driver=ref(driver), compliance=comp.overall, origin=v.origin,
        brand=v.brand, model=v.model, color=v.color, qr_serial=v.qr_serial, registered_at=v.registered_at,
        compliance_detail=comp,
        documents=[DocumentOut.model_validate(d) for d in docs],
        driver_documents=[DocumentOut.model_validate(d) for d in driver_docs],
        ownership_history=[HistoryEntry(person=ref(o), started_at=h.started_at, ended_at=h.ended_at) for h, o in own_hist],
        driver_history=[HistoryEntry(person=ref(d), started_at=h.started_at, ended_at=h.ended_at) for h, d in drv_hist],
    )
