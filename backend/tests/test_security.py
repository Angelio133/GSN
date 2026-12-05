import uuid
from datetime import UTC, datetime, timedelta

import jwt
import pytest

from app.core.config import get_settings
from app.core.security import (
    create_access_token,
    decode_access_token,
    hash_password,
    hash_token,
    new_refresh_token,
    password_problem,
    verify_password,
)


def test_password_hash_and_verify():
    h = hash_password("Toamasina2026")
    assert h.startswith("$argon2id$")
    assert verify_password("Toamasina2026", h)
    assert not verify_password("mauvais-mdp1", h)


def test_verify_without_user_is_false():
    assert not verify_password("nimportequoi1", None)


@pytest.mark.parametrize("pwd,ok", [("court1", False), ("1234567890", False), ("abcdefghij", False), ("Bajaja2026!", True)])
def test_password_policy(pwd, ok):
    assert (password_problem(pwd) is None) is ok


def test_access_token_roundtrip():
    uid, oid = uuid.uuid4(), uuid.uuid4()
    payload = decode_access_token(create_access_token(user_id=uid, role="owner", owner_id=oid))
    assert payload["sub"] == str(uid)
    assert payload["role"] == "owner"
    assert payload["owner_id"] == str(oid)


def test_expired_token_rejected():
    s = get_settings()
    token = jwt.encode({"sub": str(uuid.uuid4()), "type": "access",
                        "exp": datetime.now(UTC) - timedelta(seconds=1)}, s.jwt_secret, algorithm="HS256")
    with pytest.raises(jwt.ExpiredSignatureError):
        decode_access_token(token)


def test_token_with_other_type_rejected():
    s = get_settings()
    token = jwt.encode({"sub": str(uuid.uuid4()), "type": "refresh",
                        "exp": datetime.now(UTC) + timedelta(minutes=5)}, s.jwt_secret, algorithm="HS256")
    with pytest.raises(jwt.InvalidTokenError):
        decode_access_token(token)


def test_token_signed_with_other_secret_rejected():
    token = jwt.encode({"sub": str(uuid.uuid4()), "type": "access",
                        "exp": datetime.now(UTC) + timedelta(minutes=5)}, "x" * 40, algorithm="HS256")
    with pytest.raises(jwt.InvalidSignatureError):
        decode_access_token(token)


def test_refresh_token_stored_as_hash():
    token, token_hash, expires = new_refresh_token()
    assert token_hash == hash_token(token) and token not in token_hash
    assert expires > datetime.now(UTC)
