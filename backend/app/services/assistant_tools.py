"""Fonctions que le LLM a le droit d'appeler (liste blanche).

Règles de sécurité :
- le LLM ne lance jamais de SQL : il choisit une fonction ci-dessous et ses arguments ;
- chaque argument est validé et borné ici, pas dans le modèle ;
- les fonctions sont en lecture seule et renvoient des chiffres calculés sur la base (rien d'inventé) ;
- l'assistant est réservé à l'administration (contrôle fait dans la route).
"""
import re
import unicodedata
from collections import Counter
from datetime import UTC, datetime, timedelta

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.api.v1.analytics import get_forecast, get_zone_growth, simulation_base
from app.api.v1.dashboard import dashboard_data, fleet
from app.models import Anomaly, FleetMonthly, Incident, IncidentStatus, Inspection, Vehicle, Zone
from app.schemas.registry import DOC_LABELS_FR
from app.services.anomalies import RULES
from app.services.registry import vehicle_detail

TYPES = {"bajaja", "cyclo_pousse"}


def norm(s: str) -> str:
    s = unicodedata.normalize("NFD", (s or "").lower())
    return re.sub(r"\s+", " ", "".join(c for c in s if unicodedata.category(c) != "Mn")).strip()


def _plate(raw: str) -> str | None:
    q = norm(raw)
    m = re.search(r"(tmv)\s*-?\s*(\d{4})\s*-?\s*([a-e])|(cp)\s*-?\s*(\d{1,4})", q)
    if not m:
        return None
    return f"TMV {m.group(2)}-{m.group(3).upper()}" if m.group(1) else f"CP {int(m.group(5)):04d}"


def _clamp(v, lo: int, hi: int, default: int) -> int:
    try:
        return max(lo, min(hi, int(v)))
    except (TypeError, ValueError):
        return default


# ---------------------------------------------------------------- fonctions

def vue_ensemble(db: Session) -> dict:
    d = dashboard_data(db)
    return {
        "source": "registre de la plateforme (données synthétiques de démonstration)",
        "vehicules_en_service": d["total"],
        "par_type": d["by_type"],
        "conformite": {"conformes": d["by_compliance"]["compliant"],
                       "document_expire_sous_30_jours": d["by_compliance"]["expiring"],
                       "non_conformes": d["by_compliance"]["non_compliant"]},
        "sans_conducteur": d["without_driver"],
        "documents_qui_expirent_sous_30_jours": {
            "autorisations": d["expiring_docs"]["authorization"],
            "patentes": d["expiring_docs"]["patent"],
            "certificats_de_capacite": d["expiring_docs"]["capacity_certificate"]},
        "patentes_impayees": d["unpaid_patents"],
        "signalements_ouverts": d["incidents_open"],
    }


def fiche_vehicule(db: Session, immatriculation: str) -> dict:
    plate = _plate(immatriculation or "")
    if not plate:
        return {"erreur": "Immatriculation non reconnue. Formats : TMV 1234-A (bajaja) ou CP 0123 (cyclo-pousse)."}
    v = db.scalar(select(Vehicle).where(func.upper(Vehicle.plate) == plate))
    if not v:
        return {"immatriculation": plate, "trouve": False}
    d = vehicle_detail(db, v)
    return {
        "trouve": True,
        "immatriculation": d.plate,
        "type": d.vehicle_type.value,
        "conformite": d.compliance.value,
        "documents": [{"document": DOC_LABELS_FR[i.doc_type], "etat": i.label}
                      for i in d.compliance_detail.items],
        "proprietaire": d.owner.full_name if d.owner else None,
        "conducteur": d.driver.full_name if d.driver else None,
        "quartier": d.zone,
        "lien": f"/registre/vehicules/{d.id}",
    }


def _find_zone(db: Session, nom: str) -> list[Zone]:
    q = norm(nom)
    zones = list(db.scalars(select(Zone)))
    exact = [z for z in zones if norm(z.name) == q]
    if exact:
        return exact
    return [z for z in zones if q and (q in norm(z.name) or q in norm(z.quartier or "") or q in norm(z.arrondissement or ""))]


