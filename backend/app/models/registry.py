"""Registre : propriétaires, conducteurs, zones, véhicules et leurs historiques."""
import enum
import uuid
from datetime import date, datetime

from geoalchemy2 import Geometry
from sqlalchemy import Date, DateTime, ForeignKey, Index, Integer, String, func, text
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base, IdMixin, OriginMixin, TimestampMixin, str_enum


class Owner(Base, IdMixin, TimestampMixin, OriginMixin):
    __tablename__ = "owners"

    full_name: Mapped[str] = mapped_column(String(160))
    cin: Mapped[str | None] = mapped_column(String(32), unique=True)  # carte d'identité nationale
    phone: Mapped[str | None] = mapped_column(String(32))
    address: Mapped[str | None] = mapped_column(String(255))

    __table_args__ = (
        # Recherche floue des noms proches (détection de doublons)
        Index("ix_owners_full_name_trgm", "full_name", postgresql_using="gin",
              postgresql_ops={"full_name": "gin_trgm_ops"}),
    )


class Driver(Base, IdMixin, TimestampMixin, OriginMixin):
    __tablename__ = "drivers"

    full_name: Mapped[str] = mapped_column(String(160))
    cin: Mapped[str | None] = mapped_column(String(32), unique=True)
    phone: Mapped[str | None] = mapped_column(String(32))
    photo_url: Mapped[str | None] = mapped_column(String(255))

    __table_args__ = (
        Index("ix_drivers_full_name_trgm", "full_name", postgresql_using="gin",
              postgresql_ops={"full_name": "gin_trgm_ops"}),
    )


class Zone(Base, IdMixin, TimestampMixin, OriginMixin):
    """Fokontany de Toamasina, rattaché à son quartier et à son arrondissement.

    Contour approximatif (cellule de Voronoï autour du centre) tant que la Commune
    n'a pas fourni les limites officielles : toujours affiché comme approximatif.
    """

    __tablename__ = "zones"

    name: Mapped[str] = mapped_column(String(80), unique=True)  # nom du fokontany
    quartier: Mapped[str | None] = mapped_column(String(80), index=True)
    arrondissement: Mapped[str | None] = mapped_column(String(80), index=True)
    center = mapped_column(Geometry("POINT", srid=4326))
    geom = mapped_column(Geometry("MULTIPOLYGON", srid=4326), nullable=False)
    # Capacité de référence : uniquement si validée par la Commune (sinon pas d'indicateur de pression)
    reference_capacity: Mapped[int | None] = mapped_column(Integer)


class VehicleType(str, enum.Enum):
    bajaja = "bajaja"
    cyclo_pousse = "cyclo_pousse"


class VehicleStatus(str, enum.Enum):
    active = "active"
    suspended = "suspended"
    retired = "retired"


class Vehicle(Base, IdMixin, TimestampMixin, OriginMixin):
    __tablename__ = "vehicles"

    plate: Mapped[str] = mapped_column(String(32), unique=True, index=True)
    vehicle_type: Mapped[VehicleType] = mapped_column(str_enum(VehicleType, "vehicle_type"))
    brand: Mapped[str | None] = mapped_column(String(60))
    model: Mapped[str | None] = mapped_column(String(60))
    color: Mapped[str | None] = mapped_column(String(40))
    status: Mapped[VehicleStatus] = mapped_column(
        str_enum(VehicleStatus, "vehicle_status"), default=VehicleStatus.active
    )
    # Incrémenté à chaque régénération du QR : les anciens QR deviennent invalides
    qr_serial: Mapped[int] = mapped_column(Integer, default=1)
    zone_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("zones.id", ondelete="SET NULL"), index=True)
    registered_at: Mapped[date | None] = mapped_column(Date)
    retired_at: Mapped[date | None] = mapped_column(Date)

    zone: Mapped[Zone | None] = relationship()


class VehicleOwnership(Base, IdMixin, TimestampMixin):
    """Historique de propriété : on ferme une ligne (ended_at), on n'écrase jamais."""

    __tablename__ = "vehicle_ownership_history"

    vehicle_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("vehicles.id", ondelete="CASCADE"), index=True)
    owner_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("owners.id", ondelete="RESTRICT"), index=True)
    started_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    ended_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))

    __table_args__ = (
        # Un seul propriétaire en cours par véhicule
        Index("uq_ownership_open_per_vehicle", "vehicle_id", unique=True,
              postgresql_where=text("ended_at IS NULL")),
    )


class DriverAssignment(Base, IdMixin, TimestampMixin):
    """Historique des conducteurs d'un véhicule."""

    __tablename__ = "driver_assignments"

    vehicle_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("vehicles.id", ondelete="CASCADE"), index=True)
    driver_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("drivers.id", ondelete="RESTRICT"), index=True)
    started_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    ended_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))

    __table_args__ = (
        Index("uq_assignment_open_per_vehicle", "vehicle_id", unique=True,
              postgresql_where=text("ended_at IS NULL")),
    )
