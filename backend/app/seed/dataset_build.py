"""Construction (sans base de données) du registre synthétique cohérent avec le jeu mensuel.

À partir du dernier mois du jeu (nombre de véhicules actifs par fokontany et par type), on génère :
propriétaires, conducteurs, véhicules, historiques, documents et une position GPS simulée par véhicule.
Les totaux par fokontany et par type sont EXACTEMENT ceux du jeu.

Quelques erreurs sont injectées volontairement (doublons d'immatriculation, même personne saisie deux fois,
conducteur sur deux véhicules, données contradictoires, positions GPS incohérentes). Elles sont listées
dans `injected` : c'est la « vérité terrain » qui sert à vérifier le module de détection des anomalies.

Tout est déterministe (graine fixe) : relancer l'import redonne exactement les mêmes données.
"""
from __future__ import annotations

import random
import uuid
from collections import defaultdict
from datetime import UTC, date, datetime, timedelta

import pandas as pd

SEED = 501

FIRST = ["Hery", "Rivo", "Faly", "Tiana", "Mamy", "Fidy", "Nirina", "Andry", "Haja", "Lova", "Zo", "Tojo",
         "Voahangy", "Rasoa", "Fara", "Noro", "Hasina", "Toky", "Miora", "Solo", "Jean", "Marie", "Paul", "Eric",
         "Fanja", "Mialy", "Nomena", "Tahina", "Onja", "Sitraka", "Fitia", "Mahery", "Ony", "Lalaina", "Rado",
         "Tsiory", "Herilala", "Njaka", "Volana", "Aina", "Koto", "Bodo", "Ravo", "Sandra", "Patrick", "Claude",
         "Olivier", "Josiane", "Liva", "Manitra", "Harena", "Ando", "Vola", "Nandrianina", "Tantely", "Hanitra"]
LAST = ["Rakotomalala", "Randriamampionona", "Rasoanaivo", "Razafindrakoto", "Andrianarisoa", "Rabe",
        "Ratsimbazafy", "Randria", "Rajaonarison", "Ravelomanana", "Razanamparany", "Rakotondrabe",
        "Andriamihaja", "Rasolofo", "Ramanantsoa", "Tsiry", "Raharimalala", "Rafaliarison", "Rakotoarisoa",
        "Rasolonjatovo", "Randrianasolo", "Rabearivelo", "Rafanomezantsoa", "Ramaroson", "Razafimahatratra",
        "Rakotovao", "Andriantsoa", "Rasamimanana", "Rabemananjara", "Ranaivoson", "Rajaonah", "Razakaboana",
        "Fenomanana", "Bezara", "Zafisambo", "Tsimanova", "Velomaro", "Rafidison", "Mananjara", "Totozafy"]
BRANDS = [("Piaggio", "Ape"), ("Bajaj", "RE"), ("TVS", "King"), ("Bajaj", "Maxima")]
COLORS = ["jaune", "bleu", "vert", "rouge", "blanc"]
PATENT_FEE = {"bajaja": 120_000, "cyclo_pousse": 40_000}  # ariary, ordre de grandeur pour la démo


def _uid() -> uuid.UUID:
    return uuid.uuid4()


class _People:
    """Noms, CIN (12 chiffres) et téléphones uniques."""

    def __init__(self, rng: random.Random):
        self.rng, self.cins, self.phones = rng, set(), set()

    def new(self) -> dict:
        r = self.rng
        first = r.choice(FIRST) if r.random() < 0.8 else f"{r.choice(FIRST)} {r.choice(FIRST)}"
        while True:
            cin = f"5{r.randint(10, 19)}{r.randint(100_000_000, 999_999_999)}"
            if cin not in self.cins:
                self.cins.add(cin)
                break
        while True:
            phone = f"03{r.choice([2, 3, 4, 8])} {r.randint(10, 99)} {r.randint(100, 999)} {r.randint(10, 99)}"
            if phone not in self.phones:
                self.phones.add(phone)
                break
        return {"full_name": f"{first} {r.choice(LAST)}", "cin": cin, "phone": phone}


def zones_from(df: pd.DataFrame) -> list[dict]:
    z = (df.groupby("fokontany")[["quartier", "arrondissement", "latitude_centre", "longitude_centre"]]
         .first().reset_index())
    return [{"name": r.fokontany, "quartier": r.quartier, "arrondissement": r.arrondissement,
             "lat": float(r.latitude_centre), "lon": float(r.longitude_centre)} for r in z.itertuples()]


