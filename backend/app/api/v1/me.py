"""Espace propriétaire (/me) et notifications de chaque utilisateur.

Isolation : l'owner_id vient TOUJOURS du compte connecté (dépendance current_owner_id),
jamais d'un paramètre. Un véhicule qui n'appartient pas au propriétaire renvoie 404,
pour ne même pas révéler qu'il existe.
"""
import math
import random
import uuid
from datetime import UTC, date, datetime

from fastapi import APIRouter, Depends, HTTPException, Request, status
from pydantic import BaseModel, Field
from sqlalchemy import func, select, update
from sqlalchemy.orm import Session

from app.core.audit import audit
from app.core.deps import current_owner_id, get_current_user
from app.db.session import get_db
from app.db.base import DataOrigin
from app.models import (
    Document,
    DocumentType,
    Driver,
    DriverAssignment,
    GpsPosition,
    Inspection,
    Notification,
    RoleCode,
    User,
    Vehicle,
    VehicleOwnership,
    Zone,
)
from app.schemas.field import NotificationOut
from app.schemas.registry import PersonRef, VehicleDetail, VehicleListItem
from app.services import messages_mg, roads
from app.services.notifications import notify_vehicle_owner, refresh_owner_notifications
from app.services.registry import compliance_for, current_drivers, list_items, vehicle_detail

router = APIRouter(tags=["propriétaire"])


def _my_vehicle(db: Session, owner_id: uuid.UUID, vehicle_id: uuid.UUID) -> Vehicle:
    v = db.scalar(select(Vehicle).join(VehicleOwnership, VehicleOwnership.vehicle_id == Vehicle.id)
                  .where(Vehicle.id == vehicle_id, VehicleOwnership.owner_id == owner_id,
                         VehicleOwnership.ended_at.is_(None)))
    if v is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Véhicule introuvable")
    return v


@router.get("/me/vehicles", response_model=list[VehicleListItem])
def my_vehicles(owner_id: uuid.UUID = Depends(current_owner_id), db: Session = Depends(get_db)):
    vehicles = list(db.scalars(select(Vehicle).join(VehicleOwnership, VehicleOwnership.vehicle_id == Vehicle.id)
                               .where(VehicleOwnership.owner_id == owner_id, VehicleOwnership.ended_at.is_(None))
                               .order_by(Vehicle.plate)))
    return list_items(db, vehicles)


@router.get("/me/vehicles/{vehicle_id}", response_model=VehicleDetail)
def my_vehicle(vehicle_id: uuid.UUID, owner_id: uuid.UUID = Depends(current_owner_id), db: Session = Depends(get_db)):
    detail = vehicle_detail(db, _my_vehicle(db, owner_id, vehicle_id))
    # Le propriétaire voit l'historique de ses véhicules, mais pas les noms des propriétaires précédents
    detail.ownership_history = [h for h in detail.ownership_history if h.ended_at is None]
    return detail


@router.get("/me/vehicles/{vehicle_id}/inspections")
def my_vehicle_inspections(vehicle_id: uuid.UUID, owner_id: uuid.UUID = Depends(current_owner_id),
                           db: Session = Depends(get_db)) -> list[dict]:
    _my_vehicle(db, owner_id, vehicle_id)
    rows = db.scalars(select(Inspection).where(Inspection.vehicle_id == vehicle_id)
                      .order_by(Inspection.performed_at.desc()).limit(20))
    # Pas le nom de l'agent : seulement la date, le résultat et le motif
    return [{"id": str(r.id), "result": r.result.value, "notes": r.notes, "performed_at": r.performed_at.isoformat()}
            for r in rows]


# --- Suivi des véhicules ---

SPEED_KMH = {"bajaja": (20, 35), "cyclo_pousse": (8, 14)}  # mêmes vitesses que la simulation de la carte web


