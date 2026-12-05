"""Anomalies : lancement de la détection, synthèse par règle, liste détaillée, résolution, vérification."""
import json
import uuid
from datetime import UTC, datetime
from pathlib import Path

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from sqlalchemy import delete, func, insert, select
from sqlalchemy.orm import Session

from app.core.audit import audit
from app.core.deps import require_roles
from app.db.session import get_db
from app.models import Anomaly, RoleCode, Severity, User
from app.services.anomalies import RULES, detect

router = APIRouter(prefix="/anomalies", tags=["anomalies"])
admin_only = require_roles(RoleCode.admin)
INJECTED = Path(__file__).resolve().parents[3] / "data" / "anomalies_injectees.json"


def _summary(db: Session) -> dict:
    counts = dict(db.execute(select(Anomaly.rule, func.count()).where(Anomaly.resolved_at.is_(None))
                             .group_by(Anomaly.rule)).all())
    resolved = dict(db.execute(select(Anomaly.rule, func.count()).where(Anomaly.resolved_at.is_not(None))
                               .group_by(Anomaly.rule)).all())
    last_run = db.scalar(select(func.max(Anomaly.created_at)))
    return {
        "last_run": last_run.isoformat() if last_run else None,
        "total_open": sum(counts.values()),
        "high_open": sum(n for r, n in counts.items() if RULES.get(r, {}).get("severity") == "high"),
        "rules": [{"rule": k, **meta, "open": counts.get(k, 0), "resolved": resolved.get(k, 0)}
                  for k, meta in RULES.items()],
    }


@router.post("/run")
def run(request: Request, db: Session = Depends(get_db), user: User = Depends(admin_only)) -> dict:
    """Relance toute la détection. Les anomalies déjà marquées résolues ne sont pas recréées."""
    found = detect(db)
    resolved = set(db.execute(select(Anomaly.rule, Anomaly.entity_id).where(Anomaly.resolved_at.is_not(None))).all())
    db.execute(delete(Anomaly).where(Anomaly.resolved_at.is_(None)))
    rows = [{"id": uuid.uuid4(), "rule": a["rule"], "severity": Severity(a["severity"]), "entity_type": a["entity_type"],
             "entity_id": a["entity_id"], "details": a["details"]}
            for a in found if (a["rule"], a["entity_id"]) not in resolved]
    for i in range(0, len(rows), 2000):
        db.execute(insert(Anomaly), rows[i:i + 2000])
    audit(db, action="anomalies.run", user_id=user.id, after={"detected": len(rows)}, request=request)
    db.commit()
    return _summary(db)


@router.get("/summary")
def summary(db: Session = Depends(get_db), _: User = Depends(admin_only)) -> dict:
    return _summary(db)


@router.get("")
def list_anomalies(rule: str = Query(...), page: int = Query(1, ge=1), page_size: int = Query(25, ge=1, le=200),
                   db: Session = Depends(get_db), _: User = Depends(admin_only)) -> dict:
    if rule not in RULES:
        raise HTTPException(404, "Règle inconnue")
    base = select(Anomaly).where(Anomaly.rule == rule, Anomaly.resolved_at.is_(None))
    total = db.scalar(select(func.count()).select_from(base.subquery()))
    rows = db.scalars(base.order_by(Anomaly.created_at, Anomaly.id).offset((page - 1) * page_size).limit(page_size))
    return {"items": [{"id": str(a.id), "rule": a.rule, "severity": a.severity.value, "entity_type": a.entity_type,
                       "entity_id": str(a.entity_id), "details": a.details} for a in rows],
            "total": total, "page": page, "page_size": page_size}


@router.post("/{anomaly_id}/resolve")
def resolve(anomaly_id: uuid.UUID, request: Request, db: Session = Depends(get_db),
            user: User = Depends(admin_only)) -> dict:
    a = db.get(Anomaly, anomaly_id)
    if a is None:
        raise HTTPException(404, "Anomalie introuvable")
    a.resolved_at, a.resolved_by = datetime.now(UTC), user.id
    audit(db, action="anomaly.resolve", user_id=user.id, entity="anomaly", entity_id=a.id, request=request)
    db.commit()
    return {"ok": True}


@router.get("/verification")
def verification(db: Session = Depends(get_db), _: User = Depends(admin_only)) -> dict:
    """Compare la détection avec la liste des erreurs injectées volontairement dans les données de démo."""
    if not INJECTED.exists():
        return {"available": False, "items": []}
    injected = json.loads(INJECTED.read_text(encoding="utf-8"))
    found_plates: dict[str, set] = {}
    owner_names: set[str] = set()
    for rule, details in db.execute(select(Anomaly.rule, Anomaly.details)).all():
        s = found_plates.setdefault(rule, set())
        if "plate" in details:
            s.add(details["plate"])
        s.update(details.get("plates", []))
        if rule == "duplicate_owner":
            owner_names.update(details.get("names", []))
    items = []
    for i in injected:
        ok = (set(i["names"]) <= owner_names if i["rule"] == "duplicate_owner"
              else any(p in found_plates.get(i["rule"], set()) for p in i.get("plates", [])))
        items.append({**i, "label": RULES.get(i["rule"], {}).get("label", i["rule"]), "found": ok})
    return {"available": True, "found": sum(i["found"] for i in items), "total": len(items), "items": items}
