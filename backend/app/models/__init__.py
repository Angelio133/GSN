"""Importer tous les modèles ici : Alembic les découvre via Base.metadata."""
from app.models.analytics import FleetMonthly
from app.models.documents import Document, DocumentType
from app.models.field import (
    GpsDevice,
    GpsPosition,
    Incident,
    IncidentKind,
    IncidentStatus,
    Inspection,
    InspectionResult,
)
from app.models.registry import (
    Driver,
    DriverAssignment,
    Owner,
    Vehicle,
    VehicleOwnership,
    VehicleStatus,
    VehicleType,
    Zone,
)
from app.models.system import Anomaly, AuditLog, Notification, Severity
from app.models.users import RefreshToken, Role, RoleCode, User, UserStatus

__all__ = [
    "Anomaly", "AuditLog", "Document", "FleetMonthly", "DocumentType", "Driver", "DriverAssignment", "GpsDevice",
    "GpsPosition", "Incident", "IncidentKind", "IncidentStatus", "Inspection", "InspectionResult",
    "Notification", "Owner", "RefreshToken", "Role", "RoleCode", "Severity", "User", "UserStatus",
    "Vehicle", "VehicleOwnership", "VehicleStatus", "VehicleType", "Zone",
]
