import enum
import uuid
from datetime import datetime

from sqlalchemy import DateTime, Enum, MetaData, func
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column

# Noms de contraintes stables : migrations Alembic lisibles et reproductibles
NAMING_CONVENTION = {
    "ix": "ix_%(column_0_label)s",
    "uq": "uq_%(table_name)s_%(column_0_name)s",
    "ck": "ck_%(table_name)s_%(constraint_name)s",
    "fk": "fk_%(table_name)s_%(column_0_name)s_%(referred_table_name)s",
    "pk": "pk_%(table_name)s",
}


class Base(DeclarativeBase):
    metadata = MetaData(naming_convention=NAMING_CONVENTION)


class DataOrigin(str, enum.Enum):
    """D'où vient une donnée : affichée à l'écran, jamais mélangée."""

    official = "official"            # jeu de données des organisateurs
    synthetic = "synthetic"          # généré par nous pour la démo
    manual = "manual"                # saisi dans l'application
    gps_real = "gps_real"            # boîtier ESP32 physique
    gps_simulated = "gps_simulated"  # simulateur


def str_enum(enum_cls: type[enum.Enum], name: str) -> Enum:
    """Enum stockée en VARCHAR + CHECK : simple à faire évoluer pendant le hackathon."""
    return Enum(enum_cls, name=name, native_enum=False, length=32, validate_strings=True,
                create_constraint=True)


class IdMixin:
    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)


class TimestampMixin:
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now()
    )


class OriginMixin:
    origin: Mapped[DataOrigin] = mapped_column(
        str_enum(DataOrigin, "data_origin"), default=DataOrigin.manual, nullable=False
    )
