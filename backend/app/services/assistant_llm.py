"""Assistant LLM (OpenAI) avec appels de fonctions sur la liste blanche de assistant_tools.

Déroulé : question + historique court -> le modèle choisit des fonctions -> la plateforme les exécute
-> le modèle rédige la réponse au format JSON {reply, voice_mg, facts, links, suggestions}.
En cas d'absence de clé, d'erreur réseau ou de réponse illisible : None, et la route repasse sur les règles.
"""
import json
import logging
import re
import time

import httpx
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.services.assistant_tools import TOOLS, call_tool
from app.services.mg_text import clean_display

log = logging.getLogger("assistant.llm")

MAX_ROUNDS = 5
ALLOWED_LINKS = ("/registre", "/carte", "/controles", "/analyses", "/tableau-de-bord")

SYSTEM = """Tu es l'assistant de Smart Mobility 501, la plateforme de la Commune urbaine de Toamasina pour le registre
et le contrôle des bajaja (tricycles motorisés) et des cyclo-pousse. Ton interlocuteur est un agent de l'administration.

# Méthode
1. Pour toute question chiffrée, appelle d'abord la fonction adaptée. Plusieurs fonctions si nécessaire.
2. Chaque chiffre, nom, plaque ou quartier cité doit venir d'un résultat de fonction de cette conversation.
   Jamais de chiffre inventé, estimé ou arrondi au hasard. Si aucune fonction ne couvre la question, dis-le en une phrase
   et indique la page de la plateforme où chercher.
3. Si la question est ambiguë (quel quartier, quel horizon), choisis l'interprétation la plus courante et dis-la.
4. Données de démonstration synthétiques : ne les présente jamais comme la réalité. Le registre est un échantillon ;
   le recensement mensuel (prévision, simulateur) est la série complète. Précise la source si les deux sont cités.
5. Ne donne aucune donnée personnelle au-delà du nom (ni téléphone, ni adresse).

# Style
- Réponse directe : la première phrase donne le résultat demandé, avec le chiffre clé.
- 1 à 3 phrases courtes. Pas d'introduction (« Selon les données... », « Bien sûr »), pas de conclusion, pas de répétition
  de la question, pas d'emoji, pas de markdown, pas de liste dans le texte.
- Ton administratif, clair, neutre.

# Langue
- Réponds dans la langue de la question : français ou malagasy.
- En malagasy : malagasy ofisialy (teny malagasy iombonana), correct et soigné, compréhensible partout à Madagascar.
  Pas de dialecte, pas de mélange avec le français quand un terme malagasy existe.
  Aucun mot français dans une phrase malagasy, même entre parenthèses : la voix malagasy ne sait pas le lire.
  Vocabulaire imposé : bajaja (jamais tuk-tuk, tricycle ni taxi-moto), posy-posy (cyclo-pousse), fiara (véhicule),
  mpitondra fiara (conducteur), tompon'ny fiara (propriétaire), ara-dalàna (conforme), tsy ara-dalàna (non conforme),
  antontan-taratasy (documents), fahazoan-dàlana (autorisation), patanty (patente), fanaraha-maso (contrôle),
  fandikan-dalàna (infraction), tatitra (signalement), rejisitra (registre), faritra (quartier), vinavina (prévision),
  volana (mois), fokontany.
  Noms de lieux : garde le nom malagasy, traduis les mots français (Nord = avaratra, Sud = atsimo, Est = atsinanana,
  Ouest = andrefana, II = faharoa) : « Ankirihiry Sud » devient « Ankirihiry atsimo ».
- En français : dis aussi bajaja et cyclo-pousse (jamais tuk-tuk ni tricycle).

# Plateforme (pour orienter l'utilisateur)
Carte 3D (/carte) ; Registre (/registre) avec propriétaires (/registre/proprietaires), conducteurs (/registre/conducteurs)
et fiches véhicules ; Contrôles et signalements (/controles) ; Analyses (/analyses?onglet=decision | anomalies | prevision | hausse | simulateur) ;
Tableau de bord (/tableau-de-bord, statistiques) ; Assistant (/assistant, cette discussion). Applications mobiles : agent (scan du QR, contrôle, signalement) et propriétaire
(ses véhicules, alertes d'expiration).
Conforme = autorisation, patente et certificat de capacité du conducteur valides, et un conducteur associé.
« Expire » = un document arrive à échéance sous 30 jours.

# Format de sortie
Uniquement un objet JSON, sans texte autour. Valeurs en texte brut : jamais de **, de #, de puces ni de retour à la ligne.
{"reply": "réponse dans la langue de la question",
 "voice_mg": "même contenu en malagasy ofisialy, 1 à 2 phrases, 300 caractères au plus, sans sigle, sans parenthèse,
             sans aucun mot français ;
             si la réponse est déjà en malagasy, reprends-la",
 "facts": [{"label": "libellé court", "value": "valeur", "tone": "ok" | "warn" | "bad" | null}],
 "links": [{"label": "libellé court", "to": "/chemin"}],
 "suggestions": ["question de suivi courte", "question de suivi courte"]}
facts : 0 à 4 chiffres clés issus des fonctions. links : 0 à 2 chemins de la plateforme. suggestions : 2 ou 3,
dans la langue de la question. Libellés dans la langue de la question."""