def monthly_rows(df: pd.DataFrame) -> list[dict]:
    rows = []
    for r in df.itertuples():
        rows.append({
            "fokontany": r.fokontany, "vehicle_type": r.type_vehicule.lower(), "month": r.date_reference.date(),
            "active_count": int(r.nombre_vehicules_actifs), "new_registrations": int(r.nouvelles_immatriculations),
            "authorizations_issued": int(r.autorisations_delivrees),
            "authorizations_expired": int(r.autorisations_expirees),
            "retired_count": int(r.vehicules_retires), "authorization_requests": int(r.nombre_demandes_autorisation),
            "season": r.saison, "rainfall_mm": float(r.niveau_pluviometrie_simule),
            "economic_index": float(r.indice_activite_economique_simule),
            "density_index": float(r.indice_densite_urbaine),
            "commercial_index": float(r.indice_activite_commerciale),
            "road_access_index": float(r.indice_accessibilite_routiere),
            "transport_demand_index": float(r.indice_demande_transport_simule),
        })
    return rows


def allocate(counts: dict, total: int) -> dict:
    """Répartit `total` véhicules entre les séries au prorata du recensement (plus forts restes).
    total = 0 : on garde le recensement complet."""
    full = sum(counts.values())
    if total <= 0 or total >= full:
        return dict(counts)
    raw = {k: v * total / full for k, v in counts.items()}
    out = {k: int(x) for k, x in raw.items()}
    for k in sorted(raw, key=lambda k: raw[k] - out[k], reverse=True)[: total - sum(out.values())]:
        out[k] += 1
    return out


