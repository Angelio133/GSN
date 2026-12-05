"""Véhicules : registre, historiques, documents, conformité."""
import uuid
from datetime import UTC, datetime

from fastapi import APIRouter, Depends, HTTPException, Query, Request, status
from sqlalchemy import or_, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.audit import audit
from app.core.deps import require_roles
from app.db.session import get_db
from app.models import (
    Document,
    DocumentType,
    Driver,
    DriverAssignment,
    Owner,
    RoleCode,
    User,
    Vehicle,
    VehicleOwnership,
    VehicleStatus,
    VehicleType,
    Zone,
)
from app.schemas.registry import (
    AssignDriverIn,
    DocumentIn,
    DocumentOut,
    DocumentPatch,
    Page,
    TransferIn,
    VehicleCreate,
    VehicleDetail,
    VehicleListItem,
    VehiclePatch,
    ZoneOut,
)
from app.services.compliance_rules import Overall
from app.services.fleet_cache import fleet_items
from app.services.registry import list_items, vehicle_detail

router = APIRouter(tags=["registre"])
admin_only = require_roles(RoleCode.admin)
admin_or_agent = require_roles(RoleCode.admin, RoleCode.agent)


def _vehicle(db: Session, vehicle_id: uuid.UUID) -> Vehicle:
    v = db.get(Vehicle, vehicle_id)
    if v is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Véhicule introuvable")
    return v


def _now() -> datetime:
    return datetime.now(UTC)


@router.get("/zones", response_model=list[ZoneOut])
def list_zones(db: Session = Depends(get_db), _: User = Depends(admin_or_agent)):
    return list(db.scalars(select(Zone).order_by(Zone.name)))


@router.get("/vehicles", response_model=Page[VehicleListItem])
def list_vehicles(
    q: str | None = Query(None, description="Immatriculation, nom du propriétaire ou du conducteur"),
    vehicle_type: VehicleType | None = None,
    status_filter: VehicleStatus | None = Query(None, alias="status"),
    zone_id: uuid.UUID | None = None,
    compliance: Overall | None = None,
    page: int = Query(1, ge=1),
    page_size: int = Query(25, ge=1, le=200),
    db: Session = Depends(get_db),
    _: User = Depends(admin_or_agent),
):
    query = select(Vehicle)
    if q:
        like = f"%{q.strip()}%"
        owner_match = select(VehicleOwnership.vehicle_id).join(Owner, Owner.id == VehicleOwnership.owner_id).where(
            VehicleOwnership.ended_at.is_(None), Owner.full_name.ilike(like))
        driver_match = select(DriverAssignment.vehicle_id).join(Driver, Driver.id == DriverAssignment.driver_id).where(
            DriverAssignment.ended_at.is_(None), Driver.full_name.ilike(like))
        query = query.where(or_(Vehicle.plate.ilike(like), Vehicle.id.in_(owner_match), Vehicle.id.in_(driver_match)))
    if vehicle_type:
        query = query.where(Vehicle.vehicle_type == vehicle_type)
    if status_filter:
        query = query.where(Vehicle.status == status_filter)
    if zone_id:
        query = query.where(Vehicle.zone_id == zone_id)
    ids = list(db.scalars(query.with_only_columns(Vehicle.id).order_by(Vehicle.plate)))

    # La conformité est calculée (pas stockée) : on reprend la vue d'ensemble du parc mise en cache,
    # puis filtre et pagination en mémoire (rapide même pour ~14 000 véhicules).
    cache = fleet_items(db)
    missing = [i for i in ids if i not in cache]
    extra = {it.id: it for it in list_items(db, list(db.scalars(select(Vehicle).where(Vehicle.id.in_(missing)))))} if missing else {}
    items = [cache.get(i) or extra[i] for i in ids if i in cache or i in extra]
    if compliance:
        items = [i for i in items if i.compliance == compliance]
    start = (page - 1) * page_size
    return Page(items=items[start:start + page_size], total=len(items), page=page, page_size=page_size)


