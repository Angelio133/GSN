"""Assistant conversationnel de l'administration.

Deux moteurs, même contrat de réponse (reply, voice_mg, facts, links, suggestions, engine) :
- « llm » : OpenAI avec appels de fonctions en liste blanche (services/assistant_tools.py) si LLM_PROVIDER=openai ;
- « regles » : intentions par mots-clés, utilisé sans clé ou si le LLM ne répond pas.
La voix : POST /assistant/voice relaie le texte malagasy au service TTS (MMS-TTS-MLG) et renvoie un WAV.
"""
import re
import unicodedata
from datetime import UTC, datetime, timedelta

import httpx
from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import Response
from pydantic import BaseModel, Field
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.api.v1.dashboard import dashboard_data, fleet
from app.core.config import get_settings
from app.core.deps import require_roles
from app.db.session import get_db
from app.models import Anomaly, Incident, IncidentStatus, Inspection, RoleCode, User, Vehicle, Zone
from app.services import assistant_llm
from app.services.mg_text import prepare as prepare_mg
from app.services.anomalies import RULES
from app.schemas.registry import DOC_LABELS_FR
from app.services.registry import vehicle_detail

router = APIRouter(prefix="/assistant", tags=["assistant"])
admin_only = require_roles(RoleCode.admin)

TYPE_FR = {"bajaja": "Bajaja", "cyclo_pousse": "Cyclo-pousse"}
OVERALL_FR = {"compliant": "conforme", "expiring": "conforme, avec un document qui expire bientôt",
              "non_compliant": "non conforme"}
INCIDENT_FR = {"anomaly": "Anomalie", "accident": "Accident", "offense": "Infraction"}
DEFAULT_SUGGESTIONS = [
    "Combien de véhicules sont non conformes ?",
    "Quels documents expirent ce mois-ci ?",
    "Contrôles de la semaine",
    "Situation du quartier Bazar Be",
]


class Turn(BaseModel):
    role: str = Field(pattern="^(user|assistant)$")
    text: str = Field(max_length=2000)


class ChatIn(BaseModel):
    message: str = Field(min_length=1, max_length=500)
    history: list[Turn] = Field(default_factory=list, max_length=12)


class VoiceIn(BaseModel):
    text: str = Field(min_length=1, max_length=1000)


class Fact(BaseModel):
    label: str
    value: str
    tone: str | None = None  # ok | warn | bad


class Link(BaseModel):
    label: str
    to: str


class ChatOut(BaseModel):
    reply: str
    voice_mg: str | None = None  # texte malagasy pour la synthèse vocale
    facts: list[Fact] = []
    links: list[Link] = []
    suggestions: list[str] = []
    engine: str = "regles"


def norm(s: str) -> str:
    s = unicodedata.normalize("NFD", s.lower())
    return "".join(c for c in s if unicodedata.category(c) != "Mn")


def has(q: str, *words: str) -> bool:
    return any(w in q for w in words)


PLATE_RE = re.compile(r"\b(tmv)\s*-?\s*(\d{4})\s*-?\s*([a-e])\b|\b(cp)\s*-?\s*(\d{1,4})\b")


