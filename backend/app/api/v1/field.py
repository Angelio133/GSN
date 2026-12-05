"""Terrain : contrôles des agents (avec synchronisation hors ligne), signalements, cache hors ligne."""
import uuid
from datetime import UTC, datetime, timedelta, timezone

from fastapi import APIRouter, Depends, HTTPException, Query, Request, status
from geoalchemy2.shape import from_shape
from shapely.geometry import Point
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.audit import audit
from app.core.deps import require_roles
from app.core.qr_signing import public_key_pem
from app.db.session import get_db
from app.models import (
    Incident,
    IncidentStatus,
    Inspection,
    InspectionResult,
    RoleCode,
    User,
    Vehicle,
    VehicleStatus,
)
from app.schemas.field import (
    IncidentIn,
    IncidentOut,
    IncidentPatch,
    InspectionIn,
    InspectionOut,
    MonthSummary,
    OfflineSnapshot,
    OfflineVehicle,
    SyncIn,
    SyncOut,
    SyncRejected,
)
from app.schemas.registry import Page, PersonRef
from app.services import messages_mg
from app.services.notifications import notify_vehicle_owner
from app.services.registry import compliance_for, current_drivers, current_owners

router = APIRouter(tags=["terrain"])
agent_only = require_roles(RoleCode.agent)
admin_only = require_roles(RoleCode.admin)
admin_or_agent = require_roles(RoleCode.admin, RoleCode.agent)

RESULT_FR = {InspectionResult.ok: "en règle", InspectionResult.warning: "avertissement",
             InspectionResult.offense: "infraction"}


MADAGASCAR = timezone(timedelta(hours=3))  # UTC+3, sans heure d'été
MONTH = r"^\d{4}-(0[1-9]|1[0-2])$"


def _month_range(month: str) -> tuple[datetime, datetime]:
    """« 2026-12 » -> début et fin du mois à l'heure de Toamasina."""
    y, m = map(int, month.split("-"))
    start = datetime(y, m, 1, tzinfo=MADAGASCAR)
    end = datetime(y + (m == 12), m % 12 + 1, 1, tzinfo=MADAGASCAR)
    return start, end


def _point(lat: float | None, lon: float | None):
    return from_shape(Point(lon, lat), srid=4326) if lat is not None and lon is not None else None


def _record(db: Session, agent: User, item: InspectionIn) -> tuple[str, str | None]:
    """Enregistre un contrôle. Renvoie ("accepted" | "duplicate" | "rejected", raison)."""
    if db.scalar(select(Inspection.id).where(Inspection.client_uuid == item.client_uuid)):
        return "duplicate", None
    v = db.get(Vehicle, item.vehicle_id)
    if v is None:
        return "rejected", "Véhicule inconnu"
    now = datetime.now(UTC)
    if item.performed_at > now + timedelta(minutes=5):
        return "rejected", "Date du contrôle dans le futur"
    if item.performed_at < now - timedelta(days=30):
        return "rejected", "Contrôle de plus de 30 jours"

    drivers = current_drivers(db, [v.id])
    comp = compliance_for(db, [v.id], drivers)[v.id]
    driver = drivers.get(v.id)
    insp = Inspection(
        vehicle_id=v.id, agent_id=agent.id, driver_id=driver.id if driver else None, result=item.result,
        compliance_snapshot=comp.model_dump(mode="json"), notes=item.notes, geom=_point(item.lat, item.lon),
        client_uuid=item.client_uuid, performed_at=item.performed_at,
    )
    db.add(insp)
    db.flush()
    # Le propriétaire est prévenu de chaque contrôle, en malagasy
    title, body = messages_mg.inspection(v.plate, item.result.value, item.notes, item.performed_at)
    notify_vehicle_owner(db, v.id, kind="inspection" if item.result == InspectionResult.ok else item.result.value,
                         title=title, body=body,
                         data={"vehicle_id": str(v.id), "inspection_id": str(insp.id), "result": item.result.value})
    audit(db, action="inspection.create", user_id=agent.id, entity="inspection", entity_id=insp.id,
          after={"vehicle": v.plate, "result": item.result.value, "offline_uuid": str(item.client_uuid)})
    return "accepted", None


@router.post("/inspections", response_model=SyncOut, status_code=status.HTTP_201_CREATED)
def create_inspection(item: InspectionIn, db: Session = Depends(get_db), agent: User = Depends(agent_only)):
    state, reason = _record(db, agent, item)
    if state == "rejected":
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, reason)
    db.commit()
    return SyncOut(accepted=int(state == "accepted"), duplicates=int(state == "duplicate"), rejected=[])


@router.post("/inspections/sync", response_model=SyncOut)
def sync_inspections(body: SyncIn, db: Session = Depends(get_db), agent: User = Depends(agent_only)):
    """Envoi groupé des contrôles faits hors ligne. Rejouer le même lot ne crée aucun doublon."""
    accepted = duplicates = 0
    rejected: list[SyncRejected] = []
    for item in body.items:
        state, reason = _record(db, agent, item)
        if state == "accepted":
            accepted += 1
        elif state == "duplicate":
            duplicates += 1
        else:
            rejected.append(SyncRejected(client_uuid=item.client_uuid, reason=reason or "Refusé"))
    db.commit()
    return SyncOut(accepted=accepted, duplicates=duplicates, rejected=rejected)


