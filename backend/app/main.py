from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from sqlalchemy import text

from app.api.v1.router import api_router
from app.core.config import get_settings
from app.db.session import engine

settings = get_settings()

app = FastAPI(
    title="Smart Mobility 501 API",
    description="Recenser, réguler, anticiper — gouvernance du transport urbain de Toamasina",
    version="0.1.0",
    # Documentation interactive désactivée en production
    docs_url=None if settings.is_production else "/docs",
    redoc_url=None,
    openapi_url=None if settings.is_production else "/openapi.json",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origin_list,
    allow_credentials=False,  # jetons dans l'en-tête Authorization, pas de cookies
    allow_methods=["GET", "POST", "PATCH", "DELETE"],
    allow_headers=["Authorization", "Content-Type"],
)


@app.middleware("http")
async def security_headers(request: Request, call_next):
    response = await call_next(request)
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["X-Frame-Options"] = "DENY"
    response.headers["Referrer-Policy"] = "no-referrer"
    if settings.is_production:
        response.headers["Strict-Transport-Security"] = "max-age=31536000; includeSubDomains"
    return response


@app.on_event("startup")
def ensure_columns() -> None:
    """Colonnes ajoutées pendant le hackathon, sans nouvelle migration : sans effet si elles existent déjà."""
    try:
        with engine.begin() as conn:
            conn.execute(text("ALTER TABLE IF EXISTS incidents ADD COLUMN IF NOT EXISTS details JSONB"))
            # Journal des décisions prises à partir des recommandations de l'IA
            conn.execute(text("""
                CREATE TABLE IF NOT EXISTS decisions (
                    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
                    fokontany text NOT NULL,
                    action_key text NOT NULL,
                    title text NOT NULL,
                    status text NOT NULL CHECK (status IN ('acceptee', 'reportee', 'rejetee')),
                    note text,
                    score integer,
                    user_id uuid REFERENCES users(id) ON DELETE SET NULL,
                    created_at timestamptz NOT NULL DEFAULT now()
                )"""))
            conn.execute(text("CREATE INDEX IF NOT EXISTS ix_decisions_zone ON decisions (fokontany, action_key, created_at DESC)"))
    except Exception:  # base pas encore migrée : alembic s'en chargera
        pass


@app.get("/health", tags=["system"])
def health() -> dict:
    with engine.connect() as conn:
        postgis = conn.execute(text("SELECT postgis_version()")).scalar()
    return {"status": "ok", "postgis": postgis}


app.include_router(api_router)