def situation_quartier(db: Session, nom: str) -> dict:
    zones = _find_zone(db, nom)
    if not zones:
        return {"erreur": f"Aucun fokontany ou quartier ne correspond à « {nom} »."}
    names = {z.name for z in zones}
    items = [i for i in fleet(db) if i.zone in names]
    comp = Counter(i.compliance.value for i in items)
    typ = Counter(i.vehicle_type.value for i in items)
    last = db.scalar(select(func.max(FleetMonthly.month)))
    census = db.execute(select(FleetMonthly.vehicle_type, func.sum(FleetMonthly.active_count))
                        .where(FleetMonthly.month == last, FleetMonthly.zone_id.in_([z.id for z in zones]))
                        .group_by(FleetMonthly.vehicle_type)).all() if last else []
    return {
        "zones": sorted(names)[:15],
        "registre": {"vehicules": len(items), "par_type": dict(typ),
                     "conformes": comp["compliant"], "expire_sous_30_jours": comp["expiring"],
                     "non_conformes": comp["non_compliant"],
                     "sans_conducteur": sum(1 for i in items if i.driver is None)},
        "recensement_mensuel": {"mois": last.isoformat() if last else None,
                                "vehicules_actifs": {t: int(n) for t, n in census}},
        "lien": f"/registre?zone={zones[0].id}" if len(zones) == 1 else "/carte",
    }


def classement_quartiers(db: Session, critere: str = "total", limite: int = 5) -> dict:
    key = {"total": "total", "non_conformes": "non_compliant", "expire": "expiring"}.get(critere, "total")
    rows = sorted(dashboard_data(db)["by_zone"], key=lambda r: r[key], reverse=True)[:_clamp(limite, 1, 15, 5)]
    return {"critere": critere, "classement": [
        {"quartier": r["zone"], "vehicules": r["total"], "non_conformes": r["non_compliant"],
         "expire_sous_30_jours": r["expiring"]} for r in rows]}


def controles(db: Session, jours: int = 7) -> dict:
    jours = _clamp(jours, 1, 90, 7)
    since = datetime.now(UTC) - timedelta(days=jours)
    rows = db.execute(select(Inspection.result, func.count()).where(Inspection.performed_at >= since)
                      .group_by(Inspection.result)).all()
    res = {r.value: n for r, n in rows}
    return {"periode_jours": jours, "total": sum(res.values()), "sans_probleme": res.get("ok", 0),
            "avertissements": res.get("warning", 0), "infractions": res.get("offense", 0), "lien": "/controles"}


def signalements(db: Session) -> dict:
    rows = db.execute(select(Incident, Vehicle.plate).outerjoin(Vehicle, Vehicle.id == Incident.vehicle_id)
                      .where(Incident.status != IncidentStatus.closed)
                      .order_by(Incident.created_at.desc()).limit(5)).all()
    total = db.scalar(select(func.count()).select_from(Incident).where(Incident.status != IncidentStatus.closed)) or 0
    return {"ouverts": total, "plus_recents": [
        {"type": i.kind.value, "statut": i.status.value, "vehicule": p,
         "description": (i.description or "")[:160], "date": i.created_at.date().isoformat()} for i, p in rows],
        "lien": "/controles"}


def anomalies(db: Session) -> dict:
    rows = db.execute(select(Anomaly.rule, func.count()).where(Anomaly.resolved_at.is_(None))
                      .group_by(Anomaly.rule)).all()
    if not rows:
        return {"analyse_lancee": False,
                "conseil": "Ouvrir Analyses > Anomalies puis cliquer sur « Lancer l'analyse »."}
    return {"analyse_lancee": True, "ouvertes": sum(n for _, n in rows), "par_regle": [
        {"regle": RULES.get(r, {}).get("label", r), "gravite": RULES.get(r, {}).get("severity"), "nombre": n}
        for r, n in sorted(rows, key=lambda kv: -kv[1])], "lien": "/analyses?onglet=anomalies"}


def _in_zone(row: dict, zone: str) -> bool:
    q = norm(zone)
    return not q or q in {norm(row.get("fokontany", "")), norm(row.get("quartier", "")), norm(row.get("arrondissement", ""))}


def prevision(db: Session, horizon: int = 12, type: str | None = None, zone: str | None = None) -> dict:
    h = min((1, 3, 6, 12), key=lambda x: abs(x - _clamp(horizon, 1, 12, 12)))
    data = get_forecast(db=db, _=None)
    if not data.get("available"):
        return {"erreur": "Aucune série mensuelle importée."}
    types = {type} if type in TYPES else TYPES
    months = sorted({r["month"] for r in data["forecast"]})
    target = months[h - 1]
    cur = sum(r["count"] for r in data["current"] if r["type"] in types and _in_zone(r, zone or ""))
    fc = [r for r in data["forecast"] if r["month"] == target and r["type"] in types and _in_zone(r, zone or "")]
    if not fc:
        return {"erreur": f"Zone « {zone} » inconnue dans la série."}
    return {
        "modele": data["model"], "precision_test": data["metrics"],
        "dernier_mois_observe": data["last_month"], "mois_prevu": target, "horizon_mois": h,
        "types": sorted(types), "zone": zone or "toute la ville",
        "parc_actuel": cur, "prevision": round(sum(r["pred"] for r in fc)),
        "intervalle_80_pct": [round(sum(r["low"] for r in fc)), round(sum(r["high"] for r in fc))],
        "note": "Recensement synthétique ; l'intervalle est approximatif.",
        "lien": "/analyses?onglet=prevision",
    }


