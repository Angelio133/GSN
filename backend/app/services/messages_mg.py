"""Textes des notifications aux propriétaires, en malagasy ofisialy.

Phrases courtes et sans sigle : elles sont aussi lisibles par la synthèse vocale malagasy.
"""
from datetime import datetime, timedelta, timezone

MADAGASCAR = timezone(timedelta(hours=3))

DOC_MG = {
    "authorization": "Fahazoan-dàlana hiasa",
    "patent": "Patanty",
    "capacity_certificate": "Fanamarinana fahaizana mitondra",
}

CATEGORY_MG = {
    "accident": "loza",
    "infraction": "fandikan-dalàna",
    "route_degradee": "lalana simba",
    "embouteillage": "fitohanan'ny fiara",
    "inondation": "tondra-drano",
    "eclairage": "tsy fisian'ny jiro",
    "stationnement": "fijanonana mampidi-doza",
    "agression": "herisetra na halatra",
    "autre": "olana hafa",
}
KIND_MG = {"accident": "loza", "offense": "fandikan-dalàna", "anomaly": "tsy fetezana"}


def _when(dt: datetime) -> str:
    local = dt.astimezone(MADAGASCAR)
    return f"ny {local:%d/%m/%Y} tamin'ny {local:%H:%M}"


def inspection(plate: str, result: str, notes: str | None, at: datetime) -> tuple[str, str]:
    reason = f" Antony : {notes.strip()}." if notes and notes.strip() else ""
    if result == "ok":
        return (f"Fanaraha-maso : ara-dalàna · {plate}",
                f"Nojerena teny an-dalana {_when(at)} ny fiaranao {plate}. Ara-dalàna ny zava-drehetra.")
    if result == "warning":
        return (f"Fampitandremana · {plate}",
                f"Nahazo fampitandremana ny fiaranao {plate} nandritra ny fanaraha-maso {_when(at)}.{reason}"
                " Ahitsio haingana mba tsy hisy sazy.")
    return (f"Fandikan-dalàna · {plate}",
            f"Voamarika fa nandika lalàna ny fiaranao {plate} nandritra ny fanaraha-maso {_when(at)}.{reason}"
            " Mankanesa any amin'ny Kaominina.")


def incident(plate: str, kind: str, details: dict | None, at: datetime) -> tuple[str, str]:
    cat = (details or {}).get("category")
    what = CATEGORY_MG.get(cat or "", KIND_MG.get(kind, "olana"))
    place = (details or {}).get("place")
    where = f" tao {place.strip()}" if place and place.strip() else ""
    if cat == "accident" or kind == "accident":
        injured = (details or {}).get("injured")
        hurt = " Nisy naratra." if injured is True else ""
        return (f"Loza · {plate}",
                f"Voarakitra fa nisy loza nahakasika ny fiaranao {plate} {_when(at)}{where}.{hurt}"
                " Antsoy ny mpitondra fiara ary mitandrema.")
    return (f"Tatitra momba ny fiaranao · {plate}",
            f"Nisy tatitra nataon'ny mpanara-maso momba ny fiaranao {plate} {_when(at)}{where} : {what}."
            " Mitandrema ary ampahafantaro ny mpitondra fiara.")


def document(kind: str, doc_type: str, plate: str, when: str | None) -> tuple[str, str] | None:
    label = DOC_MG.get(doc_type, "Antontan-taratasy")
    return {
        "unpaid": (f"{label} tsy voaloa · {plate}", "Tsy mbola voarakitry ny Kaominina ny fandoavana."),
        "expired": (f"{label} lany daty · {plate}", f"Lany daty nanomboka ny {when}. Havaozy any amin'ny Kaominina."),
        "expiring": (f"{label} · {plate}", f"Ho lany daty ny {when}. Havaozy alohan'izay."),
        "missing": (f"{label} tsy misy · {plate}", "Tsy misy antontan-taratasy voarakitra ao amin'ny Kaominina."),
        "no_driver": (f"Tsy misy mpitondra · {plate}",
                      "Ampidiro ao amin'ny fampiharana ny mpitondra fiara manana fanamarinana avy amin'ny Kaominina."),
    }.get(kind)


def driver_changed(plate: str, name: str | None) -> tuple[str, str]:
    if name:
        return (f"Mpitondra vaovao · {plate}", f"{name} no mpitondra ny fiaranao {plate} manomboka izao.")
    return (f"Tsy misy mpitondra · {plate}", f"Nesorina ny mpitondra ny fiaranao {plate}.")
