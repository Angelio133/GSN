"""Journal d'audit : chaque action sensible laisse une trace."""
import uuid

from fastapi import Request
from sqlalchemy.orm import Session

from app.models import AuditLog


def client_ip(request: Request | None) -> str | None:
    if request is None or request.client is None:
        return None
    return request.client.host


def audit(
    db: Session,
    *,
    action: str,
    user_id: uuid.UUID | None = None,
    entity: str | None = None,
    entity_id: object | None = None,
    before: dict | None = None,
    after: dict | None = None,
    request: Request | None = None,
) -> None:
    """Ajoute une ligne au journal. Le commit est fait par l'appelant, avec le reste de l'opération."""
    db.add(
        AuditLog(
            user_id=user_id,
            action=action,
            entity=entity,
            entity_id=str(entity_id) if entity_id is not None else None,
            before=before,
            after=after,
            ip=client_ip(request),
            user_agent=(request.headers.get("user-agent", "")[:255] if request else None),
        )
    )
