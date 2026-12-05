"""Import du jeu de données de l'équipe (séries mensuelles par fokontany) + registre synthétique cohérent.

    docker compose run --rm api python -m app.seed.dataset            # importe (refuse si déjà fait)
    docker compose run --rm api python -m app.seed.dataset --reset    # efface le synthétique et réimporte

Étapes :
  1. nettoyage du CSV avec le pipeline de l'équipe data (app/ml/pipeline.py) ;
  2. fokontany -> zones (quartier, arrondissement, centre ; contour approximatif par Voronoï) ;
  3. séries mensuelles -> table fleet_monthly ;
  4. registre synthétique cohérent avec le dernier mois (app/seed/dataset_build.py) ;
  5. comptes de démonstration agent / propriétaire ;
  6. liste des erreurs injectées écrite dans data/anomalies_injectees.json.
Tout est marqué origin = synthetic.
"""
import json
import sys
import time
import uuid
from datetime import date
from pathlib import Path

from sqlalchemy import delete, insert, select, text

from app.core.config import get_settings
from app.db.base import DataOrigin
from app.db.session import SessionLocal
from app.ml.pipeline import load_clean
from app.models import (
    Document,
    DocumentType,
    Driver,
    DriverAssignment,
    FleetMonthly,
    GpsPosition,
    Owner,
    Vehicle,
    VehicleOwnership,
    VehicleStatus,
    VehicleType,
    Zone,
)
from app.seed.dataset_build import build_registry, monthly_rows, zones_from
from app.seed.demo import demo_accounts
from app.seed.demo import reset as reset_registry

SYN = DataOrigin.synthetic
DATA_DIR = Path(__file__).resolve().parents[2] / "data"
DEFAULT_CSV = DATA_DIR / "toamasina_fleet_monthly_nosplit_v2.csv"
BATCH = 2000

# Emprise de calcul des contours approximatifs (un peu plus large que les centres des fokontany)
ENVELOPE = "ST_MakeEnvelope(49.368, -18.182, 49.432, -18.100, 4326)"


def bulk(db, model, rows: list[dict], label: str) -> None:
    t = time.time()
    for i in range(0, len(rows), BATCH):
        db.execute(insert(model), rows[i:i + BATCH])
    print(f"  {label:<28} {len(rows):>6}  ({time.time() - t:.1f} s)")


def reset_all(db) -> None:
    db.execute(delete(GpsPosition).where(GpsPosition.origin == DataOrigin.gps_simulated))
    db.execute(delete(FleetMonthly).where(FleetMonthly.origin == SYN))
    db.commit()
    reset_registry(db)  # véhicules, personnes, documents, historiques et zones synthétiques


