from datetime import UTC, datetime, timedelta

from fastapi import APIRouter, Depends, HTTPException, Request, status
from sqlalchemy import select, update
from sqlalchemy.orm import Session

from app.core.audit import audit, client_ip
from app.core.config import get_settings
from app.core.deps import get_current_user
from app.core.rate_limit import login_allowed_for_ip
from app.core.security import (
    create_access_token,
    hash_password,
    hash_token,
    new_refresh_token,
    password_problem,
    verify_password,
)
from app.db.session import get_db
from app.models import RefreshToken, Role, RoleCode, User, UserStatus
from app.schemas.auth import LoginIn, RefreshIn, RegisterRequestIn, TokenPair, UserOut

router = APIRouter(prefix="/auth", tags=["auth"])

# Message identique dans tous les cas d'échec : on ne dit pas si l'email existe
BAD_CREDENTIALS = HTTPException(status.HTTP_401_UNAUTHORIZED, "Email ou mot de passe incorrect")


def _issue_tokens(db: Session, user: User, request: Request) -> TokenPair:
    refresh, refresh_hash, expires = new_refresh_token()
    db.add(RefreshToken(user_id=user.id, token_hash=refresh_hash, expires_at=expires,
                        user_agent=request.headers.get("user-agent", "")[:255]))
    return TokenPair(
        access_token=create_access_token(user_id=user.id, role=user.role_code.value, owner_id=user.owner_id),
        refresh_token=refresh,
        expires_in=get_settings().access_token_minutes * 60,
        role=user.role_code,
    )


@router.post("/login", response_model=TokenPair)
def login(body: LoginIn, request: Request, db: Session = Depends(get_db)) -> TokenPair:
    s = get_settings()
    if not login_allowed_for_ip(client_ip(request)):
        raise HTTPException(status.HTTP_429_TOO_MANY_REQUESTS, "Trop de tentatives, réessayez plus tard")

    user = db.scalar(select(User).where(User.email == body.email.lower()))
    now = datetime.now(UTC)

    if user and user.locked_until and user.locked_until > now:
        audit(db, action="auth.login_locked", user_id=user.id, entity="user", entity_id=user.id, request=request)
        db.commit()
        raise HTTPException(status.HTTP_423_LOCKED, "Compte temporairement verrouillé, réessayez plus tard")

    if not verify_password(body.password, user.password_hash if user else None):
        if user:
            user.failed_logins += 1
            if user.failed_logins >= s.login_max_failed:
                user.locked_until = now + timedelta(minutes=s.login_lock_minutes)
                user.failed_logins = 0
            audit(db, action="auth.login_failed", user_id=user.id, entity="user", entity_id=user.id, request=request)
            db.commit()
        raise BAD_CREDENTIALS

    if user.status != UserStatus.active:
        # Même réponse : une demande en attente ne doit pas être distinguable de l'extérieur
        raise BAD_CREDENTIALS

    user.failed_logins = 0
    user.locked_until = None
    user.last_login_at = now
    tokens = _issue_tokens(db, user, request)
    audit(db, action="auth.login", user_id=user.id, entity="user", entity_id=user.id, request=request)
    db.commit()
    return tokens


@router.post("/refresh", response_model=TokenPair)
def refresh(body: RefreshIn, request: Request, db: Session = Depends(get_db)) -> TokenPair:
    """Rotation : chaque jeton de rafraîchissement ne sert qu'une fois."""
    now = datetime.now(UTC)
    stored = db.scalar(select(RefreshToken).where(RefreshToken.token_hash == hash_token(body.refresh_token)))
    if stored is None:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Session invalide")

    if stored.revoked_at is not None:
        # Réutilisation d'un jeton déjà utilisé : probable vol, on coupe toutes les sessions du compte
        db.execute(update(RefreshToken).where(RefreshToken.user_id == stored.user_id,
                                              RefreshToken.revoked_at.is_(None)).values(revoked_at=now))
        audit(db, action="auth.refresh_reuse", user_id=stored.user_id, request=request)
        db.commit()
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Session invalide")

    user = db.get(User, stored.user_id)
    if stored.expires_at <= now or user is None or user.status != UserStatus.active:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Session expirée")

    stored.revoked_at = now
    tokens = _issue_tokens(db, user, request)
    db.commit()
    return tokens


@router.post("/logout", status_code=status.HTTP_204_NO_CONTENT)
def logout(body: RefreshIn, request: Request, db: Session = Depends(get_db)) -> None:
    stored = db.scalar(select(RefreshToken).where(RefreshToken.token_hash == hash_token(body.refresh_token)))
    if stored and stored.revoked_at is None:
        stored.revoked_at = datetime.now(UTC)
        audit(db, action="auth.logout", user_id=stored.user_id, request=request)
        db.commit()


@router.post("/register-request", status_code=status.HTTP_202_ACCEPTED)
def register_request(body: RegisterRequestIn, request: Request, db: Session = Depends(get_db)) -> dict:
    """Demande d'accès agent ou admin. Le compte reste inactif jusqu'à validation par la Commune.
    Les comptes propriétaires sont créés par un administrateur, reliés à leur fiche."""
    if body.requested_role == RoleCode.owner:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Les comptes propriétaires sont créés par la Commune")
    if problem := password_problem(body.password):
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, problem)
    if not login_allowed_for_ip(client_ip(request)):
        raise HTTPException(status.HTTP_429_TOO_MANY_REQUESTS, "Trop de demandes, réessayez plus tard")

    email = body.email.lower()
    if db.scalar(select(User.id).where(User.email == email)) is None:
        role = db.scalar(select(Role).where(Role.code == body.requested_role))
        user = User(email=email, full_name=body.full_name, phone=body.phone,
                    password_hash=hash_password(body.password), role_id=role.id, status=UserStatus.pending)
        db.add(user)
        db.flush()
        audit(db, action="auth.register_request", user_id=user.id, entity="user", entity_id=user.id,
              after={"email": email, "requested_role": body.requested_role.value}, request=request)
        db.commit()
    # Réponse identique que l'email existe ou non
    return {"detail": "Demande enregistrée. Elle sera examinée par la Commune."}


@router.get("/me", response_model=UserOut)
def me(user: User = Depends(get_current_user)) -> User:
    return user
