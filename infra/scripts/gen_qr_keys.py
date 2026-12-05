"""Génère la paire de clés Ed25519 qui signe les QR codes.

Usage : python infra/scripts/gen_qr_keys.py infra/keys

- qr_private.pem reste sur le serveur (jamais commitée, jamais dans l'app mobile).
- qr_public.pem est distribuée à l'application agent pour vérifier les QR hors ligne.
Nécessite : pip install cryptography
"""
import os
import sys
from pathlib import Path

from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey


def main(out_dir: str) -> None:
    out = Path(out_dir)
    out.mkdir(parents=True, exist_ok=True)
    priv_path, pub_path = out / "qr_private.pem", out / "qr_public.pem"
    if priv_path.exists():
        sys.exit(f"{priv_path} existe déjà : on ne l'écrase pas (les QR déjà imprimés deviendraient invalides).")

    key = Ed25519PrivateKey.generate()
    priv_path.write_bytes(
        key.private_bytes(
            serialization.Encoding.PEM,
            serialization.PrivateFormat.PKCS8,
            serialization.NoEncryption(),
        )
    )
    os.chmod(priv_path, 0o600)
    pub_path.write_bytes(
        key.public_key().public_bytes(
            serialization.Encoding.PEM,
            serialization.PublicFormat.SubjectPublicKeyInfo,
        )
    )
    print(f"Clés écrites dans {out.resolve()}")


if __name__ == "__main__":
    main(sys.argv[1] if len(sys.argv) > 1 else "infra/keys")