def main() -> None:
    csv = Path(next((a for a in sys.argv[1:] if not a.startswith("--")), DEFAULT_CSV))
    if not csv.exists():
        sys.exit(f"Fichier introuvable : {csv}\nPlacez le CSV dans backend/data/")

    print(f"1. Nettoyage de {csv.name}")
    df, report = load_clean(str(csv))
    for k, v in report.items():
        print(f"  {k:<28} {v}")

    with SessionLocal() as db:
        if "--reset" in sys.argv:
            print("Effacement des données synthétiques existantes…")
            reset_all(db)
        if db.scalar(select(FleetMonthly.id).limit(1)) or db.scalar(select(Vehicle.id).where(Vehicle.origin == SYN).limit(1)):
            sys.exit("Des données synthétiques existent déjà : relancer avec --reset pour tout réimporter")

        print("2. Fokontany -> zones")
        zone_ids: dict[str, uuid.UUID] = {}
        for z in zones_from(df):
            lon, lat = z["lon"], z["lat"]
            square = (f"SRID=4326;MULTIPOLYGON((({lon - .002} {lat - .002},{lon + .002} {lat - .002},"
                      f"{lon + .002} {lat + .002},{lon - .002} {lat + .002},{lon - .002} {lat - .002})))")
            existing = db.scalar(select(Zone).where(Zone.name == z["name"]))
            if existing:
                existing.quartier, existing.arrondissement = z["quartier"], z["arrondissement"]
                existing.center = f"SRID=4326;POINT({lon} {lat})"
                zone_ids[z["name"]] = existing.id
                continue
            row = Zone(name=z["name"], quartier=z["quartier"], arrondissement=z["arrondissement"],
                       center=f"SRID=4326;POINT({lon} {lat})", geom=square, origin=SYN)
            db.add(row)
            db.flush()
            zone_ids[z["name"]] = row.id
        # Contours approximatifs : cellule de Voronoï de chaque centre, limitée à l'emprise de la ville
        db.execute(text(f"""
            UPDATE zones z SET geom = cells.geom
            FROM (
                SELECT zz.id, ST_Multi(ST_Intersection(c.geom, {ENVELOPE})) AS geom
                FROM (SELECT (ST_Dump(ST_VoronoiPolygons(ST_Collect(center), 0, {ENVELOPE}))).geom AS geom
                      FROM zones WHERE center IS NOT NULL) c
                JOIN zones zz ON zz.center IS NOT NULL AND ST_Contains(c.geom, zz.center)
            ) cells
            WHERE z.id = cells.id
        """))
        db.commit()
        print(f"  {len(zone_ids)} fokontany (contours approximatifs)")

        print("3. Séries mensuelles -> fleet_monthly")
        rows = monthly_rows(df)
        for r in rows:
            r["zone_id"] = zone_ids[r.pop("fokontany")]
            r["vehicle_type"] = VehicleType(r["vehicle_type"])
            r["origin"] = SYN
        bulk(db, FleetMonthly, rows, "lignes mensuelles")
        db.commit()

        size = get_settings().registry_size
        print(f"4. Registre synthétique de démonstration ({size or 'tout le recensement'} véhicules)")
        reg = build_registry(df, today=date.today(), size=size)
        for o in reg["owners"]:
            o["origin"] = SYN
        for d in reg["drivers"]:
            d["origin"] = SYN
        for v in reg["vehicles"]:
            v["zone_id"] = zone_ids[v.pop("zone")]
            v["vehicle_type"] = VehicleType(v["vehicle_type"])
            v["status"] = VehicleStatus(v["status"])
            v["origin"] = SYN
        for d in reg["documents"]:
            d["doc_type"] = DocumentType(d["doc_type"])
            d["origin"] = SYN
        positions = [{"id": p["id"], "vehicle_id": p["vehicle_id"], "geom": f"SRID=4326;POINT({p['lon']} {p['lat']})",
                      "speed_kmh": p["speed_kmh"], "recorded_at": p["recorded_at"], "origin": DataOrigin.gps_simulated}
                     for p in reg["positions"]]

        bulk(db, Owner, reg["owners"], "propriétaires")
        bulk(db, Driver, reg["drivers"], "conducteurs")
        bulk(db, Vehicle, reg["vehicles"], "véhicules")
        bulk(db, VehicleOwnership, reg["ownerships"], "historique propriétaires")
        bulk(db, DriverAssignment, reg["assignments"], "affectations conducteurs")
        bulk(db, Document, reg["documents"], "documents")
        bulk(db, GpsPosition, positions, "positions GPS simulées")
        db.commit()

    print("5. Comptes de démonstration")
    demo_accounts()

    DATA_DIR.mkdir(exist_ok=True)
    out = DATA_DIR / "anomalies_injectees.json"
    out.write_text(json.dumps(reg["injected"], ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"6. {len(reg['injected'])} erreurs injectées listées dans {out.relative_to(DATA_DIR.parent)}")
    print("Import terminé. Pensez à relancer infra/db/supabase_security.sql (nouvelle table fleet_monthly).")


if __name__ == "__main__":
    main()