def _sim_route(seed: int, lon: float, lat: float) -> list[list[float]]:
    """Petit circuit simulé (8 tronçons de 90 à 140 m), toujours le même pour un véhicule donné."""
    rng = random.Random(seed)
    heading = rng.uniform(0, 2 * math.pi)
    pts = [[lat, lon]]
    for _ in range(8):
        heading += rng.uniform(-1.0, 1.0)
        d = rng.uniform(90, 140)
        lat += d * math.cos(heading) / 111_320
        lon += d * math.sin(heading) / (111_320 * math.cos(math.radians(lat)))
        pts.append([lat, lon])
    return pts


@router.get("/me/positions")
def my_positions(owner_id: uuid.UUID = Depends(current_owner_id), db: Session = Depends(get_db)) -> list[dict]:
    """Position de chaque véhicule du propriétaire.

    GPS réel (boîtier) : dernière position reçue.
    Démonstration (pas de boîtier) : un circuit simulé et une vitesse ; l'application fait rouler le véhicule
    dessus en continu, comme la simulation de la carte web.
    """
    vehicles = list(db.scalars(select(Vehicle).join(VehicleOwnership, VehicleOwnership.vehicle_id == Vehicle.id)
                               .where(VehicleOwnership.owner_id == owner_id, VehicleOwnership.ended_at.is_(None))
                               .order_by(Vehicle.plate)))
    if not vehicles:
        return []
    ids = [v.id for v in vehicles]
    ranked = (select(GpsPosition.vehicle_id, func.ST_X(GpsPosition.geom).label("lon"), func.ST_Y(GpsPosition.geom).label("lat"),
                     GpsPosition.speed_kmh, GpsPosition.recorded_at, GpsPosition.origin,
                     func.row_number().over(partition_by=GpsPosition.vehicle_id,
                                            order_by=GpsPosition.recorded_at.desc()).label("rn"))
              .where(GpsPosition.vehicle_id.in_(ids)).subquery())
    last = {r.vehicle_id: r for r in db.execute(select(ranked).where(ranked.c.rn == 1)).all()}
    zone_ids = {v.zone_id for v in vehicles if v.zone_id}
    centers = {z: (x, y) for z, x, y in db.execute(
        select(Zone.id, func.ST_X(Zone.center), func.ST_Y(Zone.center)).where(Zone.id.in_(zone_ids))).all()} if zone_ids else {}
    drivers = current_drivers(db, ids)
    comp = compliance_for(db, ids, drivers)
    zone_names = dict(db.execute(select(Zone.id, Zone.name).where(Zone.id.in_(zone_ids))).all()) if zone_ids else {}
    out = []
    for v in vehicles:
        item = {"vehicle_id": str(v.id), "plate": v.plate, "vehicle_type": v.vehicle_type.value,
                "driver": drivers[v.id].full_name if v.id in drivers else None,
                "zone": zone_names.get(v.zone_id), "compliance": comp[v.id].overall.value, "position": None}
        r = last.get(v.id)
        if r is not None and r.origin != DataOrigin.gps_simulated:
            speed = r.speed_kmh or 0.0
            item["position"] = {"lat": r.lat, "lon": r.lon, "speed_kmh": round(speed, 1), "moving": speed > 1,
                                "recorded_at": r.recorded_at.isoformat(), "simulated": False, "route": None}
        else:
            start = (r.lon, r.lat) if r is not None else centers.get(v.zone_id) if v.zone_id else None
            if start and start[0] is not None:
                rng = random.Random(v.id.int)
                lo, hi = SPEED_KMH.get(v.vehicle_type.value, (10, 20))
                on_roads = roads.route(v.id.int % (2**63), round(start[0], 5), round(start[1], 5))
                route = [list(p) for p in on_roads] if on_roads else _sim_route(v.id.int, start[0], start[1])
                item["position"] = {"lat": route[0][0], "lon": route[0][1], "speed_kmh": round(rng.uniform(lo, hi), 1),
                                    "moving": True, "recorded_at": datetime.now(UTC).isoformat(), "simulated": True,
                                    "route": route}
        out.append(item)
    return out


# --- Conducteurs : le propriétaire choisit parmi les conducteurs certifiés par la Commune ---

class AssignDriverIn(BaseModel):
    cin: str = Field(min_length=6, max_length=32)
    certificate_number: str | None = Field(default=None, max_length=60)


