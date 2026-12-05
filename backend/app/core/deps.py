"""Dépendances FastAPI : utilisateur courant et contrôle des rôles côté serveur."""
import uuid
from collections.abc import Callable

import jwt
from fastapi import Depends, HTTPException, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy.orm import Session

from app.core.security import decode_access_token
from app.db.session import get_db
from app.models import RoleCode, User, UserStatus

bearer = HTTPBearer(auto_error=False)

UNAUTHORIZED = HTTPException(
    status_code=status.HTTP_401_UNAUTHORIZED,
    detail="Authentification requise",
    headers={"WWW-Authenticate": "Bearer"},
)


def get_current_user(
    creds: HTTPAuthorizationCredentials | None = Depends(bearer),
    db: Session = Depends(get_db),
) -> User:
    if creds is None:
        raise UNAUTHORIZED
    try:
        payload = decode_access_token(creds.credentials)
        user_id = uuid.UUID(payload["sub"])
    except (jwt.PyJWTError, ValueError, KeyError):
        raise UNAUTHORIZED from None

    user = db.get(User, user_id)
    # Le compte est relu à chaque requête : une désactivation prend effet immédiatement
    if user is None or user.status != UserStatus.active:
        raise UNAUTHORIZED
    return user


def require_roles(*roles: RoleCode) -> Callable[..., User]:
    """Usage : user = Depends(require_roles(RoleCode.admin))"""

    def checker(user: User = Depends(get_current_user)) -> User:
        if user.role_code not in roles:
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Accès refusé pour ce rôle")
        return user

    return checker


def current_owner_id(user: User = Depends(require_roles(RoleCode.owner))) -> uuid.UUID:
    """Pour toutes les routes /me : l'owner_id vient du compte, jamais de la requête."""
    if user.owner_id is None:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Compte propriétaire non relié")
    return user.owner_id
