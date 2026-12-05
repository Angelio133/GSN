"""Propriétaires et conducteurs (administrateurs)."""
import uuid

from fastapi import APIRouter, Depends, HTTPException, Query, Request, status
from sqlalchemy import func, or_, select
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
)
from app.schemas.registry import (
    DriverIn,
    DriverOut,
    OwnerIn,
    OwnerOut,
    OwnerPatch,
    Page,
    PersonPatch,
    VehicleListItem,
)
from app.core.config import get_settings
from app.services.compliance_rules import DocFacts, document_status, pick_latest
from app.services.registry import list_items

router = APIRouter(tags=["registre"])
admin_only = require_roles(RoleCode.admin)


def _search(model, q: str | None):
    if not q:
        return None
    like = f"%{q.strip()}%"
    return or_(model.full_name.ilike(like), model.cin.ilike(like), model.phone.ilike(like))


def _commit_or_conflict(db: Session, message: str) -> None:
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(status.HTTP_409_CONFLICT, message) from None


# --- Propriétaires ---

@router.get("/owners", response_model=Page[OwnerOut])
def list_owners(q: str | None = None, page: int = Query(1, ge=1), page_size: int = Query(25, ge=1, le=200),
                db: Session = Depends(get_db), _: User = Depends(admin_only)):
    count_vehicles = (select(func.count()).select_from(VehicleOwnership)
                      .where(VehicleOwnership.owner_id == Owner.id, VehicleOwnership.ended_at.is_(None))
                      .scalar_subquery())
    base = select(Owner, count_vehicles.label("n"))
    if (cond := _search(Owner, q)) is not None:
        base = base.where(cond)
    total = db.scalar(select(func.count()).select_from(base.subquery()))
    rows = db.execute(base.order_by(Owner.full_name).offset((page - 1) * page_size).limit(page_size)).all()
    items = [OwnerOut.model_validate(o).model_copy(update={"vehicle_count": n}) for o, n in rows]
    return Page(items=items, total=total or 0, page=page, page_size=page_size)


@router.post("/owners", response_model=OwnerOut, status_code=status.HTTP_201_CREATED)
def create_owner(body: OwnerIn, request: Request, db: Session = Depends(get_db), admin: User = Depends(admin_only)):
    owner = Owner(**body.model_dump())
    db.add(owner)
    db.flush()
    audit(db, action="owner.create", user_id=admin.id, entity="owner", entity_id=owner.id,
          after=body.model_dump(mode="json"), request=request)
    _commit_or_conflict(db, "Un propriétaire avec ce numéro de CIN existe déjà")
    return OwnerOut.model_validate(owner)


@router.get("/owners/{owner_id}", response_model=OwnerOut)
def get_owner(owner_id: uuid.UUID, db: Session = Depends(get_db), _: User = Depends(admin_only)):
    owner = db.get(Owner, owner_id)
    if owner is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Propriétaire introuvable")
    n = db.scalar(select(func.count()).select_from(VehicleOwnership)
                  .where(VehicleOwnership.owner_id == owner_id, VehicleOwnership.ended_at.is_(None)))
    return OwnerOut.model_validate(owner).model_copy(update={"vehicle_count": n or 0})


@router.patch("/owners/{owner_id}", response_model=OwnerOut)
def update_owner(owner_id: uuid.UUID, body: OwnerPatch, request: Request, db: Session = Depends(get_db),
                 admin: User = Depends(admin_only)):
    owner = db.get(Owner, owner_id)
    if owner is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Propriétaire introuvable")
    changes = body.model_dump(exclude_unset=True)
    before = {k: getattr(owner, k) for k in changes}
    for k, v in changes.items():
        setattr(owner, k, v)
    audit(db, action="owner.update", user_id=admin.id, entity="owner", entity_id=owner.id,
          before=before, after=changes, request=request)
    _commit_or_conflict(db, "Un propriétaire avec ce numéro de CIN existe déjà")
    return get_owner(owner_id, db, admin)


