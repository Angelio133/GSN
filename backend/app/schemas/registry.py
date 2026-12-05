import re
import uuid
from datetime import date, datetime
from decimal import Decimal
from typing import Generic, TypeVar

from pydantic import BaseModel, ConfigDict, Field, field_validator

from app.db.base import DataOrigin
from app.models import DocumentType, VehicleStatus, VehicleType
from app.services.compliance_rules import DocStatus, Overall

T = TypeVar("T")

DOC_LABELS_FR = {
    DocumentType.authorization: "Autorisation d'exploitation",
    DocumentType.patent: "Patente",
    DocumentType.capacity_certificate: "Certificat de capacité",
}


class Page(BaseModel, Generic[T]):
    items: list[T]
    total: int
    page: int
    page_size: int


def _clean(v: str | None) -> str | None:
    if v is None:
        return None
    v = re.sub(r"\s+", " ", v).strip()
    return v or None


# --- Propriétaires et conducteurs ---

class PersonIn(BaseModel):
    full_name: str = Field(min_length=2, max_length=160)
    cin: str | None = Field(default=None, max_length=32)
    phone: str | None = Field(default=None, max_length=32)

    @field_validator("full_name", "cin", "phone", mode="before")
    @classmethod
    def clean_spaces(cls, v: object) -> object:
        return _clean(v) if isinstance(v, str) else v


class PersonPatch(BaseModel):
    full_name: str | None = Field(default=None, min_length=2, max_length=160)
    cin: str | None = Field(default=None, max_length=32)
    phone: str | None = Field(default=None, max_length=32)


class OwnerIn(PersonIn):
    address: str | None = Field(default=None, max_length=255)


class OwnerPatch(PersonPatch):
    address: str | None = Field(default=None, max_length=255)


class DriverIn(PersonIn):
    pass


class PersonRef(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: uuid.UUID
    full_name: str


class OwnerOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: uuid.UUID
    full_name: str
    cin: str | None
    phone: str | None
    address: str | None
    origin: DataOrigin
    vehicle_count: int = 0
    created_at: datetime


class DriverOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: uuid.UUID
    full_name: str
    cin: str | None
    phone: str | None
    origin: DataOrigin
    current_vehicle: str | None = None  # immatriculation
    certificate_status: DocStatus | None = None
    created_at: datetime


# --- Véhicules ---

class VehicleCreate(BaseModel):
    plate: str = Field(min_length=2, max_length=32)
    vehicle_type: VehicleType
    brand: str | None = Field(default=None, max_length=60)
    model: str | None = Field(default=None, max_length=60)
    color: str | None = Field(default=None, max_length=40)
    zone_id: uuid.UUID | None = None
    owner_id: uuid.UUID
    driver_id: uuid.UUID | None = None
    registered_at: date | None = None

    @field_validator("plate", mode="before")
    @classmethod
    def normalize_plate(cls, v: str) -> str:
        return re.sub(r"\s+", " ", str(v)).strip().upper()


class VehiclePatch(BaseModel):
    brand: str | None = Field(default=None, max_length=60)
    model: str | None = Field(default=None, max_length=60)
    color: str | None = Field(default=None, max_length=40)
    zone_id: uuid.UUID | None = None
    status: VehicleStatus | None = None


class TransferIn(BaseModel):
    owner_id: uuid.UUID


class AssignDriverIn(BaseModel):
    driver_id: uuid.UUID | None  # None = retirer le conducteur actuel


class ComplianceItem(BaseModel):
    doc_type: DocumentType
    status: DocStatus
    label: str
    expires_at: date | None = None
    document_id: uuid.UUID | None = None


class Compliance(BaseModel):
    overall: Overall
    items: list[ComplianceItem]


class VehicleListItem(BaseModel):
    id: uuid.UUID
    plate: str
    vehicle_type: VehicleType
    status: VehicleStatus
    zone: str | None
    owner: PersonRef | None
    driver: PersonRef | None
    compliance: Overall
    origin: DataOrigin


class HistoryEntry(BaseModel):
    person: PersonRef
    started_at: datetime
    ended_at: datetime | None


class DocumentOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: uuid.UUID
    doc_type: DocumentType
    number: str | None
    vehicle_id: uuid.UUID | None
    driver_id: uuid.UUID | None
    issued_at: date | None
    expires_at: date | None
    paid: bool
    amount_due: Decimal | None
    origin: DataOrigin
    created_at: datetime


class VehicleDetail(VehicleListItem):
    brand: str | None
    model: str | None
    color: str | None
    zone_id: uuid.UUID | None
    qr_serial: int
    registered_at: date | None
    compliance_detail: Compliance
    documents: list[DocumentOut]
    driver_documents: list[DocumentOut]
    ownership_history: list[HistoryEntry]
    driver_history: list[HistoryEntry]


# --- Documents ---

class DocumentIn(BaseModel):
    doc_type: DocumentType
    number: str | None = Field(default=None, max_length=60)
    vehicle_id: uuid.UUID | None = None
    driver_id: uuid.UUID | None = None
    issued_at: date | None = None
    expires_at: date | None = None
    paid: bool = True
    amount_due: Decimal | None = Field(default=None, ge=0)


class DocumentPatch(BaseModel):
    number: str | None = Field(default=None, max_length=60)
    issued_at: date | None = None
    expires_at: date | None = None
    paid: bool | None = None
    amount_due: Decimal | None = Field(default=None, ge=0)


class ZoneOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: uuid.UUID
    name: str
    reference_capacity: int | None
    origin: DataOrigin


# --- QR ---

class QrOut(BaseModel):
    payload: str
    qr_serial: int


class QrVerifyIn(BaseModel):
    payload: str = Field(min_length=10, max_length=300)


class QrVerifyOut(BaseModel):
    valid: bool
    reason: str | None = None
    vehicle: VehicleDetail | None = None
