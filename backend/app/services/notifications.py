"""Notifications des propriétaires (en malagasy) : impayés, documents expirés ou bientôt expirés, contrôles.

Génération idempotente : une notification par (type, document, échéance), jamais en double.
"""
import uuid
from datetime import date

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import Notification, User, UserStatus, Vehicle, VehicleOwnership
from app.services import messages_mg
from app.services.compliance_rules import DocStatus
from app.services.registry import compliance_for, current_drivers


def owner_users(db: Session, owner_id: uuid.UUID) -> list[User]:
    return list(db.scalars(select(User).where(User.owner_id == owner_id, User.status == UserStatus.active)))


def current_owner_id(db: Session, vehicle_id: uuid.UUID) -> uuid.UUID | None:
    return db.scalar(select(VehicleOwnership.owner_id).where(VehicleOwnership.vehicle_id == vehicle_id,
                                                             VehicleOwnership.ended_at.is_(None)))


def notify_vehicle_owner(db: Session, vehicle_id: uuid.UUID, kind: str, title: str, body: str, data: dict) -> None:
    owner_id = current_owner_id(db, vehicle_id)
    if owner_id is None:
        return
    for u in owner_users(db, owner_id):
        db.add(Notification(user_id=u.id, kind=kind, title=title, body=body, data=data))


def refresh_owner_notifications(db: Session, user: User) -> None:
    """Crée les alertes manquantes sur les documents des véhicules du propriétaire."""
    if user.owner_id is None:
        return
    vehicles = list(db.scalars(
        select(Vehicle).join(VehicleOwnership, VehicleOwnership.vehicle_id == Vehicle.id)
        .where(VehicleOwnership.owner_id == user.owner_id, VehicleOwnership.ended_at.is_(None))))
    if not vehicles:
        return
    ids = [v.id for v in vehicles]
    comp = compliance_for(db, ids, current_drivers(db, ids))
    existing = {n.data.get("key") for n in db.scalars(select(Notification).where(Notification.user_id == user.id))}

    for v in vehicles:
        for item in comp[v.id].items:
            when = item.expires_at.strftime("%d/%m/%Y") if item.expires_at else None
            kind = {DocStatus.unpaid: "unpaid", DocStatus.expired: "expired", DocStatus.expiring: "expiring",
                    DocStatus.missing: "missing", DocStatus.no_driver: "no_driver"}.get(item.status)
            msg = messages_mg.document(kind, item.doc_type.value, v.plate, when) if kind else None
            if msg is None:
                continue
            title, body = msg
            key = f"{kind}:{v.id}:{item.doc_type.value}:{item.expires_at or date.min}"
            if key in existing:
                continue
            db.add(Notification(user_id=user.id, kind=kind, title=title, body=body,
                                data={"key": key, "vehicle_id": str(v.id), "doc_type": item.doc_type.value}))
            existing.add(key)
    db.commit()