@router.get("/owners/{owner_id}/vehicles", response_model=list[VehicleListItem])
def owner_vehicles(owner_id: uuid.UUID, db: Session = Depends(get_db), _: User = Depends(admin_only)):
    vehicles = list(db.scalars(select(Vehicle).join(VehicleOwnership, VehicleOwnership.vehicle_id == Vehicle.id)
                               .where(VehicleOwnership.owner_id == owner_id, VehicleOwnership.ended_at.is_(None))
                               .order_by(Vehicle.plate)))
    return list_items(db, vehicles)


# --- Conducteurs ---

def _driver_out(db: Session, drivers: list[Driver]) -> list[DriverOut]:
    ids = [d.id for d in drivers]
    if not ids:
        return []
    plates = dict(db.execute(select(DriverAssignment.driver_id, Vehicle.plate)
                             .join(Vehicle, Vehicle.id == DriverAssignment.vehicle_id)
                             .where(DriverAssignment.driver_id.in_(ids), DriverAssignment.ended_at.is_(None))).all())
    certs: dict[uuid.UUID, list[DocFacts]] = {}
    for d in db.scalars(select(Document).where(Document.driver_id.in_(ids),
                                               Document.doc_type == DocumentType.capacity_certificate)):
        certs.setdefault(d.driver_id, []).append(DocFacts(d.expires_at, d.paid))
    from datetime import date
    today, soon = date.today(), get_settings().expiring_soon_days
    return [
        DriverOut.model_validate(d).model_copy(update={
            "current_vehicle": plates.get(d.id),
            "certificate_status": document_status(pick_latest(certs.get(d.id, [])), today, soon),
        })
        for d in drivers
    ]


@router.get("/drivers", response_model=Page[DriverOut])
def list_drivers(q: str | None = None, page: int = Query(1, ge=1), page_size: int = Query(25, ge=1, le=200),
                 db: Session = Depends(get_db), _: User = Depends(admin_only)):
    base = select(Driver)
    if (cond := _search(Driver, q)) is not None:
        base = base.where(cond)
    total = db.scalar(select(func.count()).select_from(base.subquery()))
    drivers = list(db.scalars(base.order_by(Driver.full_name).offset((page - 1) * page_size).limit(page_size)))
    return Page(items=_driver_out(db, drivers), total=total or 0, page=page, page_size=page_size)


@router.post("/drivers", response_model=DriverOut, status_code=status.HTTP_201_CREATED)
def create_driver(body: DriverIn, request: Request, db: Session = Depends(get_db), admin: User = Depends(admin_only)):
    driver = Driver(**body.model_dump())
    db.add(driver)
    db.flush()
    audit(db, action="driver.create", user_id=admin.id, entity="driver", entity_id=driver.id,
          after=body.model_dump(mode="json"), request=request)
    _commit_or_conflict(db, "Un conducteur avec ce numéro de CIN existe déjà")
    return _driver_out(db, [driver])[0]


@router.get("/drivers/{driver_id}", response_model=DriverOut)
def get_driver(driver_id: uuid.UUID, db: Session = Depends(get_db), _: User = Depends(admin_only)):
    driver = db.get(Driver, driver_id)
    if driver is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Conducteur introuvable")
    return _driver_out(db, [driver])[0]


@router.patch("/drivers/{driver_id}", response_model=DriverOut)
def update_driver(driver_id: uuid.UUID, body: PersonPatch, request: Request, db: Session = Depends(get_db),
                  admin: User = Depends(admin_only)):
    driver = db.get(Driver, driver_id)
    if driver is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Conducteur introuvable")
    changes = body.model_dump(exclude_unset=True)
    before = {k: getattr(driver, k) for k in changes}
    for k, v in changes.items():
        setattr(driver, k, v)
    audit(db, action="driver.update", user_id=admin.id, entity="driver", entity_id=driver.id,
          before=before, after=changes, request=request)
    _commit_or_conflict(db, "Un conducteur avec ce numéro de CIN existe déjà")
    return _driver_out(db, [driver])[0]
