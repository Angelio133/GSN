"""Règles de conformité, sans base de données : faciles à tester et à expliquer au jury.

Un véhicule est conforme si :
- son autorisation d'exploitation existe et n'est pas expirée ;
- sa patente existe, n'est pas expirée et est payée ;
- son conducteur actuel a un certificat de capacité non expiré.
« Expire bientôt » = expire dans EXPIRING_SOON_DAYS jours ou moins (30 par défaut).
"""
from dataclasses import dataclass
from datetime import date
from enum import Enum


class DocStatus(str, Enum):
    valid = "valid"
    expiring = "expiring"
    expired = "expired"
    unpaid = "unpaid"
    missing = "missing"
    no_driver = "no_driver"


class Overall(str, Enum):
    compliant = "compliant"          # en règle
    expiring = "expiring"            # en règle mais un document expire bientôt
    non_compliant = "non_compliant"  # au moins un document manquant, expiré ou impayé


BLOCKING = {DocStatus.expired, DocStatus.unpaid, DocStatus.missing, DocStatus.no_driver}

LABELS_FR = {
    DocStatus.valid: "Valide",
    DocStatus.expiring: "Expire bientôt",
    DocStatus.expired: "Expiré",
    DocStatus.unpaid: "Impayé",
    DocStatus.missing: "Absent",
    DocStatus.no_driver: "Aucun conducteur associé",
}


@dataclass(frozen=True)
class DocFacts:
    """Ce qu'il faut savoir d'un document pour juger sa validité."""

    expires_at: date | None
    paid: bool = True


def document_status(doc: DocFacts | None, today: date, soon_days: int, must_be_paid: bool = False) -> DocStatus:
    if doc is None:
        return DocStatus.missing
    if doc.expires_at is not None and doc.expires_at < today:
        return DocStatus.expired
    if must_be_paid and not doc.paid:
        return DocStatus.unpaid
    if doc.expires_at is not None and (doc.expires_at - today).days <= soon_days:
        return DocStatus.expiring
    return DocStatus.valid


def overall_status(statuses: list[DocStatus]) -> Overall:
    if any(s in BLOCKING for s in statuses):
        return Overall.non_compliant
    if any(s == DocStatus.expiring for s in statuses):
        return Overall.expiring
    return Overall.compliant


def pick_latest(docs: list[DocFacts]) -> DocFacts | None:
    """Le document qui compte = celui qui expire le plus tard (un document sans date l'emporte)."""
    if not docs:
        return None
    return max(docs, key=lambda d: d.expires_at or date.max)