@router.post("/vehicles", response_model=VehicleDetail, status_code=status.HTTP_201_CREATED)
def create_vehicle(body: VehicleCreate, request: Request, db: Session = Depends(get_db),
                   admin: User = Depends(admin_only)):
    if db.get(Owner, body.owner_id) is None:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "Propriétaire introuvable")
    if body.driver_id and db.get(Driver, body.driver_id) is None:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "Conducteur introuvable")
    if db.scalar(select(Vehicle.id).where(Vehicle.plate == body.plate)):
        raise HTTPException(status.HTTP_409_CONFLICT, f"L'immatriculation {body.plate} est déjà enregistrée")

    v = Vehicle(plate=body.plate, vehicle_type=body.vehicle_type, brand=body.brand, model=body.model,
                color=body.color, zone_id=body.zone_id, registered_at=body.registered_at or _now().date())
    db.add(v)
    db.flush()
    db.add(VehicleOwnership(vehicle_id=v.id, owner_id=body.owner_id))
    if body.driver_id:
        if db.scalar(select(DriverAssignment.id).where(DriverAssignment.driver_id == body.driver_id,
                                                       DriverAssignment.ended_at.is_(None))):
            raise HTTPException(status.HTTP_409_CONFLICT, "Ce conducteur conduit déjà un autre véhicule")
        db.add(DriverAssignment(vehicle_id=v.id, driver_id=body.driver_id))
    audit(db, action="vehicle.create", user_id=admin.id, entity="vehicle", entity_id=v.id,
          after=body.model_dump(mode="json"), request=request)
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(status.HTTP_409_CONFLICT, "Enregistrement impossible : donnée en double") from None
    db.refresh(v)
    return vehicle_detail(db, v)


@router.get("/vehicles/{vehicle_id}", response_model=VehicleDetail)
def get_vehicle(vehicle_id: uuid.UUID, db: Session = Depends(get_db), _: User = Depends(admin_or_agent)):
    return vehicle_detail(db, _vehicle(db, vehicle_id))


@router.patch("/vehicles/{vehicle_id}", response_model=VehicleDetail)
def update_vehicle(vehicle_id: uuid.UUID, body: VehiclePatch, request: Request, db: Session = Depends(get_db),
                   admin: User = Depends(admin_only)):
    v = _vehicle(db, vehicle_id)
    changes = body.model_dump(exclude_unset=True)
    before = {k: (str(getattr(v, k)) if getattr(v, k) is not None else None) for k in changes}
    for k, val in changes.items():
        setattr(v, k, val)
    if changes.get("status") == VehicleStatus.retired:
        v.retired_at = _now().date()
    audit(db, action="vehicle.update", user_id=admin.id, entity="vehicle", entity_id=v.id,
          before=before, after=body.model_dump(mode="json", exclude_unset=True), request=request)
    db.commit()
    db.refresh(v)
    return vehicle_detail(db, v)


@router.post("/vehicles/{vehicle_id}/transfer", response_model=VehicleDetail)
def transfer(vehicle_id: uuid.UUID, body: TransferIn, request: Request, db: Session = Depends(get_db),
             admin: User = Depends(admin_only)):
    """Changement de propriétaire : l'ancienne ligne est fermée, jamais effacée."""
    v = _vehicle(db, vehicle_id)
    if db.get(Owner, body.owner_id) is None:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "Propriétaire introuvable")
    current = db.scalar(select(VehicleOwnership).where(VehicleOwnership.vehicle_id == v.id,
                                                       VehicleOwnership.ended_at.is_(None)))
    if current and current.owner_id == body.owner_id:
        raise HTTPException(status.HTTP_409_CONFLICT, "Ce propriétaire possède déjà le véhicule")
    if current:
        current.ended_at = _now()
        db.flush()
    db.add(VehicleOwnership(vehicle_id=v.id, owner_id=body.owner_id))
    audit(db, action="vehicle.transfer", user_id=admin.id, entity="vehicle", entity_id=v.id,
          before={"owner_id": str(current.owner_id) if current else None},
          after={"owner_id": str(body.owner_id)}, request=request)
    db.commit()
    return vehicle_detail(db, v)


