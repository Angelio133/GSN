"""Analyses : prévision du parc (modèle de l'équipe data) et données de base du simulateur de régulation."""
import threading
import time

import pandas as pd
from fastapi import APIRouter, Depends
from sqlalchemy import func, select, text
from sqlalchemy.orm import Session

from app.core.deps import require_roles
from app.db.session import get_db
from app.ml.forecast import forecast
from app.ml.zone_growth import zone_growth
from app.models import FleetMonthly, RoleCode, User

router = APIRouter(prefix="/analytics", tags=["analyses"])
admin_only = require_roles(RoleCode.admin)

_cache: dict = {"key": None, "at": 0.0, "data": None}
_lock = threading.Lock()

SQL = """
SELECT f.month AS date_reference, z.name AS fokontany, z.quartier, z.arrondissement,
       ST_Y(z.center) AS latitude_centre, ST_X(z.center) AS longitude_centre,
       upper(f.vehicle_type) AS type_vehicule, f.active_count AS nombre_vehicules_actifs,
       f.new_registrations AS nouvelles_immatriculations, f.authorizations_issued AS autorisations_delivrees,
       f.authorizations_expired AS autorisations_expirees, f.retired_count AS vehicules_retires,
       f.authorization_requests AS nombre_demandes_autorisation, f.season AS saison,
       f.rainfall_mm AS niveau_pluviometrie_simule, f.economic_index AS indice_activite_economique_simule,
       f.density_index AS indice_densite_urbaine, f.commercial_index AS indice_activite_commerciale,
       f.road_access_index AS indice_accessibilite_routiere, f.transport_demand_index AS indice_demande_transport_simule
FROM fleet_monthly f JOIN zones z ON z.id = f.zone_id
"""


@router.get("/forecast")
def get_forecast(db: Session = Depends(get_db), _: User = Depends(admin_only)) -> dict:
    """Prévision à 1–12 mois par fokontany et par type. Calculée une fois (≈ 5 s), puis gardée en mémoire."""
    key = db.execute(select(func.count(), func.max(FleetMonthly.month), func.max(FleetMonthly.updated_at))).one()
    if _cache["data"] is not None and _cache["key"] == tuple(key) and time.time() - _cache["at"] < 3600:
        return _cache["data"]
    with _lock:
        if _cache["data"] is not None and _cache["key"] == tuple(key):
            return _cache["data"]
        raw = pd.DataFrame(db.execute(text(SQL)).mappings().all())
        if raw.empty:
            return {"available": False}
        data = {"available": True, "synthetic": True, **forecast(raw, horizon=12)}
        _cache.update(key=tuple(key), at=time.time(), data=data)
        return data


_growth_cache: dict = {"key": None, "at": 0.0, "data": None}
_growth_lock = threading.Lock()


@router.get("/zone-growth")
def get_zone_growth(db: Session = Depends(get_db), _: User = Depends(admin_only)) -> dict:
    """Hausse / stable / baisse du parc par fokontany à 1, 3 et 6 mois (forêt aléatoire). Calcul ≈ 10 s, puis en mémoire."""
    key = tuple(db.execute(select(func.count(), func.max(FleetMonthly.month), func.max(FleetMonthly.updated_at))).one())
    c = _growth_cache
    if c["data"] is not None and c["key"] == key and time.time() - c["at"] < 3600:
        return c["data"]
    with _growth_lock:
        if c["data"] is not None and c["key"] == key:
            return c["data"]
        raw = pd.DataFrame(db.execute(text(SQL)).mappings().all())
        if raw.empty:
            return {"available": False}
        data = {"available": True, "synthetic": True, **zone_growth(raw)}
        c.update(key=key, at=time.time(), data=data)
        return data


@router.get("/simulation/base")
def simulation_base(db: Session = Depends(get_db), _: User = Depends(admin_only)) -> dict:
    """Situation actuelle et flux moyens des 12 derniers mois, par fokontany et par type.
    Le simulateur (côté interface) applique F(t+1) = F(t) + N(t) − R(t) selon les scénarios choisis."""
    rows = db.execute(text("""
        WITH last AS (SELECT max(month) AS m FROM fleet_monthly)
        SELECT z.name AS fokontany, z.quartier, z.arrondissement, z.reference_capacity, f.vehicle_type AS type,
               max(CASE WHEN f.month = last.m THEN f.active_count END) AS current,
               avg(f.new_registrations) AS mean_new, avg(f.retired_count) AS mean_retired,
               avg(f.authorization_requests) AS mean_requests
        FROM fleet_monthly f JOIN zones z ON z.id = f.zone_id, last
        WHERE f.month > last.m - interval '12 months'
        GROUP BY z.name, z.quartier, z.arrondissement, z.reference_capacity, f.vehicle_type
        ORDER BY z.arrondissement, z.quartier, z.name, f.vehicle_type
    """)).mappings().all()
    last = db.scalar(select(func.max(FleetMonthly.month)))
    return {
        "last_month": last.isoformat() if last else None,
        "series": [{**r, "mean_new": round(float(r["mean_new"]), 2), "mean_retired": round(float(r["mean_retired"]), 2),
                    "mean_requests": round(float(r["mean_requests"]), 2)} for r in rows],
    }
