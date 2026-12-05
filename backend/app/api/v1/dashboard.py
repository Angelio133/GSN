"""Tableau de bord : chiffres consolidés du parc, des contrôles et des signalements (admin)."""
from collections import Counter, defaultdict
from datetime import UTC, date, datetime, timedelta, timezone

from fastapi import APIRouter, Depends
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.deps import require_roles
from app.db.session import get_db
from app.models import (
    Document,
    DocumentType,
    Incident,
    IncidentStatus,
    Inspection,
    RoleCode,
    User,
    Vehicle,
)
from app.services.fleet_cache import active_items

router = APIRouter(tags=["tableau de bord"])
admin_only = require_roles(RoleCode.admin)
LOCAL_TZ = "Indian/Antananarivo"
MADAGASCAR = timezone(timedelta(hours=3))  # UTC+3, sans heure d'été


def fleet(db: Session):
    """Véhicules en service avec leur conformité calculée (partagé avec l'assistant, mis en cache)."""
    return active_items(db)


def dashboard_data(db: Session) -> dict:
    items = fleet(db)
    today = datetime.now(MADAGASCAR).date()  # jour de Toamasina, pas celui du serveur
    soon = today + timedelta(days=get_settings().expiring_soon_days)

    by_compliance = Counter(i.compliance.value for i in items)
    by_type = Counter(i.vehicle_type.value for i in items)
    type_comp: dict[str, Counter] = defaultdict(Counter)
    for i in items:
        type_comp[i.vehicle_type.value][i.compliance.value] += 1

    zones: dict[str, Counter] = defaultdict(Counter)
    for i in items:
        zones[i.zone or "Non renseigné"][i.compliance.value] += 1
    by_zone = sorted(
        (
            {"zone": z, "total": sum(c.values()), "compliant": c["compliant"],
             "expiring": c["expiring"], "non_compliant": c["non_compliant"]}
            for z, c in zones.items()
        ),
        key=lambda r: r["total"],
        reverse=True,
    )

    # Contrôles des 14 derniers jours, par jour (heure de Toamasina) et par résultat
    start = datetime.now(UTC) - timedelta(days=14)
    day = func.date(func.timezone(LOCAL_TZ, Inspection.performed_at))
    rows = db.execute(
        select(day.label("d"), Inspection.result, func.count())
        .where(Inspection.performed_at >= start)
        .group_by("d", Inspection.result)
    ).all()
    per_day: dict[date, Counter] = defaultdict(Counter)
    for d, result, n in rows:
        per_day[d][result.value] = n
    inspections = [
        {"day": (today - timedelta(days=k)).isoformat(),
         "ok": per_day[today - timedelta(days=k)]["ok"],
         "warning": per_day[today - timedelta(days=k)]["warning"],
         "offense": per_day[today - timedelta(days=k)]["offense"]}
        for k in range(13, -1, -1)
    ]

    # Documents qui arrivent à échéance dans les 30 jours
    exp = db.execute(
        select(Document.doc_type, func.count())
        .where(Document.expires_at >= today, Document.expires_at <= soon)
        .group_by(Document.doc_type)
    ).all()
    expiring_docs = {t.value: 0 for t in DocumentType} | {t.value: n for t, n in exp}
    unpaid = db.scalar(
        select(func.count()).select_from(Document)
        .where(Document.doc_type == DocumentType.patent, Document.paid.is_(False),
               (Document.expires_at.is_(None)) | (Document.expires_at >= today))
    ) or 0

    open_incidents = db.scalar(
        select(func.count()).select_from(Incident).where(Incident.status != IncidentStatus.closed)
    ) or 0
    recent = db.execute(
        select(Incident, Vehicle.plate)
        .outerjoin(Vehicle, Vehicle.id == Incident.vehicle_id)
        .order_by(Incident.created_at.desc())
        .limit(5)
    ).all()

    return {
        "generated_at": datetime.now(UTC).isoformat(),
        "total": len(items),
        "by_compliance": {k: by_compliance.get(k, 0) for k in ("compliant", "expiring", "non_compliant")},
        "by_type": {k: by_type.get(k, 0) for k in ("bajaja", "cyclo_pousse")},
        "by_type_compliance": {t: {k: type_comp[t].get(k, 0) for k in ("compliant", "expiring", "non_compliant")}
                               for t in ("bajaja", "cyclo_pousse")},
        "without_driver": sum(1 for i in items if i.driver is None),
        "by_zone": by_zone,
        "inspections": inspections,
        "expiring_docs": expiring_docs,
        "unpaid_patents": unpaid,
        "incidents_open": open_incidents,
        "recent_incidents": [
            {"id": str(inc.id), "kind": inc.kind.value, "status": inc.status.value,
             "description": inc.description, "plate": plate, "created_at": inc.created_at.isoformat()}
            for inc, plate in recent
        ],
    }


@router.get("/stats/dashboard")
def dashboard(db: Session = Depends(get_db), _: User = Depends(admin_only)) -> dict:
    return dashboard_data(db)
