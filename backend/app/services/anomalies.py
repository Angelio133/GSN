"""Détection des anomalies : règles métier explicables d'abord, apprentissage automatique seulement en complément.

Deux niveaux :
  - registre (véhicules, personnes, documents, positions GPS) ;
  - séries mensuelles du jeu de l'équipe data (fleet_monthly).
Chaque détection porte une explication lisible (« pourquoi ») dans `details`.
"""
from __future__ import annotations

import re
import unicodedata
import uuid
from collections import defaultdict
from datetime import UTC, date, datetime, timedelta
from difflib import SequenceMatcher

import numpy as np
from sqlalchemy import text

from app.core.config import get_settings
from app.seed.dataset_build import allocate
from sqlalchemy.orm import Session

# Métadonnées affichées dans l'interface (ordre = ordre d'affichage)
RULES: dict[str, dict] = {
    "duplicate_plate": {
        "label": "Immatriculation en double", "level": "registre", "severity": "high", "method": "règle",
        "why": "Deux véhicules ont la même plaque une fois les espaces, tirets et majuscules ignorés."},
    "duplicate_owner": {
        "label": "Propriétaire saisi deux fois", "level": "registre", "severity": "medium", "method": "règle + similarité",
        "why": "Deux fiches propriétaire partagent le même téléphone et des noms très proches (similarité ≥ 80 %)."},
    "driver_multiple_vehicles": {
        "label": "Conducteur sur plusieurs véhicules", "level": "registre", "severity": "high", "method": "règle",
        "why": "Un même conducteur est déclaré en cours sur plusieurs véhicules à la fois."},
    "vehicle_without_driver": {
        "label": "Véhicule sans conducteur", "level": "registre", "severity": "low", "method": "règle",
        "why": "Véhicule en service sans conducteur associé : il ne peut pas circuler légalement."},
    "no_valid_authorization": {
        "label": "Sans autorisation valide", "level": "registre", "severity": "high", "method": "règle",
        "why": "Autorisation d'exploitation absente ou expirée pour un véhicule en service."},
    "patent_issue": {
        "label": "Patente expirée ou impayée", "level": "registre", "severity": "medium", "method": "règle",
        "why": "Patente absente, expirée ou non payée."},
    "certificate_expired": {
        "label": "Certificat de capacité expiré", "level": "registre", "severity": "medium", "method": "règle",
        "why": "Le conducteur en service n'a pas de certificat de capacité valide."},
    "registration_in_future": {
        "label": "Immatriculation datée dans le futur", "level": "registre", "severity": "high", "method": "règle",
        "why": "Date d'immatriculation postérieure à aujourd'hui : donnée contradictoire."},
    "retired_but_moving": {
        "label": "Retiré mais en circulation", "level": "registre", "severity": "high", "method": "règle",
        "why": "Véhicule déclaré retiré, mais une position GPS récente (moins de 24 h) le montre en ville."},
    "gps_out_of_area": {
        "label": "Position GPS hors de Toamasina", "level": "registre", "severity": "high", "method": "règle",
        "why": "Dernière position en dehors de l'agglomération de Toamasina."},
    "gps_speed_impossible": {
        "label": "Vitesse GPS impossible", "level": "registre", "severity": "high", "method": "règle",
        "why": "Vitesse au-delà du possible pour ce type de véhicule (cyclo-pousse > 60 km/h, bajaja > 90 km/h)."},
    "registry_vs_census": {
        "label": "Registre ≠ recensement", "level": "séries", "severity": "medium", "method": "règle",
        "why": "Le nombre de véhicules en service du registre ne correspond pas au recensement du dernier mois."},
    "series_flow_inconsistent": {
        "label": "Flux incohérents", "level": "séries", "severity": "medium", "method": "règle",
        "why": "Parc(t+1) − Parc(t) ≠ nouvelles immatriculations − retraits du mois t."},
    "series_jump": {
        "label": "Variation brutale du parc", "level": "séries", "severity": "medium", "method": "statistique robuste",
        "why": "Variation mensuelle hors norme pour ce fokontany (plus de 5 écarts robustes et au moins 8 véhicules)."},
    "series_outlier": {
        "label": "Mois atypique", "level": "séries", "severity": "low", "method": "Isolation Forest",
        "why": "Combinaison inhabituelle de parc, flux et demandes, repérée par un modèle Isolation Forest (0,5 % des mois)."},
}

