from datetime import date, timedelta

from app.services.compliance_rules import (
    DocFacts,
    DocStatus,
    Overall,
    document_status,
    overall_status,
    pick_latest,
)

TODAY = date(2026, 12, 4)


def st(days: int | None, paid: bool = True, must_be_paid: bool = False) -> DocStatus:
    exp = None if days is None else TODAY + timedelta(days=days)
    return document_status(DocFacts(exp, paid), TODAY, 30, must_be_paid)


def test_missing():
    assert document_status(None, TODAY, 30) == DocStatus.missing


def test_expired_yesterday():
    assert st(-1) == DocStatus.expired


def test_expires_today_is_still_valid_but_expiring():
    assert st(0) == DocStatus.expiring


def test_expiring_boundary():
    assert st(30) == DocStatus.expiring
    assert st(31) == DocStatus.valid


def test_no_expiry_date_is_valid():
    assert st(None) == DocStatus.valid


def test_unpaid_patent():
    assert st(200, paid=False, must_be_paid=True) == DocStatus.unpaid
    # un impayé n'est bloquant que pour la patente
    assert st(200, paid=False, must_be_paid=False) == DocStatus.valid


def test_expired_wins_over_unpaid():
    assert st(-5, paid=False, must_be_paid=True) == DocStatus.expired


def test_overall():
    assert overall_status([DocStatus.valid, DocStatus.valid, DocStatus.valid]) == Overall.compliant
    assert overall_status([DocStatus.valid, DocStatus.expiring, DocStatus.valid]) == Overall.expiring
    assert overall_status([DocStatus.expiring, DocStatus.missing, DocStatus.valid]) == Overall.non_compliant
    assert overall_status([DocStatus.valid, DocStatus.valid, DocStatus.no_driver]) == Overall.non_compliant


def test_pick_latest():
    a = DocFacts(TODAY - timedelta(days=10))
    b = DocFacts(TODAY + timedelta(days=100))
    assert pick_latest([a, b]) is b
    assert pick_latest([]) is None