def build_registry(df: pd.DataFrame, today: date | None = None, seed: int = SEED, size: int = 0) -> dict:
    """Renvoie des listes de dictionnaires prêtes à insérer (identifiants déjà fixés)."""
    rng = random.Random(seed)
    today = today or date.today()
    now = datetime.now(UTC)
    people = _People(rng)

    last = df[df.date_reference == df.date_reference.max()]
    zones = {z["name"]: z for z in zones_from(df)}

    # --- Plaques uniques ---
    bajaja_pool = [f"TMV {n:04d}-{c}" for n in range(1000, 10000) for c in "ABCDE"]
    cyclo_pool = [f"CP {n:04d}" for n in range(1, 10000)]
    rng.shuffle(bajaja_pool)
    rng.shuffle(cyclo_pool)

    target = allocate({(r.fokontany, r.type_vehicule): int(r.nombre_vehicules_actifs) for r in last.itertuples()}, size)
    vehicles: list[dict] = []
    for r in last.sort_values(["fokontany", "type_vehicule"]).itertuples():
        vtype = r.type_vehicule.lower()
        series = df[(df.fokontany == r.fokontany) & (df.type_vehicule == r.type_vehicule)].sort_values("date_reference")
        # Dates d'immatriculation cohérentes avec les nouvelles immatriculations des 24 derniers mois
        recent = []
        for s in series.tail(24).itertuples():
            recent += [s.date_reference.date()] * int(s.nouvelles_immatriculations)
        rng.shuffle(recent)
        for i in range(target[(r.fokontany, r.type_vehicule)]):
            if i < len(recent) and rng.random() < 0.5:
                reg = recent[i] + timedelta(days=rng.randint(0, 27))
            else:
                reg = date(2014, 1, 1) + timedelta(days=rng.randint(0, (date(2024, 12, 31) - date(2014, 1, 1)).days))
            brand, model = rng.choice(BRANDS) if vtype == "bajaja" else (None, None)
            vehicles.append({
                "id": _uid(), "plate": bajaja_pool.pop() if vtype == "bajaja" else cyclo_pool.pop(),
                "vehicle_type": vtype, "brand": brand, "model": model, "color": rng.choice(COLORS),
                "status": "active", "zone": r.fokontany, "arrondissement": r.arrondissement,
                "registered_at": min(reg, today), "retired_at": None,
            })

    # --- Propriétaires : 1 à 3 véhicules, dans le même arrondissement ---
    owners: list[dict] = []
    ownerships: list[dict] = []
    owner_vehicles: dict[uuid.UUID, list[dict]] = defaultdict(list)
    by_arr: dict[str, list[dict]] = defaultdict(list)
    for v in vehicles:
        by_arr[v["arrondissement"]].append(v)
    for arr, vs in sorted(by_arr.items()):
        rng.shuffle(vs)
        i = 0
        arr_owners = []
        while i < len(vs):
            k = rng.choices([1, 2, 3], weights=[62, 28, 10])[0]
            o = {"id": _uid(), **people.new(), "address": f"Lot {rng.randint(1, 900)} {vs[i]['zone']}, Toamasina"}
            owners.append(o)
            arr_owners.append(o)
            for v in vs[i:i + k]:
                owner_vehicles[o["id"]].append(v)
                start = datetime.combine(v["registered_at"], datetime.min.time(), UTC)
                if rng.random() < 0.10 and len(arr_owners) > 1:  # ancien propriétaire (historique)
                    prev = rng.choice(arr_owners[:-1])
                    end = start + timedelta(days=rng.randint(90, 600))
                    if end < now - timedelta(days=30):
                        ownerships.append({"id": _uid(), "vehicle_id": v["id"], "owner_id": prev["id"],
                                           "started_at": start, "ended_at": end})
                        start = end
                ownerships.append({"id": _uid(), "vehicle_id": v["id"], "owner_id": o["id"],
                                   "started_at": start, "ended_at": None})
            i += k

    owner_of = {own["vehicle_id"]: own["owner_id"] for own in ownerships if own["ended_at"] is None}
    owner_by_id = {o["id"]: o for o in owners}

    # --- Conducteurs : 96 % des véhicules ; 30 % des propriétaires d'un seul véhicule le conduisent eux-mêmes ---
    drivers: list[dict] = []
    assignments: list[dict] = []
    driver_of: dict[uuid.UUID, uuid.UUID] = {}
    for v in vehicles:
        if rng.random() < 0.04:
            continue  # sans conducteur : non conforme
        owner = owner_by_id[owner_of[v["id"]]]
        if len(owner_vehicles[owner["id"]]) == 1 and rng.random() < 0.30:
            d = {"id": _uid(), "full_name": owner["full_name"], "cin": owner["cin"], "phone": owner["phone"]}
        else:
            d = {"id": _uid(), **people.new()}
        drivers.append(d)
        driver_of[v["id"]] = d["id"]
        assignments.append({"id": _uid(), "vehicle_id": v["id"], "driver_id": d["id"],
                            "started_at": now - timedelta(days=rng.randint(10, 700)), "ended_at": None})

    # --- Documents : la plupart en règle, une part expirée / bientôt expirée / manquante / impayée ---
    documents: list[dict] = []

    def expiry(p_expired: float, p_soon: float, valid_max: int) -> date:
        x = rng.random()
        if x < p_expired:
            return today - timedelta(days=rng.randint(1, 200))
        if x < p_expired + p_soon:
            return today + timedelta(days=rng.randint(0, 30))
        return today + timedelta(days=rng.randint(31, valid_max))

    for v in vehicles:
        if rng.random() >= 0.03:  # autorisation d'exploitation (2 ans)
            exp = expiry(0.04, 0.03, 700)
            documents.append({"id": _uid(), "doc_type": "authorization", "number": f"AE-{rng.randint(10000, 99999)}",
                              "vehicle_id": v["id"], "driver_id": None, "issued_at": exp - timedelta(days=730),
                              "expires_at": exp, "paid": True, "amount_due": None})
        if rng.random() >= 0.02:  # patente : 12 mois à partir du paiement
            exp = expiry(0.03, 0.03, 330)
            unpaid = rng.random() < 0.05
            documents.append({"id": _uid(), "doc_type": "patent", "number": f"PAT-{rng.randint(100000, 999999)}",
                              "vehicle_id": v["id"], "driver_id": None, "issued_at": exp - timedelta(days=365),
                              "expires_at": exp, "paid": not unpaid,
                              "amount_due": PATENT_FEE[v["vehicle_type"]] if unpaid else None})
    for d in drivers:
        if rng.random() >= 0.02:  # certificat de capacité (3 ans)
            exp = expiry(0.03, 0.03, 1000)
            documents.append({"id": _uid(), "doc_type": "capacity_certificate", "number": f"CC-{rng.randint(10000, 99999)}",
                              "vehicle_id": None, "driver_id": d["id"], "issued_at": exp - timedelta(days=1095),
                              "expires_at": exp, "paid": True, "amount_due": None})

    # --- Une position GPS simulée par véhicule, autour du centre de son fokontany (~250 m) ---
    positions: list[dict] = []
    for v in vehicles:
        z = zones[v["zone"]]
        lat = z["lat"] + max(-0.006, min(0.006, rng.gauss(0, 0.0022)))
        lon = z["lon"] + max(-0.006, min(0.006, rng.gauss(0, 0.0022)))
        top = 30 if v["vehicle_type"] == "bajaja" else 14
        positions.append({"id": _uid(), "vehicle_id": v["id"], "lat": lat, "lon": lon,
                          "speed_kmh": round(rng.uniform(0, top), 1) if rng.random() < 0.7 else 0.0,
                          "recorded_at": now - timedelta(minutes=rng.randint(0, 20))})

    # ======================= Erreurs injectées (vérité terrain) =======================
    injected: list[dict] = []
    pos_of = {p["vehicle_id"]: p for p in positions}

    # 1. Même immatriculation saisie deux fois, sous une autre écriture (6 cas)
    bajajas = [v for v in vehicles if v["vehicle_type"] == "bajaja"]
    for v in rng.sample(bajajas, 6):
        num, letter = v["plate"][4:8], v["plate"][-1]
        variant = rng.choice([f"TMV{num}{letter}", f"TMV {num} {letter}", f"tmv-{num}-{letter.lower()}"])
        dup = {**v, "id": _uid(), "plate": variant, "registered_at": today - timedelta(days=rng.randint(20, 200))}
        vehicles.append(dup)
        other = rng.choice(owners)
        ownerships.append({"id": _uid(), "vehicle_id": dup["id"], "owner_id": other["id"],
                           "started_at": now - timedelta(days=60), "ended_at": None})
        positions.append({**pos_of[v["id"]], "id": _uid(), "vehicle_id": dup["id"]})
        injected.append({"rule": "duplicate_plate", "plates": [v["plate"], variant],
                         "explication": "même immatriculation enregistrée deux fois avec une écriture différente"})

    # 2. Même propriétaire saisi deux fois (8 cas) : nom écrit autrement, même téléphone, un véhicule rattaché au doublon
    multi = [o for o in owners if len(owner_vehicles[o["id"]]) >= 2]
    for k, o in enumerate(rng.sample(multi, 8)):
        parts = o["full_name"].split()
        variant = rng.choice([o["full_name"].upper(), " ".join(reversed(parts)), o["full_name"].replace("a", "", 1)])
        cin = None if k < 4 else o["cin"][:-1] + str((int(o["cin"][-1]) + 1) % 10)  # CIN absent ou avec une faute de frappe
        if cin in people.cins:
            cin = None
        dup = {"id": _uid(), "full_name": variant, "cin": cin, "phone": o["phone"], "address": o["address"]}
        owners.append(dup)
        moved = owner_vehicles[o["id"]][-1]
        for own in ownerships:
            if own["vehicle_id"] == moved["id"] and own["ended_at"] is None:
                own["owner_id"] = dup["id"]
        injected.append({"rule": "duplicate_owner", "names": [o["full_name"], variant], "phone": o["phone"],
                         "explication": "même personne enregistrée deux fois (nom écrit autrement, même téléphone)"})

    # 3. Un conducteur rattaché à deux véhicules en même temps (5 cas)
    no_driver = [v for v in vehicles if v["id"] not in driver_of and v["status"] == "active"]
    with_driver = [v for v in vehicles if v["id"] in driver_of]
    for v in rng.sample(no_driver, min(5, len(no_driver))):
        src = rng.choice(with_driver)
        did = driver_of[src["id"]]
        driver_of[v["id"]] = did
        assignments.append({"id": _uid(), "vehicle_id": v["id"], "driver_id": did,
                            "started_at": now - timedelta(days=rng.randint(5, 60)), "ended_at": None})
        injected.append({"rule": "driver_multiple_vehicles", "plates": [src["plate"], v["plate"]],
                         "explication": "le même conducteur est déclaré sur deux véhicules à la fois"})

    # 4. Données administratives contradictoires (6 cas)
    sample = rng.sample([v for v in vehicles if v["status"] == "active"], 6)
    for v in sample[:3]:  # immatriculé dans le futur
        v["registered_at"] = today + timedelta(days=rng.randint(30, 200))
        injected.append({"rule": "registration_in_future", "plates": [v["plate"]],
                         "explication": "date d'immatriculation postérieure à aujourd'hui"})
    for v in sample[3:]:  # retiré de la circulation mais encore localisé en ville
        v["status"] = "retired"
        v["retired_at"] = today - timedelta(days=rng.randint(60, 300))
        pos_of[v["id"]]["recorded_at"] = now - timedelta(minutes=rng.randint(1, 15))
        pos_of[v["id"]]["speed_kmh"] = 18.0
        injected.append({"rule": "retired_but_moving", "plates": [v["plate"]],
                         "explication": "véhicule déclaré retiré mais position GPS récente en circulation"})

    # 5. Positions GPS incohérentes (6 cas)
    far = [(-18.9137, 47.5361, "Antananarivo"), (-15.7167, 46.3167, "Mahajanga"), (-18.150, 49.470, "en mer")]
    for v, (lat, lon, where) in zip(rng.sample([v for v in vehicles if v["status"] == "active"], 3), far):
        pos_of[v["id"]].update(lat=lat, lon=lon)
        injected.append({"rule": "gps_out_of_area", "plates": [v["plate"]],
                         "explication": f"position hors de Toamasina ({where})"})
    for v in rng.sample([v for v in vehicles if v["vehicle_type"] == "cyclo_pousse"], 3):
        pos_of[v["id"]]["speed_kmh"] = round(rng.uniform(80, 110), 1)
        injected.append({"rule": "gps_speed_impossible", "plates": [v["plate"]],
                         "explication": "vitesse impossible pour un cyclo-pousse"})

    for v in vehicles:
        v.pop("arrondissement", None)
    return {"vehicles": vehicles, "owners": owners, "ownerships": ownerships, "drivers": drivers,
            "assignments": assignments, "documents": documents, "positions": positions, "injected": injected}