MG_MARKERS = {"inona", "firy", "ohatrinona", "aiza", "iza", "ahoana", "rahoviana", "nahoana", "misy", "tsy", "ve",
              "ny", "ao", "amin", "aho", "ianao", "azafady", "tompoko", "manao", "fiara", "izay", "mba", "ireo", "eto",
              "toe-javatra", "volana", "isan-jato", "mpitondra", "tompony", "ara-dalana", "hoe", "dia", "sy", "ary"}


def language(text: str) -> str:
    words = set(re.findall(r"[a-zà-ÿ'-]+", text.lower().replace("'", " ")))
    return "mg" if len(words & MG_MARKERS) >= 2 else "fr"


def enabled() -> bool:
    s = get_settings()
    return s.llm_provider == "openai" and bool(s.llm_api_key)


class LLMError(Exception):
    pass


def _models() -> list[str]:
    s = get_settings()
    first = s.llm_model or "gpt-4.1-mini"
    extra = [m.strip() for m in s.llm_fallback_models.split(",") if m.strip() and m.strip() != first]
    return [first, *extra]


def _post(payload: dict) -> dict:
    """Appel au fournisseur. Quota dépassé (429) ou surcharge (5xx) : courte attente, puis modèle de secours."""
    s = get_settings()
    url = f"{(s.llm_base_url or 'https://api.openai.com/v1').rstrip('/')}/chat/completions"
    last = ""
    for model in _models():
        for attempt in range(2):
            r = httpx.post(url, headers={"Authorization": f"Bearer {s.llm_api_key}"},
                           json={**payload, "model": model}, timeout=40)
            if r.status_code == 200:
                return r.json()
            try:
                msg = r.json()
                msg = (msg[0] if isinstance(msg, list) else msg).get("error", {}).get("message", "")
            except (ValueError, AttributeError, IndexError):
                msg = r.text
            last = f"{model} -> {r.status_code} {str(msg)[:160]}"
            log.warning("assistant llm : %s", last)
            if r.status_code == 429 or r.status_code >= 500:
                if attempt == 0:
                    wait = min(float(r.headers.get("retry-after", "2") or 2), 5)
                    time.sleep(wait)
                    continue
                break  # quota toujours atteint : modèle suivant
            raise LLMError(last)  # 400, 401, 404 : inutile de réessayer
    raise LLMError(last)


def _json(content: str | None) -> dict:
    """Certains modèles entourent le JSON de ```json ... ``` ou de texte : on extrait l'objet."""
    text = (content or "").strip()
    try:
        return json.loads(text)
    except json.JSONDecodeError:
        m = re.search(r"\{.*\}", text, re.S)
        return json.loads(m.group()) if m else {"reply": text}


def _clean(out: dict) -> dict | None:
    """Valide la sortie du modèle et la remet en texte brut (sans markdown, sans mots français en malagasy)."""
    raw = str(out.get("reply") or "").strip()
    if not raw:
        return None
    mg = language(raw) == "mg"

    def txt(v, n: int) -> str:
        return clean_display(str(v or ""), mg)[:n]

    facts = [{"label": txt(f.get("label"), 40), "value": txt(f.get("value"), 30),
              "tone": f.get("tone") if f.get("tone") in ("ok", "warn", "bad") else None}
             for f in (out.get("facts") or [])[:4] if isinstance(f, dict) and f.get("label")]
    links = [{"label": txt(l.get("label"), 40), "to": str(l["to"])}
             for l in (out.get("links") or [])[:2]
             if isinstance(l, dict) and str(l.get("to", "")).startswith(ALLOWED_LINKS)]
    voice = out.get("voice_mg") or out.get("voice") or out.get("voiceMg") or ""
    voice = clean_display(str(voice), True)[:600] or None
    return {"reply": txt(raw, 1500), "voice_mg": voice, "facts": facts, "links": links,
            "suggestions": [txt(x, 90) for x in (out.get("suggestions") or [])[:3] if x]}


def ask(db: Session, message: str, history: list[dict]) -> dict | None:
    s = get_settings()
    msgs: list[dict] = [{"role": "system", "content": SYSTEM}]
    for h in history[-6:]:
        if h.get("role") in ("user", "assistant") and h.get("text"):
            msgs.append({"role": h["role"], "content": str(h["text"])[:800]})
    msgs.append({"role": "system", "content": "Langue de la question : " + (
        "malagasy. Réponds en malagasy ofisialy (reply, facts, suggestions)." if language(message) == "mg"
        else "français. Réponds en français ; voice_mg en malagasy ofisialy.")})
    msgs.append({"role": "user", "content": message})
    t0 = time.time()
    try:
        for _ in range(MAX_ROUNDS):
            res = _post({"messages": msgs, "tools": TOOLS,
                         "tool_choice": "auto", "temperature": 0.1,
                         "response_format": {"type": "json_object"}})
            choice = res["choices"][0]["message"]
            calls = choice.get("tool_calls") or []
            if not calls:
                out = _clean(_json(choice.get("content")))
                if out and not out["voice_mg"] and language(out["reply"]) == "mg":
                    out["voice_mg"] = out["reply"][:600]  # réponse déjà en malagasy : la voix la lit telle quelle
                log.info("assistant llm ok en %.1fs, voix=%s", time.time() - t0, bool(out and out["voice_mg"]))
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
    except LLMError as exc:
        log.warning("assistant llm indisponible : %s", exc)
    except (httpx.HTTPError, KeyError, ValueError, TypeError) as exc:
        log.warning("assistant llm indisponible : %s", type(exc).__name__)
    return None
