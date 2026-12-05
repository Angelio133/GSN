"""Données de démonstration SYNTHÉTIQUES (marquées origin = synthetic).

À remplacer par le jeu officiel dès qu'il est fourni. Les noms, plaques, documents et
contours de quartiers sont inventés ; les contours sont des rectangles approximatifs.

    docker compose run --rm api python -m app.seed.demo            # crée si absent
    docker compose run --rm api python -m app.seed.demo --reset    # efface le synthétique et recrée
"""
import random
import sys
from datetime import UTC, date, datetime, timedelta
from decimal import Decimal

from geoalchemy2.shape import from_shape
from shapely.geometry import MultiPolygon, box
from sqlalchemy import delete, func, select

import secrets

from app.core.security import hash_password
from app.db.base import DataOrigin
from app.db.session import SessionLocal
from app.models import (
    Document,
    DocumentType,
    Driver,
    DriverAssignment,
    Owner,
    Role,
    RoleCode,
    User,
    UserStatus,
    Vehicle,
    VehicleOwnership,
    VehicleType,
    Zone,
)

SYN = DataOrigin.synthetic
rng = random.Random(501)

# Centres approximatifs (lon, lat) : à remplacer par de vrais contours validés par la Commune
ZONES = {
    "Centre-ville": (49.4085, -18.1525),
    "Bazar Be": (49.4015, -18.1480),
    "Ankirihiry": (49.3965, -18.1420),
    "Tanambao": (49.3920, -18.1560),
    "Morarano": (49.4000, -18.1640),
    "Salazamay": (49.4060, -18.1330),
    "Port": (49.4160, -18.1590),
}

FIRST = ["Hery", "Rivo", "Faly", "Tiana", "Mamy", "Fidy", "Nirina", "Andry", "Haja", "Lova", "Zo", "Tojo",
         "Voahangy", "Rasoa", "Fara", "Noro", "Hasina", "Toky", "Miora", "Solo", "Jean", "Marie", "Paul", "Eric"]
LAST = ["Rakotomalala", "Randriamampionona", "Rasoanaivo", "Razafindrakoto", "Andrianarisoa", "Rabe",
        "Ratsimbazafy", "Randria", "Rajaonarison", "Ravelomanana", "Razanamparany", "Rakotondrabe",
        "Andriamihaja", "Rasolofo", "Ramanantsoa", "Tsiry", "Raharimalala", "Rafaliarison"]
BRANDS = [("Piaggio", "Ape"), ("Bajaj", "RE"), ("TVS", "King"), ("Bajaj", "Maxima")]
COLORS = ["jaune", "bleu", "vert", "rouge", "blanc"]


def person(i: int) -> tuple[str, str, str]:
    name = f"{rng.choice(FIRST)} {rng.choice(LAST)}"
    cin = f"501{rng.randint(100000000, 999999999)}"
    phone = f"03{rng.choice([2, 3, 4, 8])} {rng.randint(10, 99)} {rng.randint(100, 999)} {rng.randint(10, 99)}"
    return name, cin, phone


def reset(db) -> None:
    syn_vehicles = select(Vehicle.id).where(Vehicle.origin == SYN)
    syn_drivers = select(Driver.id).where(Driver.origin == SYN)
    db.execute(delete(Document).where(Document.origin == SYN))
    db.execute(delete(DriverAssignment).where(DriverAssignment.vehicle_id.in_(syn_vehicles)))
    db.execute(delete(DriverAssignment).where(DriverAssignment.driver_id.in_(syn_drivers)))
    db.execute(delete(VehicleOwnership).where(VehicleOwnership.vehicle_id.in_(syn_vehicles)))
    db.execute(delete(Vehicle).where(Vehicle.origin == SYN))
    db.execute(delete(Driver).where(Driver.origin == SYN))
    db.execute(delete(Owner).where(Owner.origin == SYN))
    db.execute(delete(Zone).where(Zone.origin == SYN))
    db.commit()
    print("Données synthétiques effacées")


