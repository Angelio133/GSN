from functools import lru_cache

from pydantic import Field, field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    """Configuration lue depuis les variables d'environnement (.env)."""

    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    app_env: str = "development"
    database_url: str

    jwt_secret: str = Field(min_length=32)
    jwt_algorithm: str = "HS256"
    access_token_minutes: int = 15
    refresh_token_days: int = 7

    cors_origins: str = "http://localhost:5173"

    login_max_failed: int = 5
    login_lock_minutes: int = 15
    login_ip_max_per_window: int = 20
    login_ip_window_minutes: int = 15

    admin_email: str | None = None
    admin_password: str | None = None
    admin_full_name: str = "Administrateur Commune"

    qr_private_key_path: str = "/app/keys/qr_private.pem"
    qr_public_key_path: str = "/app/keys/qr_public.pem"

    expiring_soon_days: int = 30
    # Nombre de véhicules du registre de démonstration (0 = tout le recensement, ~14 000).
    # Les analyses utilisent toujours le recensement complet.
    registry_size: int = Field(180, ge=0)

    llm_provider: str = "none"
    llm_api_key: str | None = None
    llm_model: str | None = None
    llm_base_url: str | None = None  # vide = https://api.openai.com/v1
    llm_fallback_models: str = ""  # modèles de secours si le quota du premier est atteint, séparés par des virgules
    tts_provider: str = "none"
    tts_url: str | None = None

    @field_validator("jwt_secret")
    @classmethod
    def refuse_placeholder_secret(cls, v: str) -> str:
        if v.startswith("change-me"):
            raise ValueError("JWT_SECRET n'a pas été changé dans .env")
        return v

    @property
    def cors_origin_list(self) -> list[str]:
        return [o.strip() for o in self.cors_origins.split(",") if o.strip()]

    @property
    def is_production(self) -> bool:
        return self.app_env == "production"


@lru_cache
def get_settings() -> Settings:
    return Settings()