def answer(db: Session, message: str) -> ChatOut:
    q = norm(message)

    # 1. Une immatriculation : fiche du véhicule
    m = PLATE_RE.search(q)
    if m:
        plate = f"TMV {m.group(2)}-{m.group(3).upper()}" if m.group(1) else f"CP {int(m.group(5)):04d}"
        v = db.scalar(select(Vehicle).where(func.upper(Vehicle.plate) == plate))
        if not v:
            return ChatOut(reply=f"Aucun véhicule immatriculé {plate} dans le registre.",
                           links=[Link(label="Rechercher dans le registre", to=f"/registre?q={plate}")],
                           suggestions=DEFAULT_SUGGESTIONS)
        d = vehicle_detail(db, v)
        problems = [f"{DOC_LABELS_FR[i.doc_type]} : {i.label.lower()}"
                    for i in d.compliance_detail.items if i.status.value != "valid"]
        tone = {"compliant": "ok", "expiring": "warn", "non_compliant": "bad"}[d.compliance.value]
        reply = f"{d.plate} ({TYPE_FR[d.vehicle_type.value]}) est {OVERALL_FR[d.compliance.value]}."
        if problems:
            reply += " Points à régulariser : " + " ; ".join(problems) + "."
        return ChatOut(
            reply=reply,
            facts=[Fact(label="Conformité", value=OVERALL_FR[d.compliance.value].split(",")[0].capitalize(), tone=tone),
                   Fact(label="Propriétaire", value=d.owner.full_name if d.owner else "—"),
                   Fact(label="Conducteur", value=d.driver.full_name if d.driver else "Non associé",
                        tone=None if d.driver else "warn"),
                   Fact(label="Quartier", value=d.zone or "—")],
            links=[Link(label="Ouvrir la fiche", to=f"/registre/vehicules/{d.id}")],
            suggestions=["Combien de véhicules sont non conformes ?", "Véhicules sans conducteur"],
        )

    # 2. Un quartier cité
    for z in db.scalars(select(Zone)):
        if re.search(rf"\b{re.escape(norm(z.name))}\b", q):
            items = [i for i in fleet(db) if i.zone == z.name]
            nc = sum(1 for i in items if i.compliance.value == "non_compliant")
            ex = sum(1 for i in items if i.compliance.value == "expiring")
            nd = sum(1 for i in items if i.driver is None)
            return ChatOut(
                reply=f"Quartier {z.name} : {len(items)} véhicules recensés, dont {nc} non conformes "
                      f"et {ex} avec un document qui expire sous 30 jours.",
                facts=[Fact(label="Véhicules", value=str(len(items))),
                       Fact(label="Non conformes", value=str(nc), tone="bad" if nc else "ok"),
                       Fact(label="Expirent sous 30 j", value=str(ex), tone="warn" if ex else None),
                       Fact(label="Sans conducteur", value=str(nd), tone="warn" if nd else None)],
                links=[Link(label=f"Registre de {z.name}", to=f"/registre?zone={z.id}"),
                       Link(label="Voir sur la carte", to="/carte")],
                suggestions=["Quel quartier a le plus de non conformes ?", "Contrôles de la semaine"],
            )

    data = dashboard_data(db)
    c = data["by_compliance"]

    # 3. Documents qui expirent
    if has(q, "expir", "echeance", "renouvel"):
        e = data["expiring_docs"]
        return ChatOut(
            reply=f"{c['expiring']} véhicules ont un document qui expire dans les 30 jours. "
                  f"Côté documents : {e['authorization']} autorisations, {e['patent']} patentes "
                  f"et {e['capacity_certificate']} certificats de capacité arrivent à échéance.",
            facts=[Fact(label="Autorisations", value=str(e["authorization"]), tone="warn"),
                   Fact(label="Patentes", value=str(e["patent"]), tone="warn"),
                   Fact(label="Certificats", value=str(e["capacity_certificate"]), tone="warn"),
                   Fact(label="Patentes impayées", value=str(data["unpaid_patents"]), tone="bad")],
            links=[Link(label="Véhicules concernés", to="/registre?compliance=expiring")],
            suggestions=["Combien de véhicules sont non conformes ?", "Véhicules sans conducteur"],
        )

    # 4. Conformité
    if has(q, "conform", "regle", "irregul", "illegal", "papier", "document"):
        worst = sorted(data["by_zone"], key=lambda r: r["non_compliant"], reverse=True)[:3]
        top = ", ".join(f"{r['zone']} ({r['non_compliant']})" for r in worst if r["non_compliant"])
        return ChatOut(
            reply=f"Sur {data['total']} véhicules, {c['non_compliant']} sont non conformes, "
                  f"{c['expiring']} ont un document qui expire bientôt et {c['compliant']} sont en règle."
                  + (f" Les quartiers les plus touchés : {top}." if top else ""),
            facts=[Fact(label="Conformes", value=str(c["compliant"]), tone="ok"),
                   Fact(label="Expirent sous 30 j", value=str(c["expiring"]), tone="warn"),
                   Fact(label="Non conformes", value=str(c["non_compliant"]), tone="bad")],
            links=[Link(label="Liste des non conformes", to="/registre?compliance=non_compliant")],
            suggestions=["Quels documents expirent ce mois-ci ?", f"Situation du quartier {worst[0]['zone']}" if worst else "Contrôles de la semaine"],
        )

    # 5. Conducteurs
    if has(q, "conducteur", "chauffeur"):
        return ChatOut(
            reply=f"{data['without_driver']} véhicules n'ont aucun conducteur associé : "
                  "ils sont comptés non conformes tant qu'un conducteur titulaire d'un certificat valide n'est pas déclaré.",
            facts=[Fact(label="Sans conducteur", value=str(data["without_driver"]), tone="warn")],
            links=[Link(label="Registre des conducteurs", to="/registre/conducteurs")],
            suggestions=["Combien de véhicules sont non conformes ?"],
        )

    # 6. Contrôles des agents
    if has(q, "controle", "inspection", "infraction", "agent", "verbalis", "amende"):
        since_week = datetime.now(UTC) - timedelta(days=7)
        since_day = datetime.now(UTC) - timedelta(days=1)
        rows = dict(db.execute(select(Inspection.result, func.count())
                               .where(Inspection.performed_at >= since_week)
                               .group_by(Inspection.result)).all())
        last24 = db.scalar(select(func.count()).select_from(Inspection)
                           .where(Inspection.performed_at >= since_day)) or 0
        total = sum(rows.values())
        off = next((n for r, n in rows.items() if r.value == "offense"), 0)
        warn = next((n for r, n in rows.items() if r.value == "warning"), 0)
        return ChatOut(
            reply=f"{total} contrôles enregistrés sur les 7 derniers jours ({last24} sur les dernières 24 h), "
                  f"dont {off} infractions et {warn} avertissements.",
            facts=[Fact(label="Contrôles 7 j", value=str(total)),
                   Fact(label="Infractions", value=str(off), tone="bad" if off else None),
                   Fact(label="Avertissements", value=str(warn), tone="warn" if warn else None),
                   Fact(label="Dernières 24 h", value=str(last24))],
            links=[Link(label="Journal des contrôles", to="/controles")],
            suggestions=["Signalements en cours", "Combien de véhicules sont non conformes ?"],
        )

    # 6 bis. Anomalies et doublons détectés
    if has(q, "doublon", "incoh", "anomal", "erreur", "fraude") and not has(q, "signalement", "incident", "accident"):
        rows = dict(db.execute(select(Anomaly.rule, func.count()).where(Anomaly.resolved_at.is_(None))
                               .group_by(Anomaly.rule)).all())
        if not rows:
            return ChatOut(reply="Aucune analyse d'anomalies n'a encore été lancée. Ouvrez Analyses, onglet Anomalies, "
                                 "puis « Lancer l'analyse ».",
                           links=[Link(label="Ouvrir les anomalies", to="/analyses?onglet=anomalies")])
        high = sum(n for r, n in rows.items() if RULES.get(r, {}).get("severity") == "high")
        top = sorted(rows.items(), key=lambda kv: kv[1], reverse=True)[:4]
        dup = rows.get("duplicate_plate", 0) + rows.get("duplicate_owner", 0)
        return ChatOut(
            reply=f"{sum(rows.values())} anomalies sont ouvertes, dont {high} graves. "
                  f"{dup} doublons ont été repérés (immatriculations ou propriétaires saisis deux fois).",
            facts=[Fact(label=RULES[r]["label"], value=str(n), tone="bad" if RULES[r]["severity"] == "high" else "warn")
                   for r, n in top],
            links=[Link(label="Voir les anomalies", to="/analyses?onglet=anomalies")],
            suggestions=["Combien de véhicules sont non conformes ?", "Véhicules sans conducteur"],
        )

    # 7. Signalements
    if has(q, "signalement", "incident", "accident", "anomalie", "plainte"):
        recent = db.execute(select(Incident, Vehicle.plate)
                            .outerjoin(Vehicle, Vehicle.id == Incident.vehicle_id)
                            .where(Incident.status != IncidentStatus.closed)
                            .order_by(Incident.created_at.desc()).limit(3)).all()
        detail = " ; ".join(f"{INCIDENT_FR[i.kind.value]}{' ' + p if p else ''}" for i, p in recent)
        return ChatOut(
            reply=f"{data['incidents_open']} signalements sont ouverts ou en cours de traitement."
                  + (f" Les plus récents : {detail}." if detail else ""),
            facts=[Fact(label="Signalements ouverts", value=str(data["incidents_open"]),
                        tone="bad" if data["incidents_open"] else "ok")],
            links=[Link(label="Voir les signalements", to="/controles")],
            suggestions=["Contrôles de la semaine"],
        )

    # 8. Quartier le plus chargé
    if has(q, "quartier", "zone", "secteur"):
        top = data["by_zone"][:3]
        return ChatOut(
            reply="Quartiers qui comptent le plus de véhicules : "
                  + ", ".join(f"{r['zone']} ({r['total']}, dont {r['non_compliant']} non conformes)" for r in top) + ".",
            facts=[Fact(label=r["zone"], value=str(r["total"])) for r in top],
            links=[Link(label="Voir sur la carte", to="/carte")],
            suggestions=[f"Situation du quartier {top[0]['zone']}"] if top else DEFAULT_SUGGESTIONS,
        )

    # 9. Taille du parc
    if has(q, "combien", "total", "parc", "vehicule", "bajaj", "pousse", "cyclo", "nombre", "recens"):
        t = data["by_type"]
        return ChatOut(
            reply=f"Le registre compte {data['total']} véhicules en service : "
                  f"{t['bajaja']} bajaja et {t['cyclo_pousse']} cyclo-pousse.",
            facts=[Fact(label="Bajaja", value=str(t["bajaja"])),
                   Fact(label="Cyclo-pousse", value=str(t["cyclo_pousse"])),
                   Fact(label="Non conformes", value=str(c["non_compliant"]), tone="bad")],
            links=[Link(label="Ouvrir le registre", to="/registre")],
            suggestions=["Combien de véhicules sont non conformes ?", "Quel quartier a le plus de véhicules ?"],
        )

    # 10. Salutation, aide ou question non reconnue
    greeting = has(q, "bonjour", "salut", "aide", "que peux", "quoi faire", "help")
    return ChatOut(
        reply=("Bonjour. " if greeting else "Je n'ai pas encore de réponse à cette question. ")
              + "Je peux vous renseigner sur la conformité du parc, les documents qui expirent, un véhicule "
                "(donnez son immatriculation, par exemple TMV 1187-A), un quartier, les contrôles des agents "
                "et les signalements.",
        suggestions=DEFAULT_SUGGESTIONS,
    )