def main(n_vehicles: int = 180) -> None:
    today = date.today()
    with SessionLocal() as db:
        if "--reset" in sys.argv:
            reset(db)
        if db.scalar(select(Vehicle.id).where(Vehicle.origin == SYN).limit(1)):
            print("Des données synthétiques existent déjà (utiliser --reset pour recréer)")
            return

        zones = []
        for name, (lon, lat) in ZONES.items():
            z = db.scalar(select(Zone).where(Zone.name == name))
            if z is None:
                shape = MultiPolygon([box(lon - 0.004, lat - 0.004, lon + 0.004, lat + 0.004)])
                z = Zone(name=name, geom=from_shape(shape, srid=4326), origin=SYN)
                db.add(z)
            zones.append(z)
        db.flush()
        weights = [30, 22, 12, 12, 10, 6, 8]  # le centre et le Bazar Be concentrent le parc

        owners = []
        for i in range(int(n_vehicles * 0.45)):
            name, cin, phone = person(i)
            owners.append(Owner(full_name=name, cin=cin, phone=phone, address=f"Lot {rng.randint(1, 400)} Toamasina", origin=SYN))
        # Deux quasi-doublons volontaires (même personne saisie deux fois) pour le module anomalies
        owners.append(Owner(full_name=owners[0].full_name.upper(), phone=owners[0].phone, origin=SYN))
        owners.append(Owner(full_name=owners[1].full_name + " ", cin=None, phone=owners[1].phone, origin=SYN))
        db.add_all(owners)

        drivers = []
        for i in range(int(n_vehicles * 0.9)):
            name, cin, phone = person(i + 1000)
            drivers.append(Driver(full_name=name, cin=cin, phone=phone, origin=SYN))
        db.add_all(drivers)
        db.flush()

        free_drivers = drivers.copy()
        rng.shuffle(free_drivers)
        start = datetime.now(UTC) - timedelta(days=400)
        used_plates: set[str] = set()

        for i in range(n_vehicles):
            vtype = VehicleType.bajaja if rng.random() < 0.6 else VehicleType.cyclo_pousse
            while True:
                plate = (f"TMV {rng.randint(1000, 9999)}-{rng.choice('ABCDE')}" if vtype == VehicleType.bajaja
                         else f"CP {rng.randint(1, 999):04d}")
                if plate not in used_plates:
                    used_plates.add(plate)
                    break
            brand, model = rng.choice(BRANDS) if vtype == VehicleType.bajaja else (None, None)
            zone = rng.choices(zones, weights=weights)[0]
            v = Vehicle(plate=plate, vehicle_type=vtype, brand=brand, model=model, color=rng.choice(COLORS),
                        zone_id=zone.id, registered_at=today - timedelta(days=rng.randint(30, 1500)), origin=SYN)
            db.add(v)
            db.flush()

            owner = rng.choice(owners[:-2])
            # Historique : 15 % des véhicules ont changé de propriétaire
            if rng.random() < 0.15:
                prev = rng.choice(owners[:-2])
                if prev is not owner:
                    db.add(VehicleOwnership(vehicle_id=v.id, owner_id=prev.id, started_at=start,
                                            ended_at=start + timedelta(days=rng.randint(60, 300))))
                    db.flush()
            db.add(VehicleOwnership(vehicle_id=v.id, owner_id=owner.id,
                                    started_at=start + timedelta(days=rng.randint(301, 380))))

            # 8 % sans conducteur associé
            if rng.random() > 0.08 and free_drivers:
                d = free_drivers.pop()
                db.add(DriverAssignment(vehicle_id=v.id, driver_id=d.id,
                                        started_at=datetime.now(UTC) - timedelta(days=rng.randint(5, 300))))

            # Autorisation : 85 % présentes, dates réparties pour avoir des expirées et des « bientôt »
            if rng.random() < 0.85:
                exp = today + timedelta(days=rng.choice([rng.randint(-120, -1), rng.randint(0, 30),
                                                         rng.randint(31, 500), rng.randint(31, 500)]))
                db.add(Document(doc_type=DocumentType.authorization, number=f"AE-{rng.randint(10000, 99999)}",
                                vehicle_id=v.id, issued_at=exp - timedelta(days=730), expires_at=exp, origin=SYN))
            # Patente de l'année : 90 % présentes, 12 % impayées
            if rng.random() < 0.9:
                paid = rng.random() > 0.12
                db.add(Document(doc_type=DocumentType.patent, number=f"PAT-{today.year}-{rng.randint(1000, 9999)}",
                                vehicle_id=v.id, issued_at=date(today.year, 1, 15), expires_at=date(today.year, 12, 31),
                                paid=paid, amount_due=None if paid else Decimal(rng.choice([60000, 80000, 120000])),
                                origin=SYN))

        for d in drivers:
            if rng.random() < 0.88:
                exp = today + timedelta(days=rng.choice([rng.randint(-200, -1), rng.randint(0, 30),
                                                         rng.randint(31, 900), rng.randint(31, 900)]))
                db.add(Document(doc_type=DocumentType.capacity_certificate, number=f"CC-{rng.randint(10000, 99999)}",
                                driver_id=d.id, issued_at=exp - timedelta(days=1095), expires_at=exp, origin=SYN))

        db.commit()
        print(f"Créés (synthétiques) : {len(zones)} zones, {len(owners)} propriétaires, "
              f"{len(drivers)} conducteurs, {n_vehicles} véhicules et leurs documents")


def demo_accounts() -> None:
    """Un agent et un propriétaire de démonstration, mots de passe aléatoires affichés une seule fois."""
    with SessionLocal() as db:
        roles = {r.code: r for r in db.scalars(select(Role))}
        if not roles:
            sys.exit("Lancer d'abord : python -m app.seed.bootstrap")
        owner_id = db.scalar(
            select(VehicleOwnership.owner_id).join(Owner, Owner.id == VehicleOwnership.owner_id)
            .where(VehicleOwnership.ended_at.is_(None), Owner.origin == SYN)
            .group_by(VehicleOwnership.owner_id).order_by(func.count().desc()).limit(1))
        for email, name, code, oid in [
            ("agent.demo@toamasina.mg", "Agent Démo", RoleCode.agent, None),
            ("proprietaire.demo@toamasina.mg", "Propriétaire Démo", RoleCode.owner, owner_id),
        ]:
            existing = db.scalar(select(User).where(User.email == email))
            if existing:
                if code == RoleCode.owner and existing.owner_id is None:
                    existing.owner_id = oid  # re-relié après un --reset
                print(f"Compte déjà présent : {email} (mot de passe inchangé)")
                continue
            pwd = "Demo" + secrets.token_urlsafe(9) + "7"
            db.add(User(email=email, full_name=name, password_hash=hash_password(pwd), role_id=roles[code].id,
                        owner_id=oid, status=UserStatus.active))
            print(f"Compte créé : {email}  mot de passe : {pwd}")
        db.commit()


if __name__ == "__main__":
    main()
    demo_accounts()
