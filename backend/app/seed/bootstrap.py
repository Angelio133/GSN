"""Crée les trois rôles et le premier administrateur (à lancer une fois après `make migrate`).

    docker compose run --rm api python -m app.seed.bootstrap
"""
import sys
from datetime import UTC, datetime

from sqlalchemy import select

from app.core.config import get_settings
from app.core.security import hash_password, password_problem
from app.db.session import SessionLocal
from app.models import Role, RoleCode, User, UserStatus

ROLE_LABELS = {
    RoleCode.admin: "Administrateur (Commune)",
    RoleCode.agent: "Agent (police municipale)",
    RoleCode.owner: "Propriétaire",
}


def main() -> None:
    s = get_settings()
    with SessionLocal() as db:
        for code, label in ROLE_LABELS.items():
            if db.scalar(select(Role).where(Role.code == code)) is None:
                db.add(Role(code=code, label=label))
        db.flush()

        if not s.admin_email or not s.admin_password:
            sys.exit("ADMIN_EMAIL et ADMIN_PASSWORD doivent être définis dans .env")
        if s.admin_password.startswith("change-me"):
            sys.exit("ADMIN_PASSWORD n'a pas été changé dans .env")
        if problem := password_problem(s.admin_password):
            sys.exit(f"ADMIN_PASSWORD trop faible : {problem}")

        email = s.admin_email.lower()
        if db.scalar(select(User).where(User.email == email)) is None:
            admin_role = db.scalar(select(Role).where(Role.code == RoleCode.admin))
            db.add(User(email=email, full_name=s.admin_full_name, password_hash=hash_password(s.admin_password),
                        role_id=admin_role.id, status=UserStatus.active, approved_at=datetime.now(UTC)))
            print(f"Administrateur créé : {email}")
        else:
            print(f"Administrateur déjà présent : {email}")
        db.commit()
    print("Rôles prêts : admin, agent, owner")


if __name__ == "__main__":
    main()
