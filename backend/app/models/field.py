"""Terrain : boîtiers GPS, positions, contrôles des agents, signalements."""
import enum
import uuid
from datetime import datetime

from geoalchemy2 import Geometry
from sqlalchemy import Boolean, DateTime, Float, ForeignKey, Index, String, Text, func, text
from sqlalchemy.dialects.postgresql import JSONB, UUID
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base, DataOrigin, IdMixin, OriginMixin, TimestampMixin, str_enum


class GpsDevice(Base, IdMixin, TimestampMixin):
    __tablename__ = "gps_devices"

    serial: Mapped[str] = mapped_column(String(64), unique=True)
    # Clé d'API du boîtier, stockée hachée (SHA-256)
    api_key_hash: Mapped[str] = mapped_column(String(64))
    vehicle_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("vehicles.id", ondelete="SET NULL"), unique=True
    )
    active: Mapped[bool] = mapped_column(Boolean, default=True)
    last_seen_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class GpsPosition(Base, IdMixin):
    __tablename__ = "gps_positions"

    vehicle_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("vehicles.id", ondelete="CASCADE"))
    device_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("gps_devices.id", ondelete="SET NULL"))
    geom = mapped_column(Geometry("POINT", srid=4326), nullable=False)  # index GiST créé par GeoAlchemy2
    speed_kmh: Mapped[float | None] = mapped_column(Float)
    heading: Mapped[float | None] = mapped_column(Float)
    recorded_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))  # heure du boîtier
    received_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    origin: Mapped[DataOrigin] = mapped_column(str_enum(DataOrigin, "data_origin"))

    __table_args__ = (
        Index("ix_gps_positions_vehicle_time", "vehicle_id", text("recorded_at DESC")),
    )


class InspectionResult(str, enum.Enum):
    ok = "ok"            # en règle
    warning = "warning"  # avertissement
    offense = "offense"  # infraction


class Inspection(Base, IdMixin, TimestampMixin):
    __tablename__ = "inspections"

    vehicle_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("vehicles.id", ondelete="CASCADE"), index=True)
    agent_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="RESTRICT"), index=True)
    driver_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("drivers.id", ondelete="SET NULL"))
    result: Mapped[InspectionResult] = mapped_column(str_enum(InspectionResult, "inspection_result"))
    # État des documents au moment du contrôle (preuve figée)
    compliance_snapshot: Mapped[dict] = mapped_column(JSONB, default=dict)
    notes: Mapped[str | None] = mapped_column(Text)
    geom = mapped_column(Geometry("POINT", srid=4326), nullable=True)
    # Identifiant créé par le téléphone : rend la synchronisation hors ligne idempotente
    client_uuid: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), unique=True)
    performed_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    synced_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


class IncidentKind(str, enum.Enum):
    anomaly = "anomaly"
    accident = "accident"
    offense = "offense"


class IncidentStatus(str, enum.Enum):
    open = "open"
    in_progress = "in_progress"
    closed = "closed"


class Incident(Base, IdMixin, TimestampMixin, OriginMixin):
    __tablename__ = "incidents"

    vehicle_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("vehicles.id", ondelete="SET NULL"), index=True)
    reporter_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="RESTRICT"))
    kind: Mapped[IncidentKind] = mapped_column(str_enum(IncidentKind, "incident_kind"))
    description: Mapped[str] = mapped_column(Text)
    geom = mapped_column(Geometry("POINT", srid=4326), nullable=True)
    status: Mapped[IncidentStatus] = mapped_column(
        str_enum(IncidentStatus, "incident_status"), default=IncidentStatus.open
    )
    client_uuid: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True), unique=True)
    # Questionnaire terrain (catégorie, gravité, conditions...) : sert à repérer les endroits dangereux
    details: Mapped[dict | None] = mapped_column(JSONB, nullable=True)