def hausse_zones(db: Session, horizon: int = 3, type: str | None = None, sens: str = "hausse", limite: int = 5) -> dict:
    """Fokontany où le parc devrait le plus monter (ou baisser), selon la forêt aléatoire."""
    h = min((1, 3, 6), key=lambda x: abs(x - _clamp(horizon, 1, 6, 3)))
    data = get_zone_growth(db=db, _=None)
    if not data.get("available"):
        return {"erreur": "Aucune série mensuelle importée."}
    hz = data["horizons"][str(h)]
    agg: dict[str, dict] = {}
    for z in hz["zones"]:
        if type in TYPES and z["type"] != type:
            continue
        a = agg.setdefault(z["fokontany"], {"fokontany": z["fokontany"], "quartier": z["quartier"], "actuel": 0, "prevu": 0.0})
        a["actuel"] += z["current"]
        a["prevu"] += z["pred"]
    rows = [{**a, "prevu": round(a["prevu"]), "variation_pct": round((a["prevu"] / a["actuel"] - 1) * 100, 1) if a["actuel"] else 0}
            for a in agg.values()]
    rows.sort(key=lambda r: r["variation_pct"], reverse=(sens != "baisse"))
    th = hz["threshold_pct"]
    return {
        "modele": "forêt aléatoire", "horizon_mois": h, "mois_vise": hz["target_month"], "seuil_pct": th,
        "fiabilite_tendance_pct": hz["metrics"]["trend_accuracy_pct"],
        "nb_hausse": sum(r["variation_pct"] >= th for r in rows), "nb_baisse": sum(r["variation_pct"] <= -th for r in rows),
        "classement": rows[:_clamp(limite, 1, 10, 5)],
        "facteurs_principaux": [i["label"] for i in hz["importances"][:3]],
        "lien": "/analyses?onglet=hausse",
    }


def recommandations(db: Session, limite: int = 5) -> dict:
    """Mesures proposées par l'aide à la décision (profils de zones + règles + simulateur), les plus prioritaires."""
    from app.api.v1.decisions import compute

    data = compute(db)
    if not data.get("available"):
        return {"erreur": "Aucune série mensuelle importée."}
    return {
        "modeles": {"profils": data["model"], "mesures": data["impact_model"]["name"] + " + optimisation",
                    "erreur_test_vehicules": data["impact_model"]["mae"]},
        "profils": [{"profil": p["name"], "fokontany": p["count"], "mesure_type": p["action"]} for p in data["profiles"]],
        "mesures": [{"fokontany": r["fokontany"], "mesure": r["title"], "priorite": r["priority"],
                     "raisons": r["why"], "effet": r["impact"]} for r in data["recommendations"][:_clamp(limite, 1, 10, 5)]],
        "rappel": "Ce sont des propositions : la décision appartient à la Commune.",
        "lien": "/analyses?onglet=decision",
    }


def simulation(db: Session, nouvelles_autorisations: int = 0, gel: bool = False, mois: int = 12,
               type: str | None = None, zone: str | None = None) -> dict:
    """Même règle que le simulateur de l'interface : F(t+1) = F(t) + N − R."""
    extra = _clamp(nouvelles_autorisations, 0, 5000, 0)
    mois = _clamp(mois, 1, 12, 12)
    series = simulation_base(db=db, _=None)["series"]
    types = {type} if type in TYPES else TYPES
    targets = [s for s in series if s["type"] in types and _in_zone(s, zone or "")]
    if not targets:
        return {"erreur": f"Zone « {zone} » inconnue."}
    base = sum(s["current"] or 0 for s in targets) or 1

    def run(add: int, freeze: bool) -> tuple[float, float]:
        tot0 = tot = 0.0
        for s in targets:
            f = float(s["current"] or 0)
            tot0 += f
            share = add * (s["current"] or 0) / base
            for t in range(1, mois + 1):
                f = max(0.0, f + (0 if freeze else s["mean_new"]) + (share if t == 1 else 0) - s["mean_retired"])
            tot += f
        return tot0, tot

    now, ref = run(0, False)
    _, scen = run(extra, gel)
    cap = sum(s["reference_capacity"] or 0 for s in targets if s["type"] in types)
    return {
        "zone": zone or "toute la ville", "types": sorted(types), "mois": mois,
        "parc_actuel": round(now), "sans_mesure": round(ref),
        "scenario": {"nouvelles_autorisations": extra, "gel": gel, "parc_final": round(scen)},
        "capacite_de_reference": cap or None,
        "regle": "F(t+1) = F(t) + nouvelles entrées − retraits (moyennes des 12 derniers mois)",
        "lien": "/analyses?onglet=simulateur",
    }


