"""Séries mensuelles du parc par fokontany et par type (jeu de données de l'équipe data).

Une ligne = un fokontany × un type de véhicule × un mois. Sert aux analyses, à la prévision
et au simulateur de régulation. Les indicateurs « simulés » le sont dans le jeu source.
"""
import uuid
from datetime import date

from sqlalchemy import Date, Float, ForeignKey, Index, Integer, String
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base, IdMixin, OriginMixin, TimestampMixin, str_enum
from app.models.registry import VehicleType


class FleetMonthly(Base, IdMixin, TimestampMixin, OriginMixin):
    __tablename__ = "fleet_monthly"

    zone_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("zones.id", ondelete="CASCADE"))
    vehicle_type: Mapped[VehicleType] = mapped_column(str_enum(VehicleType, "vehicle_type"))
    month: Mapped[date] = mapped_column(Date)  # 1er jour du mois

    active_count: Mapped[int] = mapped_column(Integer)            # nombre_vehicules_actifs
    new_registrations: Mapped[int] = mapped_column(Integer)       # nouvelles_immatriculations
    authorizations_issued: Mapped[int] = mapped_column(Integer)   # autorisations_delivrees
    authorizations_expired: Mapped[int] = mapped_column(Integer)  # autorisations_expirees
    retired_count: Mapped[int] = mapped_column(Integer)           # vehicules_retires
    authorization_requests: Mapped[int] = mapped_column(Integer)  # nombre_demandes_autorisation

    season: Mapped[str | None] = mapped_column(String(40))
    rainfall_mm: Mapped[float | None] = mapped_column(Float)              # niveau_pluviometrie_simule
    economic_index: Mapped[float | None] = mapped_column(Float)           # indice_activite_economique_simule
    density_index: Mapped[float | None] = mapped_column(Float)            # indice_densite_urbaine
    commercial_index: Mapped[float | None] = mapped_column(Float)         # indice_activite_commerciale
    road_access_index: Mapped[float | None] = mapped_column(Float)        # indice_accessibilite_routiere
    transport_demand_index: Mapped[float | None] = mapped_column(Float)   # indice_demande_transport_simule

    __table_args__ = (
        Index("uq_fleet_monthly_series_month", "zone_id", "vehicle_type", "month", unique=True),
        Index("ix_fleet_monthly_month", "month"),
    )
