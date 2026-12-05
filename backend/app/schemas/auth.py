import uuid
from datetime import datetime

from pydantic import BaseModel, ConfigDict, EmailStr, Field

from app.models import RoleCode, UserStatus


class LoginIn(BaseModel):
    email: EmailStr
    password: str = Field(min_length=1, max_length=128)


class TokenPair(BaseModel):
    access_token: str
    refresh_token: str
    token_type: str = "bearer"
    expires_in: int  # secondes
    role: RoleCode


class RefreshIn(BaseModel):
    refresh_token: str = Field(min_length=20, max_length=200)


class RegisterRequestIn(BaseModel):
    """Demande d'accès d'un agent ou d'un administrateur : validée ensuite par la Commune."""

    email: EmailStr
    full_name: str = Field(min_length=2, max_length=160)
    phone: str | None = Field(default=None, max_length=32)
    password: str = Field(min_length=10, max_length=128)
    requested_role: RoleCode = RoleCode.agent


class UserOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    email: str
    full_name: str
    phone: str | None
    role_code: RoleCode
    owner_id: uuid.UUID | None
    status: UserStatus
    last_login_at: datetime | None
    created_at: datetime


class UserCreateIn(BaseModel):
    """Création directe par un administrateur (ex. compte propriétaire relié à sa fiche)."""

    email: EmailStr
    full_name: str = Field(min_length=2, max_length=160)
    phone: str | None = Field(default=None, max_length=32)
    password: str = Field(min_length=10, max_length=128)
    role: RoleCode
    owner_id: uuid.UUID | None = None


class RoleChangeIn(BaseModel):
    role: RoleCode