@router.post("/vehicles/{vehicle_id}/assign-driver", response_model=VehicleDetail)
def assign_driver(vehicle_id: uuid.UUID, body: AssignDriverIn, request: Request, db: Session = Depends(get_db),
                  admin: User = Depends(admin_only)):
    v = _vehicle(db, vehicle_id)
    if body.driver_id and db.get(Driver, body.driver_id) is None:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "Conducteur introuvable")
    current = db.scalar(select(DriverAssignment).where(DriverAssignment.vehicle_id == v.id,
                                                       DriverAssignment.ended_at.is_(None)))
    if current and current.driver_id == body.driver_id:
        raise HTTPException(status.HTTP_409_CONFLICT, "Ce conducteur conduit déjà ce véhicule")
    if body.driver_id and db.scalar(select(DriverAssignment.id).where(DriverAssignment.driver_id == body.driver_id,
                                                                      DriverAssignment.ended_at.is_(None))):
        raise HTTPException(status.HTTP_409_CONFLICT, "Ce conducteur conduit déjà un autre véhicule")
    if current:
        current.ended_at = _now()
        db.flush()
    if body.driver_id:
        db.add(DriverAssignment(vehicle_id=v.id, driver_id=body.driver_id))
    audit(db, action="vehicle.assign_driver", user_id=admin.id, entity="vehicle", entity_id=v.id,
          before={"driver_id": str(current.driver_id) if current else None},
          after={"driver_id": str(body.driver_id) if body.driver_id else None}, request=request)
    db.commit()
    return vehicle_detail(db, v)


# --- Documents ---

@router.post("/documents", response_model=DocumentOut, status_code=status.HTTP_201_CREATED)
def create_document(body: DocumentIn, request: Request, db: Session = Depends(get_db),
                    admin: User = Depends(admin_only)):
    if body.doc_type == DocumentType.capacity_certificate:
        if body.driver_id is None or body.vehicle_id is not None:
            raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "Le certificat de capacité se rattache à un conducteur")
        if db.get(Driver, body.driver_id) is None:
            raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "Conducteur introuvable")
    else:
        if body.vehicle_id is None or body.driver_id is not None:
            raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "Autorisation et patente se rattachent à un véhicule")
        _vehicle(db, body.vehicle_id)
    if body.issued_at and body.expires_at and body.expires_at < body.issued_at:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "La date d'expiration précède la date de délivrance")

    doc = Document(**body.model_dump())
    db.add(doc)
    db.flush()
    audit(db, action="document.create", user_id=admin.id, entity="document", entity_id=doc.id,
          after=body.model_dump(mode="json"), request=request)
    db.commit()
    db.refresh(doc)
    return doc


@router.patch("/documents/{document_id}", response_model=DocumentOut)
def update_document(document_id: uuid.UUID, body: DocumentPatch, request: Request, db: Session = Depends(get_db),
                    admin: User = Depends(admin_only)):
    doc = db.get(Document, document_id)
    if doc is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Document introuvable")
    changes = body.model_dump(exclude_unset=True)
    before = {k: (str(getattr(doc, k)) if getattr(doc, k) is not None else None) for k in changes}
    for k, val in changes.items():
        setattr(doc, k, val)
    if doc.issued_at and doc.expires_at and doc.expires_at < doc.issued_at:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "La date d'expiration précède la date de délivrance")
    audit(db, action="document.update", user_id=admin.id, entity="document", entity_id=doc.id,
          before=before, after=body.model_dump(mode="json", exclude_unset=True), request=request)
    db.commit()
    db.refresh(doc)
    return doc
