
from contextlib import asynccontextmanager

from fastapi import FastAPI

from app.services.tts_service import MalagasyTTS
from app.routes.tts import router, set_tts_service


@asynccontextmanager
async def lifespan(app: FastAPI):

    # Chargement unique du modèle au démarrage
    service = MalagasyTTS(
        model_path="models/mms-tts-mlg/mms-tts-mlg"
    )

    set_tts_service(service)

    yield

    set_tts_service(None)


app = FastAPI(
    title="Malagasy TTS API",
    description="API de synthèse vocale en malagasy utilisant MMS-TTS-MLG",
    version="1.0.0",
    lifespan=lifespan
)


app.include_router(router)


@app.get("/")
def home():
    return {
        "message": "Malagasy TTS API",
        "status": "running"
    }


@app.get("/health")
def health():
    return {
        "status": "healthy"
    }
