"""Carte : dernières positions des véhicules (GeoJSON), quartiers, statistiques du registre."""
import json
from collections import Counter

from fastapi import APIRouter, Depends
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.deps import require_roles
from app.db.session import get_db
from app.models import GpsPosition, RoleCode, User, Zone
from app.services.fleet_cache import active_items, fleet_items

router = APIRouter(tags=["carte"])
admin_only = require_roles(RoleCode.admin)


@router.get("/map/vehicles")
def map_vehicles(db: Session = Depends(get_db), _: User = Depends(admin_only)) -> dict:
    """Dernière position connue de chaque véhicule en service, avec sa conformité et l'origine de la position
    (gps_real = boîtier ESP32, gps_simulated = simulateur). Format GeoJSON pour MapLibre."""
    last = (
        select(
            GpsPosition.vehicle_id,
            func.ST_X(GpsPosition.geom).label("lon"),
            func.ST_Y(GpsPosition.geom).label("lat"),
            GpsPosition.recorded_at,
            GpsPosition.origin,
            GpsPosition.speed_kmh,
        )
        .distinct(GpsPosition.vehicle_id)
        .order_by(GpsPosition.vehicle_id, GpsPosition.recorded_at.desc())
    )
    items = fleet_items(db)
    features = []
    for p in db.execute(last).all():
        item = items.get(p.vehicle_id)
        if item is None or item.status.value == "retired":
            continue
        features.append({
            "type": "Feature",
            "geometry": {"type": "Point", "coordinates": [round(p.lon, 6), round(p.lat, 6)]},
            "properties": {
                "id": str(item.id),
                "plate": item.plate,
                "vehicle_type": item.vehicle_type.value,
                "compliance": item.compliance.value,
                "zone": item.zone,
                "source": p.origin.value,
                "speed_kmh": p.speed_kmh,
                "recorded_at": p.recorded_at.isoformat(),
            },
        })
    return {"type": "FeatureCollection", "features": features}


@router.get("/map/zones")
def map_zones(db: Session = Depends(get_db), _: User = Depends(admin_only)) -> dict:
    rows = db.execute(select(Zone.id, Zone.name, Zone.quartier, Zone.arrondissement, Zone.origin,
                             func.ST_X(Zone.center).label("lon"), func.ST_Y(Zone.center).label("lat"),
                             func.ST_AsGeoJSON(Zone.geom).label("g"))).all()
    return {
        "type": "FeatureCollection",
        "features": [
            {"type": "Feature", "geometry": json.loads(r.g),
             "properties": {"id": str(r.id), "name": r.name, "quartier": r.quartier,
                            "arrondissement": r.arrondissement, "source": r.origin.value,
                            "center": [r.lon, r.lat] if r.lon is not None else None}}
            for r in rows
        ],
    }


@router.get("/stats/registry")
def registry_stats(db: Session = Depends(get_db), _: User = Depends(admin_only)) -> dict:
    """Comptes globaux : servent de filtres rapides dans le registre et de chiffres sur l'accueil."""
    items = active_items(db)
    by_compliance = Counter(i.compliance.value for i in items)
    by_type = Counter(i.vehicle_type.value for i in items)
    return {
        "total": len(items),
        "by_compliance": {k: by_compliance.get(k, 0) for k in ("compliant", "expiring", "non_compliant")},
        "by_type": {k: by_type.get(k, 0) for k in ("bajaja", "cyclo_pousse")},
        "without_driver": sum(1 for i in items if i.driver is None),
    }