@router.post("/chat", response_model=ChatOut)
def chat(body: ChatIn, db: Session = Depends(get_db), _: User = Depends(admin_only)) -> ChatOut:
    if assistant_llm.enabled():
        out = assistant_llm.ask(db, body.message, [t.model_dump() for t in body.history])
        if out:
            return ChatOut(**out, engine="llm")
    return answer(db, body.message)


@router.get("/status")
def status(_: User = Depends(admin_only)) -> dict:
    s = get_settings()
    return {"engine": "llm" if assistant_llm.enabled() else "regles",
            "voice": s.tts_provider == "http" and bool(s.tts_url)}


@router.post("/voice")
def voice(body: VoiceIn, _: User = Depends(admin_only)) -> Response:
    """Synthèse vocale malagasy. Le texte reste affiché même si ce service échoue."""
    s = get_settings()
    if s.tts_provider != "http" or not s.tts_url:
        raise HTTPException(503, "Synthèse vocale non configurée.")
    try:
        r = httpx.post(f"{s.tts_url.rstrip('/')}/api/tts/generate", json={"text": prepare_mg(body.text)[:2000]}, timeout=90)
    except httpx.HTTPError:
        raise HTTPException(503, "Service vocal injoignable.") from None
    if r.status_code != 200 or not r.headers.get("content-type", "").startswith("audio/"):
        raise HTTPException(502, "Le service vocal n'a pas pu lire ce texte.")
    return Response(r.content, media_type="audio/wav", headers={"Cache-Control": "no-store"})
