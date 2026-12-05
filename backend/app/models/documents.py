"""Documents administratifs : autorisation d'exploitation, patente, certificat de capacité.

Une seule table (décision validée) : la conformité d'un véhicule se calcule en une requête.
- autorisation et patente sont rattachées au VÉHICULE ;
- le certificat de capacité est rattaché au CONDUCTEUR.
"""
import enum
import uuid
from datetime import date
from decimal import Decimal

from sqlalchemy import Boolean, CheckConstraint, Date, ForeignKey, Index, Numeric, String
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base, IdMixin, OriginMixin, TimestampMixin, str_enum


class DocumentType(str, enum.Enum):
    authorization = "authorization"                # autorisation d'exploitation
    patent = "patent"                              # patente
    capacity_certificate = "capacity_certificate"  # certificat de capacité


class Document(Base, IdMixin, TimestampMixin, OriginMixin):
    __tablename__ = "documents"

    doc_type: Mapped[DocumentType] = mapped_column(str_enum(DocumentType, "document_type"))
    number: Mapped[str | None] = mapped_column(String(60))
    vehicle_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("vehicles.id", ondelete="CASCADE"))
    driver_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("drivers.id", ondelete="CASCADE"))
    issued_at: Mapped[date | None] = mapped_column(Date)
    expires_at: Mapped[date | None] = mapped_column(Date)
    paid: Mapped[bool] = mapped_column(Boolean, default=True)
    amount_due: Mapped[Decimal | None] = mapped_column(Numeric(12, 2))  # en ariary

    __table_args__ = (
        CheckConstraint(
            "(doc_type = 'capacity_certificate' AND driver_id IS NOT NULL AND vehicle_id IS NULL)"
            " OR (doc_type <> 'capacity_certificate' AND vehicle_id IS NOT NULL AND driver_id IS NULL)",
            name="target_matches_type",
        ),
        CheckConstraint("expires_at IS NULL OR issued_at IS NULL OR expires_at >= issued_at",
                        name="dates_in_order"),
        Index("ix_documents_vehicle_type", "vehicle_id", "doc_type"),
        Index("ix_documents_driver_type", "driver_id", "doc_type"),
        Index("ix_documents_expires_at", "expires_at"),
    )