# ---------------------------------------------------------------- déclaration pour le LLM

def _fn(name: str, desc: str, props: dict | None = None, required: list[str] | None = None) -> dict:
    return {"type": "function", "function": {"name": name, "description": desc, "parameters": {
        "type": "object", "properties": props or {}, "required": required or [], "additionalProperties": False}}}


_TYPE = {"type": "string", "enum": ["bajaja", "cyclo_pousse"], "description": "Type de véhicule ; omis = les deux"}
_ZONE = {"type": "string", "description": "Fokontany, quartier ou arrondissement ; omis = toute la ville"}

TOOLS = [
    _fn("vue_ensemble", "Chiffres globaux du registre : véhicules, types, conformité, documents qui expirent, "
                        "patentes impayées, véhicules sans conducteur, signalements ouverts."),
    _fn("fiche_vehicule", "Fiche d'un véhicule par immatriculation (conformité, documents, propriétaire, conducteur, quartier).",
        {"immatriculation": {"type": "string"}}, ["immatriculation"]),
    _fn("situation_quartier", "Situation d'un fokontany, quartier ou arrondissement (registre et recensement mensuel).",
        {"nom": {"type": "string"}}, ["nom"]),
    _fn("classement_quartiers", "Quartiers classés par nombre de véhicules, de non conformes ou de documents qui expirent.",
        {"critere": {"type": "string", "enum": ["total", "non_conformes", "expire"]},
         "limite": {"type": "integer", "minimum": 1, "maximum": 15}}),
    _fn("controles", "Contrôles des agents sur une période (total, avertissements, infractions).",
        {"jours": {"type": "integer", "minimum": 1, "maximum": 90}}),
    _fn("signalements", "Signalements (anomalies, accidents, infractions) encore ouverts, avec les plus récents."),
    _fn("anomalies", "Anomalies et doublons détectés dans le registre (immatriculations, propriétaires en double, etc.)."),
    _fn("prevision", "Prévision du parc à 1, 3, 6 ou 12 mois (modèle Ridge de l'équipe data), avec intervalle.",
        {"horizon": {"type": "integer", "enum": [1, 3, 6, 12]}, "type": _TYPE, "zone": _ZONE}),
    _fn("hausse_zones", "Fokontany où le parc devrait le plus augmenter (ou baisser) dans 1, 3 ou 6 mois (forêt aléatoire).",
        {"horizon": {"type": "integer", "enum": [1, 3, 6]}, "type": _TYPE,
         "sens": {"type": "string", "enum": ["hausse", "baisse"]}, "limite": {"type": "integer", "minimum": 1, "maximum": 10}}),
    _fn("recommandations", "Mesures recommandées par l'aide à la décision (gel, ouverture d'autorisations, contrôles) "
                           "et profils des fokontany issus du regroupement (k-moyennes).",
        {"limite": {"type": "integer", "minimum": 1, "maximum": 10}}),
    _fn("simulation", "Simule l'effet de nouvelles autorisations ou d'un gel des autorisations sur le parc.",
        {"nouvelles_autorisations": {"type": "integer", "minimum": 0, "maximum": 5000},
         "gel": {"type": "boolean"}, "mois": {"type": "integer", "minimum": 1, "maximum": 12},
         "type": _TYPE, "zone": _ZONE}),
]

FUNCTIONS = {
    "vue_ensemble": vue_ensemble, "fiche_vehicule": fiche_vehicule, "situation_quartier": situation_quartier,
    "classement_quartiers": classement_quartiers, "controles": controles, "signalements": signalements,
    "anomalies": anomalies, "prevision": prevision, "hausse_zones": hausse_zones, "recommandations": recommandations, "simulation": simulation,
}
ALLOWED_ARGS = {name: set(t["function"]["parameters"]["properties"]) for name, t in
                ((t["function"]["name"], t) for t in TOOLS)}


def call_tool(db: Session, name: str, args: dict) -> dict:
    fn = FUNCTIONS.get(name)
    if fn is None:
        return {"erreur": f"Fonction inconnue : {name}"}
    clean = {k: v for k, v in (args or {}).items() if k in ALLOWED_ARGS[name]}
    try:
        return fn(db, **clean)
    except Exception as exc:  # une erreur de fonction ne doit pas casser la conversation
        db.rollback()
        return {"erreur": f"Calcul impossible ({type(exc).__name__})."}