class DriverPatch(BaseModel):
    phone: str = Field(min_length=6, max_length=32, pattern=r"^[0-9 +]+$")


def _certificate(db: Session, driver_id: uuid.UUID) -> Document | None:
    return db.scalar(select(Document).where(Document.driver_id == driver_id,
                                            Document.doc_type == DocumentType.capacity_certificate)
                     .order_by(Document.expires_at.desc().nulls_last()).limit(1))


def _cert_out(doc: Document | None) -> dict:
    if doc is None:
        return {"status": "missing", "number": None, "expires_at": None}
    today = date.today()
    st = ("unpaid" if not doc.paid else "expired" if doc.expires_at and doc.expires_at < today
          else "expiring" if doc.expires_at and (doc.expires_at - today).days <= 30 else "valid")
    return {"status": st, "number": doc.number, "expires_at": doc.expires_at.isoformat() if doc.expires_at else None}


@router.get("/me/drivers")
def my_drivers(owner_id: uuid.UUID = Depends(current_owner_id), db: Session = Depends(get_db)) -> list[dict]:
    """Un élément par véhicule : son conducteur actuel (ou aucun) et l'état de son certificat de capacité."""
    vehicles = list(db.scalars(select(Vehicle).join(VehicleOwnership, VehicleOwnership.vehicle_id == Vehicle.id)
                               .where(VehicleOwnership.owner_id == owner_id, VehicleOwnership.ended_at.is_(None))
                               .order_by(Vehicle.plate)))
    drivers = current_drivers(db, [v.id for v in vehicles])
    out = []
    for v in vehicles:
        d = drivers.get(v.id)
        since = db.scalar(select(DriverAssignment.started_at).where(DriverAssignment.vehicle_id == v.id,
                                                                    DriverAssignment.ended_at.is_(None))) if d else None
        out.append({
            "vehicle_id": str(v.id), "plate": v.plate, "vehicle_type": v.vehicle_type.value,
            "driver": None if d is None else {
                "id": str(d.id), "full_name": d.full_name, "phone": d.phone, "cin": d.cin,
                "since": since.isoformat() if since else None, "certificate": _cert_out(_certificate(db, d.id)),
            },
        })
    return out


@router.post("/me/vehicles/{vehicle_id}/driver")
def assign_driver(vehicle_id: uuid.UUID, body: AssignDriverIn, request: Request,
                  owner_id: uuid.UUID = Depends(current_owner_id), user: User = Depends(get_current_user),
                  db: Session = Depends(get_db)) -> dict:
    """Confier le véhicule à un conducteur déjà enregistré ET certifié par la Commune (CIN + certificat valide)."""
    v = _my_vehicle(db, owner_id, vehicle_id)
    cin = "".join(body.cin.split())
    d = db.scalar(select(Driver).where(func.replace(Driver.cin, " ", "") == cin))
    if d is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND,
                            "Aucun conducteur avec ce numéro de CIN. Il doit d'abord être enregistré et certifié à la Commune.")
    cert = _certificate(db, d.id)
    info = _cert_out(cert)
    if body.certificate_number and (cert is None or (cert.number or "").replace(" ", "").upper()
                                    != body.certificate_number.replace(" ", "").upper()):
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "Le numéro de certificat ne correspond pas à ce conducteur.")
    if info["status"] in ("missing", "expired", "unpaid"):
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY,
                            "Ce conducteur n'a pas de certificat de capacité valide. Il doit le renouveler à la Commune.")
    other = db.scalar(select(Vehicle.plate).join(DriverAssignment, DriverAssignment.vehicle_id == Vehicle.id)
                      .where(DriverAssignment.driver_id == d.id, DriverAssignment.ended_at.is_(None),
                             DriverAssignment.vehicle_id != v.id))
    if other:
        raise HTTPException(status.HTTP_409_CONFLICT, f"Ce conducteur conduit déjà le véhicule {other}.")

    now = datetime.now(UTC)
    before = db.scalar(select(DriverAssignment).where(DriverAssignment.vehicle_id == v.id, DriverAssignment.ended_at.is_(None)))
    if before and before.driver_id == d.id:
        return {"status": "unchanged"}
    if before:
        before.ended_at = now
        db.flush()  # libère l'index unique « une affectation ouverte par véhicule »
    db.add(DriverAssignment(vehicle_id=v.id, driver_id=d.id, started_at=now))
    t, b = messages_mg.driver_changed(v.plate, d.full_name)
    notify_vehicle_owner(db, v.id, kind="driver", title=t, body=b, data={"vehicle_id": str(v.id)})
    audit(db, action="owner.driver.assign", user_id=user.id, entity="vehicle", entity_id=v.id,
          before={"driver_id": str(before.driver_id) if before else None}, after={"driver_id": str(d.id)}, request=request)
    db.commit()
    return {"status": "assigned", "driver": {"id": str(d.id), "full_name": d.full_name}, "certificate": info}


