import uuid
from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator

from app.models import IncidentKind, IncidentStatus, InspectionResult
from app.schemas.registry import Compliance, PersonRef


def _check_coords(lat: float | None, lon: float | None) -> None:
    if (lat is None) != (lon is None):
        raise ValueError("lat et lon vont ensemble")


class InspectionIn(BaseModel):
    """Un contrôle, créé sur le téléphone (éventuellement hors ligne)."""

    client_uuid: uuid.UUID  # généré par l'app : rend l'envoi idempotent
    vehicle_id: uuid.UUID
    result: InspectionResult
    notes: str | None = Field(default=None, max_length=1000)
    lat: float | None = Field(default=None, ge=-90, le=90)
    lon: float | None = Field(default=None, ge=-180, le=180)
    performed_at: datetime

    @field_validator("lon")
    @classmethod
    def pair(cls, v, info):
        _check_coords(info.data.get("lat"), v)
        return v


class InspectionOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: uuid.UUID
    client_uuid: uuid.UUID
    vehicle_id: uuid.UUID
    plate: str
    agent: PersonRef
    result: InspectionResult
    notes: str | None
    compliance_snapshot: dict
    performed_at: datetime
    synced_at: datetime


class SyncIn(BaseModel):
    items: list[InspectionIn] = Field(max_length=500)


class SyncRejected(BaseModel):
    client_uuid: uuid.UUID
    reason: str


class SyncOut(BaseModel):
    accepted: int
    duplicates: int
    rejected: list[SyncRejected]


RoadCategory = Literal["accident", "infraction", "route_degradee", "embouteillage", "inondation",
                       "eclairage", "stationnement", "agression", "autre"]
RoadCondition = Literal["pluie", "nuit", "trafic_dense", "route_etroite", "sans_eclairage", "chaussee_glissante"]


class IncidentDetails(BaseModel):
    """Questionnaire rempli par l'agent sur la route. Valeurs fermées : exploitables par les modèles."""

    model_config = ConfigDict(extra="forbid")
    category: RoadCategory
    severity: Literal["faible", "moyenne", "elevee"]
    injured: bool | None = None
    vehicles_involved: int | None = Field(default=None, ge=0, le=20)
    conditions: list[RoadCondition] = Field(default_factory=list, max_length=6)
    place: str | None = Field(default=None, max_length=160)
    gps_accuracy_m: float | None = Field(default=None, ge=0, le=100000)


class IncidentIn(BaseModel):
    client_uuid: uuid.UUID | None = None
    vehicle_id: uuid.UUID | None = None
    kind: IncidentKind
    description: str = Field(min_length=3, max_length=2000)
    lat: float | None = Field(default=None, ge=-90, le=90)
    lon: float | None = Field(default=None, ge=-180, le=180)
    details: IncidentDetails | None = None


class IncidentOut(BaseModel):
    id: uuid.UUID
    vehicle_id: uuid.UUID | None
    plate: str | None
    reporter: PersonRef
    kind: IncidentKind
    description: str
    status: IncidentStatus
    created_at: datetime
    details: dict | None = None


class MonthSummary(BaseModel):
    month: str  # AAAA-MM
    total: int
    ok: int
    warning: int
    offense: int
    incidents: int


class IncidentPatch(BaseModel):
    status: IncidentStatus


class OfflineVehicle(BaseModel):
    id: uuid.UUID
    plate: str
    vehicle_type: str
    qr_serial: int
    zone: str | None
    owner: str | None
    driver: str | None
    compliance: Compliance


class OfflineSnapshot(BaseModel):
    generated_at: datetime
    public_key_pem: str
    vehicles: list[OfflineVehicle]


class NotificationOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: uuid.UUID
    kind: str
    title: str
    body: str
    data: dict
    read_at: datetime | None
    created_at: datetime