def _inspections_out(db: Session, rows: list[Inspection]) -> list[InspectionOut]:
    plates = dict(db.execute(select(Vehicle.id, Vehicle.plate).where(Vehicle.id.in_({r.vehicle_id for r in rows}))).all()) if rows else {}
    agents = {u.id: u for u in db.scalars(select(User).where(User.id.in_({r.agent_id for r in rows})))} if rows else {}
    return [
        InspectionOut(
            id=r.id, client_uuid=r.client_uuid, vehicle_id=r.vehicle_id, plate=plates.get(r.vehicle_id, "?"),
            agent=PersonRef(id=r.agent_id, full_name=agents[r.agent_id].full_name if r.agent_id in agents else "?"),
            result=r.result, notes=r.notes, compliance_snapshot=r.compliance_snapshot,
            performed_at=r.performed_at, synced_at=r.synced_at,
        )
        for r in rows
    ]


@router.get("/inspections", response_model=Page[InspectionOut])
def list_inspections(result: InspectionResult | None = None, vehicle_id: uuid.UUID | None = None,
                     month: str | None = Query(None, pattern=MONTH, description="AAAA-MM, heure de Toamasina"),
                     page: int = Query(1, ge=1), page_size: int = Query(25, ge=1, le=200),
                     db: Session = Depends(get_db), user: User = Depends(admin_or_agent)):
    q = select(Inspection)
    if month:
        start, end = _month_range(month)
        q = q.where(Inspection.performed_at >= start, Inspection.performed_at < end)
    if user.role_code == RoleCode.agent:
        q = q.where(Inspection.agent_id == user.id)  # un agent ne voit que ses propres contrôles
    if result:
        q = q.where(Inspection.result == result)
    if vehicle_id:
        q = q.where(Inspection.vehicle_id == vehicle_id)
    total = db.scalar(select(func.count()).select_from(q.subquery())) or 0
    rows = list(db.scalars(q.order_by(Inspection.performed_at.desc()).offset((page - 1) * page_size).limit(page_size)))
    return Page(items=_inspections_out(db, rows), total=total, page=page, page_size=page_size)


@router.get("/vehicles/{vehicle_id}/inspections", response_model=list[InspectionOut])
def vehicle_inspections(vehicle_id: uuid.UUID, db: Session = Depends(get_db), _: User = Depends(admin_or_agent)):
    """Historique des contrôles d'un véhicule (visible par tous les agents : utile au contrôle)."""
    rows = list(db.scalars(select(Inspection).where(Inspection.vehicle_id == vehicle_id)
                           .order_by(Inspection.performed_at.desc()).limit(50)))
    return _inspections_out(db, rows)


# --- Signalements ---

def _incidents_out(db: Session, rows: list[Incident]) -> list[IncidentOut]:
    plates = dict(db.execute(select(Vehicle.id, Vehicle.plate).where(
        Vehicle.id.in_({r.vehicle_id for r in rows if r.vehicle_id}))).all()) if rows else {}
    users = {u.id: u for u in db.scalars(select(User).where(User.id.in_({r.reporter_id for r in rows})))} if rows else {}
    return [
        IncidentOut(id=r.id, vehicle_id=r.vehicle_id, plate=plates.get(r.vehicle_id), kind=r.kind,
                    reporter=PersonRef(id=r.reporter_id, full_name=users[r.reporter_id].full_name if r.reporter_id in users else "?"),
                    description=r.description, status=r.status, created_at=r.created_at, details=r.details)
        for r in rows
    ]


@router.post("/incidents", response_model=IncidentOut, status_code=status.HTTP_201_CREATED)
def create_incident(body: IncidentIn, request: Request, db: Session = Depends(get_db),
                    user: User = Depends(agent_only)):
    if body.client_uuid:
        existing = db.scalar(select(Incident).where(Incident.client_uuid == body.client_uuid))
        if existing:
            return _incidents_out(db, [existing])[0]
    if body.vehicle_id and db.get(Vehicle, body.vehicle_id) is None:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "Véhicule inconnu")
    inc = Incident(vehicle_id=body.vehicle_id, reporter_id=user.id, kind=body.kind, description=body.description,
                   geom=_point(body.lat, body.lon), client_uuid=body.client_uuid,
                   details=body.details.model_dump() if body.details else None)
    db.add(inc)
    db.flush()
    if inc.vehicle_id:
        v = db.get(Vehicle, inc.vehicle_id)
        n_title, n_body = messages_mg.incident(v.plate, body.kind.value, inc.details, datetime.now(UTC))
        notify_vehicle_owner(db, inc.vehicle_id, kind="incident", title=n_title, body=n_body,
                             data={"vehicle_id": str(inc.vehicle_id), "incident_id": str(inc.id)})
    audit(db, action="incident.create", user_id=user.id, entity="incident", entity_id=inc.id,
          after={"kind": body.kind.value, "category": body.details.category if body.details else None},
          request=request)
    db.commit()
    db.refresh(inc)
    return _incidents_out(db, [inc])[0]


