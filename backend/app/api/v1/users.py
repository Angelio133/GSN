"""Gestion des comptes par la Commune (administrateurs uniquement)."""
import uuid
from datetime import UTC, datetime

from fastapi import APIRouter, Depends, HTTPException, Request, status
from sqlalchemy import select, update
from sqlalchemy.orm import Session

from app.core.audit import audit
from app.core.deps import require_roles
from app.core.security import hash_password, password_problem
from app.db.session import get_db
from app.models import Owner, RefreshToken, Role, RoleCode, User, UserStatus
from app.schemas.auth import RoleChangeIn, UserCreateIn, UserOut

router = APIRouter(prefix="/users", tags=["users"])
admin_only = require_roles(RoleCode.admin)


def _get_user(db: Session, user_id: uuid.UUID) -> User:
    user = db.get(User, user_id)
    if user is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Utilisateur introuvable")
    return user


def _revoke_sessions(db: Session, user_id: uuid.UUID) -> None:
    db.execute(update(RefreshToken).where(RefreshToken.user_id == user_id, RefreshToken.revoked_at.is_(None))
               .values(revoked_at=datetime.now(UTC)))


@router.get("", response_model=list[UserOut])
def list_users(status_filter: UserStatus | None = None, db: Session = Depends(get_db),
               _: User = Depends(admin_only)) -> list[User]:
    q = select(User).order_by(User.created_at.desc())
    if status_filter:
        q = q.where(User.status == status_filter)
    return list(db.scalars(q))


@router.post("", response_model=UserOut, status_code=status.HTTP_201_CREATED)
def create_user(body: UserCreateIn, request: Request, db: Session = Depends(get_db),
                admin: User = Depends(admin_only)) -> User:
    if problem := password_problem(body.password):
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, problem)
    if db.scalar(select(User.id).where(User.email == body.email.lower())):
        raise HTTPException(status.HTTP_409_CONFLICT, "Email déjà utilisé")
    if body.role == RoleCode.owner:
        if body.owner_id is None or db.get(Owner, body.owner_id) is None:
            raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "Un compte propriétaire doit être relié à une fiche propriétaire existante")
    elif body.owner_id is not None:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "owner_id réservé aux comptes propriétaires")

    role = db.scalar(select(Role).where(Role.code == body.role))
    user = User(email=body.email.lower(), full_name=body.full_name, phone=body.phone,
                password_hash=hash_password(body.password), role_id=role.id, owner_id=body.owner_id,
                status=UserStatus.active, approved_by=admin.id, approved_at=datetime.now(UTC))
    db.add(user)
    db.flush()
    audit(db, action="user.create", user_id=admin.id, entity="user", entity_id=user.id,
          after={"email": user.email, "role": body.role.value}, request=request)
    db.commit()
    db.refresh(user)
    return user


@router.post("/{user_id}/approve", response_model=UserOut)
def approve(user_id: uuid.UUID, request: Request, db: Session = Depends(get_db),
            admin: User = Depends(admin_only)) -> User:
    user = _get_user(db, user_id)
    if user.status != UserStatus.pending:
        raise HTTPException(status.HTTP_409_CONFLICT, "Ce compte n'est pas en attente")
    user.status = UserStatus.active
    user.approved_by, user.approved_at = admin.id, datetime.now(UTC)
    audit(db, action="user.approve", user_id=admin.id, entity="user", entity_id=user.id,
          before={"status": "pending"}, after={"status": "active"}, request=request)
    db.commit()
    return user


@router.post("/{user_id}/disable", response_model=UserOut)
def disable(user_id: uuid.UUID, request: Request, db: Session = Depends(get_db),
            admin: User = Depends(admin_only)) -> User:
    user = _get_user(db, user_id)
    if user.id == admin.id:
        raise HTTPException(status.HTTP_409_CONFLICT, "Impossible de désactiver son propre compte")
    before = user.status.value
    user.status = UserStatus.disabled
    _revoke_sessions(db, user.id)
    audit(db, action="user.disable", user_id=admin.id, entity="user", entity_id=user.id,
          before={"status": before}, after={"status": "disabled"}, request=request)
    db.commit()
    return user


@router.patch("/{user_id}/role", response_model=UserOut)
def change_role(user_id: uuid.UUID, body: RoleChangeIn, request: Request, db: Session = Depends(get_db),
                admin: User = Depends(admin_only)) -> User:
    user = _get_user(db, user_id)
    if user.id == admin.id:
        raise HTTPException(status.HTTP_409_CONFLICT, "Impossible de changer son propre rôle")
    if body.role == RoleCode.owner and user.owner_id is None:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "Relier d'abord le compte à une fiche propriétaire")
    before = user.role_code.value
    user.role_id = db.scalar(select(Role.id).where(Role.code == body.role))
    _revoke_sessions(db, user.id)  # le nouveau rôle s'applique à la prochaine connexion
    audit(db, action="user.change_role", user_id=admin.id, entity="user", entity_id=user.id,
          before={"role": before}, after={"role": body.role.value}, request=request)
    db.commit()
    db.refresh(user)
    return user