CITY_PAD = 0.015  # marge autour des centres des fokontany (~1,6 km)


def _norm_plate(p: str) -> str:
    return re.sub(r"[^A-Z0-9]", "", p.upper())


def _norm_name(n: str) -> str:
    n = unicodedata.normalize("NFD", n.lower())
    n = "".join(c for c in n if unicodedata.category(c) != "Mn")
    return " ".join(sorted(re.findall(r"[a-z]+", n)))


def _a(rule: str, entity_type: str, entity_id: uuid.UUID, **details) -> dict:
    return {"rule": rule, "severity": RULES[rule]["severity"], "entity_type": entity_type,
            "entity_id": entity_id, "details": details}


def detect(db: Session, today: date | None = None) -> list[dict]:
    today = today or date.today()
    now = datetime.now(UTC)
    out: list[dict] = []
    q = lambda sql, **p: db.execute(text(sql), p).mappings().all()  # noqa: E731

    vehicles = q("""SELECT v.id, v.plate, v.vehicle_type, v.status, v.registered_at, v.zone_id, z.name AS zone
                    FROM vehicles v LEFT JOIN zones z ON z.id = v.zone_id""")
    by_id = {v["id"]: v for v in vehicles}
    active = [v for v in vehicles if v["status"] != "retired"]

    # --- Immatriculations en double ---
    groups = defaultdict(list)
    for v in vehicles:
        groups[_norm_plate(v["plate"])].append(v)
    for vs in groups.values():
        if len(vs) > 1:
            vs = sorted(vs, key=lambda v: v["registered_at"] or date.min)
            for dup in vs[1:]:
                out.append(_a("duplicate_plate", "vehicle", dup["id"], plate=dup["plate"],
                              plates=[v["plate"] for v in vs], other_ids=[str(v["id"]) for v in vs if v is not dup]))

    # --- Propriétaires saisis deux fois ---
    owners = q("""SELECT o.id, o.full_name, o.cin, o.phone,
                         (SELECT count(*) FROM vehicle_ownership_history h WHERE h.owner_id = o.id AND h.ended_at IS NULL) AS n
                  FROM owners o WHERE o.phone IS NOT NULL""")
    by_phone = defaultdict(list)
    for o in owners:
        by_phone[re.sub(r"\D", "", o["phone"])].append(o)
    for group in by_phone.values():
        for i in range(len(group)):
            for j in range(i + 1, len(group)):
                a, b = group[i], group[j]
                sim = SequenceMatcher(None, _norm_name(a["full_name"]), _norm_name(b["full_name"])).ratio()
                if sim >= 0.8:
                    dup = b if (b["cin"] is None or (a["cin"] is not None and b["n"] <= a["n"])) else a
                    keep = a if dup is b else b
                    out.append(_a("duplicate_owner", "owner", dup["id"], name=dup["full_name"],
                                  names=[keep["full_name"], dup["full_name"]], phone=dup["phone"],
                                  cins=[keep["cin"], dup["cin"]], similarity=round(sim, 2), other_id=str(keep["id"])))

    # --- Conducteurs ---
    assign = q("""SELECT a.vehicle_id, a.driver_id, d.full_name FROM driver_assignments a
                  JOIN drivers d ON d.id = a.driver_id WHERE a.ended_at IS NULL""")
    per_driver = defaultdict(list)
    driver_of = {}
    for r in assign:
        per_driver[r["driver_id"]].append(r)
        driver_of[r["vehicle_id"]] = r["driver_id"]
    for did, rows in per_driver.items():
        if len(rows) > 1:
            out.append(_a("driver_multiple_vehicles", "driver", did, name=rows[0]["full_name"],
                          plates=[by_id[r["vehicle_id"]]["plate"] for r in rows if r["vehicle_id"] in by_id]))
    for v in active:
        if v["id"] not in driver_of:
            out.append(_a("vehicle_without_driver", "vehicle", v["id"], plate=v["plate"], zone=v["zone"]))

    # --- Documents (dernier document de chaque type) ---
    docs = q("""SELECT DISTINCT ON (vehicle_id, doc_type) vehicle_id, doc_type, expires_at, paid
                FROM documents WHERE vehicle_id IS NOT NULL
                ORDER BY vehicle_id, doc_type, expires_at DESC NULLS LAST""")
    latest = {(d["vehicle_id"], d["doc_type"]): d for d in docs}
    certs = {d["driver_id"]: d for d in q("""SELECT DISTINCT ON (driver_id) driver_id, expires_at FROM documents
                                             WHERE doc_type = 'capacity_certificate'
                                             ORDER BY driver_id, expires_at DESC NULLS LAST""")}
    for v in active:
        auth = latest.get((v["id"], "authorization"))
        if auth is None or (auth["expires_at"] and auth["expires_at"] < today):
            out.append(_a("no_valid_authorization", "vehicle", v["id"], plate=v["plate"], zone=v["zone"],
                          reason="absente" if auth is None else f"expirée le {auth['expires_at']:%d/%m/%Y}"))
        pat = latest.get((v["id"], "patent"))
        if pat is None or (pat["expires_at"] and pat["expires_at"] < today) or not pat["paid"]:
            reason = ("absente" if pat is None else "impayée" if not pat["paid"]
                      else f"expirée le {pat['expires_at']:%d/%m/%Y}")
            out.append(_a("patent_issue", "vehicle", v["id"], plate=v["plate"], zone=v["zone"], reason=reason))
        did = driver_of.get(v["id"])
        if did is not None:
            c = certs.get(did)
            if c is None or (c["expires_at"] and c["expires_at"] < today):
                out.append(_a("certificate_expired", "vehicle", v["id"], plate=v["plate"], zone=v["zone"],
                              reason="absent" if c is None else f"expiré le {c['expires_at']:%d/%m/%Y}"))

    # --- Données contradictoires ---
    for v in vehicles:
        if v["registered_at"] and v["registered_at"] > today:
            out.append(_a("registration_in_future", "vehicle", v["id"], plate=v["plate"],
                          registered_at=v["registered_at"].isoformat()))

    # --- Positions GPS ---
    env = db.execute(text("""SELECT min(ST_X(center)), max(ST_X(center)), min(ST_Y(center)), max(ST_Y(center))
                             FROM zones WHERE center IS NOT NULL""")).one()
    has_env = env[0] is not None
    pos = q("""SELECT DISTINCT ON (vehicle_id) vehicle_id, ST_X(geom) AS lon, ST_Y(geom) AS lat, speed_kmh, recorded_at
               FROM gps_positions ORDER BY vehicle_id, recorded_at DESC""")
    for p in pos:
        v = by_id.get(p["vehicle_id"])
        if v is None:
            continue
        if v["status"] == "retired" and p["recorded_at"] > now - timedelta(hours=24):
            out.append(_a("retired_but_moving", "vehicle", v["id"], plate=v["plate"],
                          last_seen=p["recorded_at"].isoformat(), speed_kmh=p["speed_kmh"]))
        if has_env and not (env[0] - CITY_PAD <= p["lon"] <= env[1] + CITY_PAD
                            and env[2] - CITY_PAD <= p["lat"] <= env[3] + CITY_PAD):
            out.append(_a("gps_out_of_area", "vehicle", v["id"], plate=v["plate"],
                          lat=round(p["lat"], 5), lon=round(p["lon"], 5)))
        limit = 60 if v["vehicle_type"] == "cyclo_pousse" else 90
        if p["speed_kmh"] is not None and p["speed_kmh"] > limit:
            out.append(_a("gps_speed_impossible", "vehicle", v["id"], plate=v["plate"],
                          speed_kmh=p["speed_kmh"], limit_kmh=limit))

    out += _series(db, q, active)
    return out