@router.get("/incidents", response_model=Page[IncidentOut])
def list_incidents(status_filter: IncidentStatus | None = Query(None, alias="status"),
                   month: str | None = Query(None, pattern=MONTH, description="AAAA-MM, heure de Toamasina"),
                   page: int = Query(1, ge=1), page_size: int = Query(25, ge=1, le=200),
                   db: Session = Depends(get_db), user: User = Depends(admin_or_agent)):
    q = select(Incident)
    if month:
        start, end = _month_range(month)
        q = q.where(Incident.created_at >= start, Incident.created_at < end)
    if user.role_code == RoleCode.agent:
        q = q.where(Incident.reporter_id == user.id)
    if status_filter:
        q = q.where(Incident.status == status_filter)
    total = db.scalar(select(func.count()).select_from(q.subquery())) or 0
    rows = list(db.scalars(q.order_by(Incident.created_at.desc()).offset((page - 1) * page_size).limit(page_size)))
    return Page(items=_incidents_out(db, rows), total=total, page=page, page_size=page_size)


@router.get("/field/monthly", response_model=list[MonthSummary])
def monthly_summary(months: int = Query(12, ge=1, le=36), db: Session = Depends(get_db),
                    user: User = Depends(admin_or_agent)) -> list[MonthSummary]:
    """Contrôles (par résultat) et signalements par mois, heure de Toamasina. Un agent ne voit que les siens."""
    now = datetime.now(MADAGASCAR)
    keys = []
    y, m = now.year, now.month
    for _ in range(months):
        keys.append(f"{y:04d}-{m:02d}")
        y, m = (y - 1, 12) if m == 1 else (y, m - 1)
    start, _ = _month_range(keys[-1])

    insp_month = func.to_char(func.timezone("Indian/Antananarivo", Inspection.performed_at), "YYYY-MM")
    q = select(insp_month, Inspection.result, func.count()).where(Inspection.performed_at >= start)
    if user.role_code == RoleCode.agent:
        q = q.where(Inspection.agent_id == user.id)
    counts: dict[str, dict[str, int]] = {k: {"ok": 0, "warning": 0, "offense": 0, "incidents": 0} for k in keys}
    for mo, res, n in db.execute(q.group_by(insp_month, Inspection.result)).all():
        if mo in counts:
            counts[mo][res.value] = n

    inc_month = func.to_char(func.timezone("Indian/Antananarivo", Incident.created_at), "YYYY-MM")
    qi = select(inc_month, func.count()).where(Incident.created_at >= start)
    if user.role_code == RoleCode.agent:
        qi = qi.where(Incident.reporter_id == user.id)
    for mo, n in db.execute(qi.group_by(inc_month)).all():
        if mo in counts:
            counts[mo]["incidents"] = n

    return [MonthSummary(month=k, total=c["ok"] + c["warning"] + c["offense"], **c) for k, c in counts.items()]


@router.patch("/incidents/{incident_id}", response_model=IncidentOut)
def update_incident(incident_id: uuid.UUID, body: IncidentPatch, request: Request, db: Session = Depends(get_db),
                    admin: User = Depends(admin_only)):
    inc = db.get(Incident, incident_id)
    if inc is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Signalement introuvable")
    before = inc.status.value
    inc.status = body.status
    audit(db, action="incident.update", user_id=admin.id, entity="incident", entity_id=inc.id,
          before={"status": before}, after={"status": body.status.value}, request=request)
    db.commit()
    return _incidents_out(db, [inc])[0]


# --- Cache hors ligne de l'agent ---

@router.get("/offline/snapshot", response_model=OfflineSnapshot)
def offline_snapshot(db: Session = Depends(get_db), _: User = Depends(agent_only)):
    """Tout ce qu'il faut pour contrôler sans réseau : véhicules actifs, conformité, clé publique des QR."""
    vehicles = list(db.scalars(select(Vehicle).where(Vehicle.status != VehicleStatus.retired)))
    ids = [v.id for v in vehicles]
    owners, drivers = current_owners(db, ids), current_drivers(db, ids)
    comp = compliance_for(db, ids, drivers)
    try:
        pem = public_key_pem()
    except FileNotFoundError:
        raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, "Clés des QR absentes") from None
    return OfflineSnapshot(
        generated_at=datetime.now(UTC), public_key_pem=pem,
        vehicles=[OfflineVehicle(
            id=v.id, plate=v.plate, vehicle_type=v.vehicle_type.value, qr_serial=v.qr_serial,
            zone=v.zone.name if v.zone else None,
            owner=owners[v.id].full_name if v.id in owners else None,
            driver=drivers[v.id].full_name if v.id in drivers else None,
            compliance=comp[v.id]) for v in vehicles],
    )
