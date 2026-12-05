"""Assistant LLM (OpenAI) avec appels de fonctions sur la liste blanche de assistant_tools.

Déroulé : question + historique court -> le modèle choisit des fonctions -> la plateforme les exécute
-> le modèle rédige la réponse au format JSON {reply, voice_mg, facts, links, suggestions}.
En cas d'absence de clé, d'erreur réseau ou de réponse illisible : None, et la route repasse sur les règles.
"""
import json
import logging
import time

import httpx
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.services.assistant_tools import TOOLS, call_tool

log = logging.getLogger("assistant.llm")

MAX_ROUNDS = 5
ALLOWED_LINKS = ("/registre", "/carte", "/controles", "/analyses", "/tableau-de-bord")

SYSTEM = """Tu es l'assistant de Smart Mobility 501, plateforme de la Commune urbaine de Toamasina (Madagascar)
pour la gouvernance des bajaja (tricycles motorisés) et des cyclo-pousse. Tu parles à un agent de l'administration.

Plateforme (pages web de l'administration) :
- Accueil ; Carte 3D (/carte) : véhicules simulés en circulation sur les rues de Toamasina, quartiers ;
- Registre (/registre) : véhicules, propriétaires (/registre/proprietaires), conducteurs (/registre/conducteurs),
  fiche véhicule avec documents (autorisation, patente, certificat de capacité) et QR code ;
- Contrôles (/controles) : contrôles des agents sur le terrain (application mobile, scan du QR) et signalements ;
- Analyses (/analyses) : onglets anomalies et doublons (?onglet=anomalies), prévision à 1, 3, 6 et 12 mois
  (?onglet=prevision, modèle Ridge de l'équipe data), simulateur de régulation (?onglet=simulateur) ;
- Tableau de bord (/tableau-de-bord) : statistiques et assistant.
Mobile : application agent (contrôle, signalement) et application propriétaire (ses véhicules, notifications).
Conformité : un véhicule est conforme si autorisation, patente et certificat de capacité du conducteur sont valides
et qu'un conducteur est associé ; « expire » = un document arrive à échéance sous 30 jours.

Règles strictes :
1. Tout chiffre vient d'une fonction appelée dans cette conversation. N'invente jamais un chiffre, un nom ou une plaque.
   Si aucune fonction ne couvre la question, dis-le simplement.
2. Les données sont synthétiques (démonstration) ; le registre est un échantillon, le recensement mensuel est la série
   complète : ne les confonds pas et précise la source quand les deux diffèrent.
3. Réponds dans la langue de la question (français ou malagasy). Phrases courtes, ton administratif, sans emoji,
   sans markdown.
4. Ne divulgue pas de numéro de téléphone ni de donnée personnelle au-delà du nom.

Réponse finale : UNIQUEMENT un objet JSON :
{"reply": "réponse dans la langue de la question (2 à 4 phrases)",
 "voice_mg": "la même réponse en malagasy courant, 1 à 3 phrases, nombres écrits en chiffres, sans sigle ni abréviation,
             sans symbole, au plus 400 caractères",
 "facts": [{"label": "...", "value": "...", "tone": "ok|warn|bad|null"}],   (0 à 4 chiffres clés)
 "links": [{"label": "...", "to": "/chemin"}],                               (0 à 2, chemins renvoyés par les fonctions)
 "suggestions": ["question de suivi", "..."]}                                (2 ou 3, dans la langue de la question)"""


def enabled() -> bool:
    s = get_settings()
    return s.llm_provider == "openai" and bool(s.llm_api_key)


def _post(payload: dict) -> dict:
    s = get_settings()
    r = httpx.post(f"{(s.llm_base_url or 'https://api.openai.com/v1').rstrip('/')}/chat/completions",
                   headers={"Authorization": f"Bearer {s.llm_api_key}"}, json=payload, timeout=40)
    r.raise_for_status()
    return r.json()


def _clean(out: dict) -> dict | None:
    reply = str(out.get("reply") or "").strip()
    if not reply:
        return None
    facts = [{"label": str(f.get("label", ""))[:40], "value": str(f.get("value", ""))[:30],
              "tone": f.get("tone") if f.get("tone") in ("ok", "warn", "bad") else None}
             for f in (out.get("facts") or [])[:4] if isinstance(f, dict) and f.get("label")]
    links = [{"label": str(l.get("label", ""))[:40], "to": str(l["to"])}
             for l in (out.get("links") or [])[:2]
             if isinstance(l, dict) and str(l.get("to", "")).startswith(ALLOWED_LINKS)]
    voice = str(out.get("voice_mg") or "").strip()[:600] or None
    return {"reply": reply[:1500], "voice_mg": voice, "facts": facts, "links": links,
            "suggestions": [str(x)[:90] for x in (out.get("suggestions") or [])[:3]]}


def ask(db: Session, message: str, history: list[dict]) -> dict | None:
    s = get_settings()
    msgs: list[dict] = [{"role": "system", "content": SYSTEM}]
    for h in history[-6:]:
        if h.get("role") in ("user", "assistant") and h.get("text"):
            msgs.append({"role": h["role"], "content": str(h["text"])[:800]})
    msgs.append({"role": "user", "content": message})
    t0 = time.time()
    try:
        for _ in range(MAX_ROUNDS):
            res = _post({"model": s.llm_model or "gpt-4.1-mini", "messages": msgs, "tools": TOOLS,
                         "tool_choice": "auto", "temperature": 0.2,
                         "response_format": {"type": "json_object"}})
            choice = res["choices"][0]["message"]
            calls = choice.get("tool_calls") or []
            if not calls:
                out = _clean(json.loads(choice.get("content") or "{}"))
                log.info("assistant llm ok en %.1fs", time.time() - t0)
                return out
            msgs.append({"role": "assistant", "content": choice.get("content"), "tool_calls": calls})
            for c in calls:
                try:
                    args = json.loads(c["function"].get("arguments") or "{}")
                except json.JSONDecodeError:
                    args = {}
                result = call_tool(db, c["function"]["name"], args)
                msgs.append({"role": "tool", "tool_call_id": c["id"],
                             "content": json.dumps(result, ensure_ascii=False, default=str)[:6000]})
        log.warning("assistant llm : trop d'appels de fonctions")
    except (httpx.HTTPError, KeyError, ValueError, json.JSONDecodeError) as exc:
        log.warning("assistant llm indisponible : %s", type(exc).__name__)
    return None