def _series(db: Session, q, active: list) -> list[dict]:
    out: list[dict] = []
    rows = q("""SELECT f.zone_id, z.name AS zone, f.vehicle_type, f.month, f.active_count, f.new_registrations,
                       f.retired_count, f.authorizations_issued, f.authorizations_expired, f.authorization_requests
                FROM fleet_monthly f JOIN zones z ON z.id = f.zone_id ORDER BY f.zone_id, f.vehicle_type, f.month""")
    if not rows:
        return out
    series = defaultdict(list)
    for r in rows:
        series[(r["zone_id"], r["vehicle_type"])].append(r)

    # Registre ≠ recensement du dernier mois
    last_month = max(r["month"] for r in rows)
    reg = defaultdict(int)
    for v in active:
        reg[(v["zone_id"], v["vehicle_type"])] += 1
    # Registre de démonstration : répartition attendue du recensement sur REGISTRY_SIZE véhicules
    census_now = {k: next((r for r in reversed(s) if r["month"] == last_month), None) for k, s in series.items()}
    expected_all = allocate({k: c["active_count"] for k, c in census_now.items() if c}, get_settings().registry_size)
    for (zid, vtype), census in census_now.items():
        if census is None:
            continue
        expected = expected_all[(zid, vtype)]
        if reg[(zid, vtype)] != expected:
            out.append(_a("registry_vs_census", "zone", zid, zone=census["zone"], vehicle_type=vtype,
                          registry=reg[(zid, vtype)], census=expected, month=last_month.isoformat(),
                          gap=reg[(zid, vtype)] - expected))

    feats, refs = [], []
    for (zid, vtype), s in series.items():
        counts = np.array([r["active_count"] for r in s], dtype=float)
        diffs = np.diff(counts)
        med = np.median(diffs)
        mad = 1.4826 * np.median(np.abs(diffs - med)) or 1.0
        for k, r in enumerate(s):
            if k + 1 < len(s):
                expected = r["new_registrations"] - r["retired_count"]
                actual = s[k + 1]["active_count"] - r["active_count"]
                if actual != expected:
                    out.append(_a("series_flow_inconsistent", "zone", zid, zone=r["zone"], vehicle_type=vtype,
                                  month=r["month"].isoformat(), expected=int(expected), actual=int(actual)))
            if k > 0:
                d = diffs[k - 1]
                if abs(d - med) / mad > 5 and abs(d) >= 8:
                    out.append(_a("series_jump", "zone", zid, zone=r["zone"], vehicle_type=vtype,
                                  month=r["month"].isoformat(), change=int(d),
                                  robust_score=round(float(abs(d - med) / mad), 1)))
                feats.append([d / max(counts[k - 1], 1), r["new_registrations"], r["retired_count"],
                              r["authorizations_issued"], r["authorizations_expired"], r["authorization_requests"]])
                refs.append(r)

    # Isolation Forest : complément statistique, sur des grandeurs comparables entre fokontany
    try:
        from sklearn.ensemble import IsolationForest
    except ImportError:  # pragma: no cover
        return out
    X = np.array(feats)
    if len(X) >= 50:
        Xs = (X - X.mean(axis=0)) / (X.std(axis=0) + 1e-9)
        model = IsolationForest(n_estimators=200, contamination=0.005, random_state=501).fit(Xs)
        names = ["variation relative", "nouvelles immatriculations", "retraits", "autorisations délivrées",
                 "autorisations expirées", "demandes d'autorisation"]
        for i in np.where(model.predict(Xs) == -1)[0]:
            r = refs[i]
            main = int(np.argmax(np.abs(Xs[i])))
            out.append(_a("series_outlier", "zone", r["zone_id"], zone=r["zone"], vehicle_type=r["vehicle_type"],
                          month=r["month"].isoformat(), main_factor=names[main],
                          main_value=float(X[i, main]) if main else round(float(X[i, 0]) * 100, 1),
                          score=round(float(-model.score_samples(Xs[i:i + 1])[0]), 3)))
    return out
