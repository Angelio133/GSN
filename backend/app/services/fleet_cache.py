"""Vue d'ensemble du parc (conformité de chaque véhicule), calculée une fois puis partagée.

Avec ~14 000 véhicules et une base distante (Supabase), recalculer la conformité de tout le parc
à chaque requête (carte toutes les 10 s, statistiques, registre) serait trop lent.
On garde donc le résultat en mémoire :
  - il est invalidé automatiquement dès qu'une transaction modifie un véhicule, un document,
    un propriétaire, un conducteur ou leurs historiques ;
  - il expire de toute façon après TTL secondes (les dates d'expiration avancent avec le temps).
"""
import threading
import time
import uuid

from sqlalchemy import event, select
from sqlalchemy.orm import Session, selectinload

from app.models import Document, Driver, DriverAssignment, Owner, Vehicle, VehicleOwnership
from app.schemas.registry import VehicleListItem
from app.services.registry import list_items

TTL = 300  # secondes
CHUNK = 4000  # taille des listes IN (...) envoyées à la base

_lock = threading.Lock()
_state: dict = {"at": 0.0, "items": None, "version": 0}
_WATCHED = (Vehicle, Document, Owner, Driver, VehicleOwnership, DriverAssignment)


def invalidate() -> None:
    _state["version"] += 1


@event.listens_for(Session, "before_flush")
def _mark_changes(session, flush_context, instances) -> None:  # noqa: ARG001
    for obj in (*session.new, *session.dirty, *session.deleted):
        if isinstance(obj, _WATCHED):
            session.info["fleet_changed"] = True
            return


@event.listens_for(Session, "after_commit")
def _after_commit(session) -> None:
    if session.info.pop("fleet_changed", False):
        invalidate()


def fleet_items(db: Session) -> dict[uuid.UUID, VehicleListItem]:
    """Tous les véhicules (retirés compris) avec leur conformité, indexés par identifiant."""
    now = time.time()
    if _state["items"] is not None and now - _state["at"] < TTL and _state.get("built_version") == _state["version"]:
        return _state["items"]
    with _lock:
        if _state["items"] is not None and now - _state["at"] < TTL and _state.get("built_version") == _state["version"]:
            return _state["items"]
        version = _state["version"]
        vehicles = list(db.scalars(select(Vehicle).options(selectinload(Vehicle.zone))))
        items: dict[uuid.UUID, VehicleListItem] = {}
        for i in range(0, len(vehicles), CHUNK):
            for it in list_items(db, vehicles[i:i + CHUNK]):
                items[it.id] = it
        _state.update(items=items, at=time.time(), built_version=version)
        return items


def active_items(db: Session) -> list[VehicleListItem]:
    """Véhicules en service (non retirés)."""
    return [i for i in fleet_items(db).values() if i.status.value != "retired"]
