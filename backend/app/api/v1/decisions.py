"""Aide à la décision : profils de fokontany, mesures proposées par l'IA et journal des décisions humaines.

L'IA propose (k-moyennes + règles + simulateur + forêt aléatoire), l'agent de la Commune décide :
chaque décision (acceptée, reportée, rejetée) est enregistrée avec son auteur et un motif.
"""
import threading
import time
from collections import Counter, defaultdict

import pandas as pd
from fastapi import APIRouter, Depends, Request
from pydantic import BaseModel, Field
from sqlalchemy import func, select, text
from sqlalchemy.orm import Session

from app.api.v1.analytics import SQL, get_zone_growth
from app.api.v1.dashboard import fleet
from app.core.audit import audit
from app.core.deps import require_roles
from app.db.session import get_db
from app.ml.decision_support import decision_support
from app.models import FleetMonthly, Incident, RoleCode, User

router = APIRouter(prefix="/analytics", tags=["aide à la décision"])
admin_only = require_roles(RoleCode.admin)

_cache: dict = {"key": None, "at": 0.0, "data": None}
_lock = threading.Lock()

INCIDENTS_SQL = """
SELECT z.name AS fokontany, count(*) AS n
FROM incidents i
LEFT JOIN vehicles v ON v.id = i.vehicle_id
JOIN zones z ON z.id = COALESCE(v.zone_id, (SELECT z2.id FROM zones z2 WHERE i.geom IS NOT NULL
                                            AND ST_Contains(z2.geom, i.geom) LIMIT 1))
WHERE i.created_at > now() - interval '90 days'
GROUP BY z.name
"""


def _latest_decisions(db: Session) -> dict[tuple[str, str], dict]:
    rows = db.execute(text("""
        SELECT DISTINCT ON (fokontany, action_key) d.fokontany, d.action_key, d.status, d.note, d.created_at,
               u.full_name AS author
        FROM decisions d LEFT JOIN users u ON u.id = d.user_id
        ORDER BY fokontany, action_key, created_at DESC
    """)).mappings().all()
    return {(r["fokontany"], r["action_key"]): {**r, "created_at": r["created_at"].isoformat()} for r in rows}


def compute(db: Session) -> dict:
    key = (tuple(db.execute(select(func.count(), func.max(FleetMonthly.month), func.max(FleetMonthly.updated_at))).one()),
           db.scalar(select(func.count()).select_from(Incident)))
    c = _cache
    if c["data"] is not None and c["key"] == key and time.time() - c["at"] < 900:
        return c["data"]
    with _lock:
        if c["data"] is not None and c["key"] == key:
            return c["data"]
        raw = pd.DataFrame(db.execute(text(SQL)).mappings().all())
        if raw.empty:
            return {"available": False}
        registry: dict[str, dict] = defaultdict(lambda: {"total": 0, "non_compliant": 0})
        for i in fleet(db):
            if i.zone:
                registry[i.zone]["total"] += 1
                registry[i.zone]["non_compliant"] += i.compliance.value == "non_compliant"
        incidents = {r.fokontany: int(r.n) for r in db.execute(text(INCIDENTS_SQL)).all()}
        growth3, trend_acc = {}, None
        g = get_zone_growth(db=db, _=None)
        if g.get("available"):
            hz = g["horizons"]["3"]
            trend_acc = hz["metrics"]["trend_accuracy_pct"]
            cur, pred = Counter(), Counter()
            for z in hz["zones"]:
                cur[z["fokontany"]] += z["current"]
                pred[z["fokontany"]] += z["pred"]
            growth3 = {k: (pred[k] / cur[k] - 1) * 100 for k in cur if cur[k]}
        data = {"available": True, "synthetic": True,
                **decision_support(raw, dict(registry), incidents, growth3, trend_acc)}
        c.update(key=key, at=time.time(), data=data)
        return data


@router.get("/decision-support")
def get_decision_support(db: Session = Depends(get_db), _: User = Depends(admin_only)) -> dict:
    data = compute(db)
    if not data.get("available"):
        return data
    decided = _latest_decisions(db)
    recos = [{**r, "decision": decided.get((r["fokontany"], r["key"]))} for r in data["recommendations"]]
    return {**data, "recommendations": recos}


class DecisionIn(BaseModel):
    fokontany: str = Field(min_length=1, max_length=120)
    action_key: str = Field(pattern="^(gel|ouvrir|controle|plafond)$")
    title: str = Field(min_length=3, max_length=200)
    status: str = Field(pattern="^(acceptee|reportee|rejetee)$")
    note: str | None = Field(default=None, max_length=500)
    score: int | None = Field(default=None, ge=0, le=100)


@router.post("/decisions", status_code=201)
def record_decision(body: DecisionIn, request: Request, db: Session = Depends(get_db),
                    user: User = Depends(admin_only)) -> dict:
    row = db.execute(text("""
        INSERT INTO decisions (fokontany, action_key, title, status, note, score, user_id)
        VALUES (:f, :k, :t, :s, :n, :sc, :u) RETURNING id, created_at
    """), {"f": body.fokontany, "k": body.action_key, "t": body.title, "s": body.status,
           "n": (body.note or "").strip() or None, "sc": body.score, "u": user.id}).one()
    audit(db, action="decision.record", user_id=user.id, entity="decision", entity_id=row.id,
          after=body.model_dump(), request=request)
    db.commit()
    return {"id": str(row.id), "created_at": row.created_at.isoformat(), "author": user.full_name, **body.model_dump()}


@router.get("/decisions")
def list_decisions(db: Session = Depends(get_db), _: User = Depends(admin_only)) -> list[dict]:
    rows = db.execute(text("""
        SELECT d.id, d.fokontany, d.action_key, d.title, d.status, d.note, d.score, d.created_at, u.full_name AS author
        FROM decisions d LEFT JOIN users u ON u.id = d.user_id ORDER BY d.created_at DESC LIMIT 100
    """)).mappings().all()
    return [{**r, "id": str(r["id"]), "created_at": r["created_at"].isoformat()} for r in rows]
