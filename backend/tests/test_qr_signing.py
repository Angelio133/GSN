import uuid

from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey

from app.core.qr_signing import sign_qr, verify_qr


def test_valid_qr_is_accepted():
    key = Ed25519PrivateKey.generate()
    vid = uuid.uuid4()
    claims = verify_qr(sign_qr(vid, 3, key), key.public_key())
    assert claims is not None and claims.vehicle_id == vid and claims.qr_serial == 3


def test_tampered_vehicle_id_is_rejected():
    key = Ed25519PrivateKey.generate()
    payload = sign_qr(uuid.uuid4(), 1, key)
    prefix, _, serial, sig = payload.split(".")
    forged = f"{prefix}.{uuid.uuid4()}.{serial}.{sig}"
    assert verify_qr(forged, key.public_key()) is None


def test_qr_signed_with_other_key_is_rejected():
    payload = sign_qr(uuid.uuid4(), 1, Ed25519PrivateKey.generate())
    assert verify_qr(payload, Ed25519PrivateKey.generate().public_key()) is None


def test_garbage_is_rejected():
    key = Ed25519PrivateKey.generate().public_key()
    for junk in ["", "hello", "SM501.a.b.c", "SM501.x.y.z.w"]:
        assert verify_qr(junk, key) is None
