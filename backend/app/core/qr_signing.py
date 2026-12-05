"""QR codes signés Ed25519, vérifiables hors ligne par l'application agent.

Contenu du QR (texte court) :  SM501.<vehicle_id>.<qr_serial>.<signature base64url>
- vehicle_id : UUID du véhicule
- qr_serial  : incrémenté quand on régénère un QR, ce qui invalide les anciens
La signature porte sur "SM501.<vehicle_id>.<qr_serial>". Sans la clé privée
(qui ne quitte jamais le serveur), impossible de fabriquer un QR valide.
"""
import base64
import uuid
from dataclasses import dataclass
from functools import lru_cache
from pathlib import Path

from cryptography.exceptions import InvalidSignature
from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey, Ed25519PublicKey

from app.core.config import get_settings

PREFIX = "SM501"


@dataclass(frozen=True)
class QrClaims:
    vehicle_id: uuid.UUID
    qr_serial: int


def _b64e(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode()


def _b64d(text: str) -> bytes:
    return base64.urlsafe_b64decode(text + "=" * (-len(text) % 4))


@lru_cache
def _private_key() -> Ed25519PrivateKey:
    key = serialization.load_pem_private_key(Path(get_settings().qr_private_key_path).read_bytes(), None)
    assert isinstance(key, Ed25519PrivateKey)
    return key


@lru_cache
def public_key_pem() -> str:
    return Path(get_settings().qr_public_key_path).read_text()


def _public_key() -> Ed25519PublicKey:
    key = serialization.load_pem_public_key(public_key_pem().encode())
    assert isinstance(key, Ed25519PublicKey)
    return key


def sign_qr(vehicle_id: uuid.UUID, qr_serial: int, key: Ed25519PrivateKey | None = None) -> str:
    message = f"{PREFIX}.{vehicle_id}.{qr_serial}"
    signature = (key or _private_key()).sign(message.encode())
    return f"{message}.{_b64e(signature)}"


def verify_qr(payload: str, key: Ed25519PublicKey | None = None) -> QrClaims | None:
    """Renvoie les informations du QR s'il est authentique, sinon None."""
    try:
        prefix, vid, serial, sig = payload.strip().split(".")
        if prefix != PREFIX:
            return None
        (key or _public_key()).verify(_b64d(sig), f"{prefix}.{vid}.{serial}".encode())
        return QrClaims(vehicle_id=uuid.UUID(vid), qr_serial=int(serial))
    except (ValueError, InvalidSignature):
        return None
