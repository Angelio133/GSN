from fastapi import APIRouter

from app.api.v1 import (
    analytics,
    anomalies,
    assistant,
    auth,
    dashboard,
    decisions,
    field,
    geo,
    me,
    people,
    qr,
    users,
    vehicles,
)

api_router = APIRouter(prefix="/api/v1")
api_router.include_router(auth.router)
api_router.include_router(users.router)
api_router.include_router(people.router)
api_router.include_router(vehicles.router)
api_router.include_router(qr.router)
api_router.include_router(field.router)
api_router.include_router(me.router)
api_router.include_router(geo.router)
api_router.include_router(dashboard.router)
api_router.include_router(assistant.router)
api_router.include_router(anomalies.router)
api_router.include_router(analytics.router)
api_router.include_router(decisions.router)
# Modules suivants : gps (ESP32), analytics, audit