@router.delete("/me/vehicles/{vehicle_id}/driver", status_code=status.HTTP_204_NO_CONTENT)
def remove_driver(vehicle_id: uuid.UUID, request: Request, owner_id: uuid.UUID = Depends(current_owner_id),
                  user: User = Depends(get_current_user), db: Session = Depends(get_db)) -> None:
    v = _my_vehicle(db, owner_id, vehicle_id)
    a = db.scalar(select(DriverAssignment).where(DriverAssignment.vehicle_id == v.id, DriverAssignment.ended_at.is_(None)))
    if a is None:
        return
    a.ended_at = datetime.now(UTC)
    t, b = messages_mg.driver_changed(v.plate, None)
    notify_vehicle_owner(db, v.id, kind="driver", title=t, body=b, data={"vehicle_id": str(v.id)})
    audit(db, action="owner.driver.remove", user_id=user.id, entity="vehicle", entity_id=v.id,
          before={"driver_id": str(a.driver_id)}, request=request)
    db.commit()


@router.patch("/me/drivers/{driver_id}")
def update_driver(driver_id: uuid.UUID, body: DriverPatch, request: Request,
                  owner_id: uuid.UUID = Depends(current_owner_id), user: User = Depends(get_current_user),
                  db: Session = Depends(get_db)) -> dict:
    """Le propriétaire peut corriger le téléphone d'un conducteur qui conduit actuellement l'un de ses véhicules."""
    mine = db.scalar(select(DriverAssignment.id).join(VehicleOwnership, VehicleOwnership.vehicle_id == DriverAssignment.vehicle_id)
                     .where(DriverAssignment.driver_id == driver_id, DriverAssignment.ended_at.is_(None),
                            VehicleOwnership.owner_id == owner_id, VehicleOwnership.ended_at.is_(None)))
    d = db.get(Driver, driver_id) if mine else None
    if d is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Conducteur introuvable")
    before = d.phone
    d.phone = " ".join(body.phone.split())
    audit(db, action="owner.driver.update", user_id=user.id, entity="driver", entity_id=d.id,
          before={"phone": before}, after={"phone": d.phone}, request=request)
    db.commit()
    return {"id": str(d.id), "phone": d.phone}


# --- Notifications (tout utilisateur connecté, uniquement les siennes) ---

@router.get("/notifications", response_model=list[NotificationOut])
def my_notifications(unread_only: bool = False, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    if user.role_code == RoleCode.owner:
        refresh_owner_notifications(db, user)
    q = select(Notification).where(Notification.user_id == user.id)
    if unread_only:
        q = q.where(Notification.read_at.is_(None))
    return list(db.scalars(q.order_by(Notification.created_at.desc()).limit(100)))


@router.post("/notifications/{notification_id}/read", status_code=status.HTTP_204_NO_CONTENT)
def mark_read(notification_id: uuid.UUID, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    db.execute(update(Notification).where(Notification.id == notification_id, Notification.user_id == user.id,
                                          Notification.read_at.is_(None)).values(read_at=datetime.now(UTC)))
    db.commit()


@router.post("/notifications/read-all", status_code=status.HTTP_204_NO_CONTENT)
def mark_all_read(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    db.execute(update(Notification).where(Notification.user_id == user.id, Notification.read_at.is_(None))
               .values(read_at=datetime.now(UTC)))
    db.commit()
