"""Positions GPS SIMULÉES (origin = gps_simulated) pour voir la carte avant l'arrivée des boîtiers.

Chaque véhicule sans position reçoit un petit trajet de 6 points dans son quartier
(30 dernières minutes). Les positions réelles de l'ESP32 restent marquées gps_real.

    docker compose run --rm api python -m app.seed.positions            # ajoute aux véhicules sans position
    docker compose run --rm api python -m app.seed.positions --reset    # efface les positions simulées et recommence
"""
import random
import sys
from datetime import UTC, datetime, timedelta

from sqlalchemy import delete, select, text

from app.db.base import DataOrigin
from app.db.session import SessionLocal
from app.models import GpsPosition, Vehicle, VehicleStatus

# Emprise approximative de Toamasina (lon/lat) pour les véhicules sans quartier
BBOX = (49.388, -18.170, 49.420, -18.128)
rng = random.Random(58)


def main() -> None:
    with SessionLocal() as db:
        if "--reset" in sys.argv:
            db.execute(delete(GpsPosition).where(GpsPosition.origin == DataOrigin.gps_simulated))
            db.commit()
            print("Positions simulées effacées")

        has_pos = select(GpsPosition.vehicle_id).distinct()
        vehicles = list(db.scalars(select(Vehicle).where(Vehicle.status != VehicleStatus.retired,
                                                         Vehicle.id.not_in(has_pos))))
        now = datetime.now(UTC)
        n = 0
        for v in vehicles:
            if v.zone_id:
                # Point aléatoire à l'intérieur du quartier (fonction PostGIS)
                lon, lat = db.execute(
                    text("SELECT ST_X(p), ST_Y(p) FROM (SELECT ST_GeometryN(ST_GeneratePoints(geom, 1), 1) AS p "
                         "FROM zones WHERE id = :z) s"),
                    {"z": v.zone_id},
                ).one()
            else:
                lon, lat = rng.uniform(BBOX[0], BBOX[2]), rng.uniform(BBOX[1], BBOX[3])

            moving = rng.random() < 0.6
            for k in range(6):
                if k and moving:
                    lon += rng.uniform(-0.0006, 0.0006)
                    lat += rng.uniform(-0.0006, 0.0006)
                db.add(GpsPosition(
                    vehicle_id=v.id,
                    geom=f"SRID=4326;POINT({lon} {lat})",
                    speed_kmh=round(rng.uniform(8, 28), 1) if moving else 0.0,
                    recorded_at=now - timedelta(minutes=5 * (5 - k)),
                    origin=DataOrigin.gps_simulated,
                ))
            n += 1
        db.commit()
        print(f"Positions simulées ajoutées pour {n} véhicules (6 points chacun)")


if __name__ == "__main__":
    main()