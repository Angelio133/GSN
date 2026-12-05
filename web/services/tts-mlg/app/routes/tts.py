
from fastapi import APIRouter, HTTPException
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field

router = APIRouter(prefix="/api/tts", tags=["TTS"])

# L'instance sera initialisée au démarrage de l'application.
tts_service = None


class TTSRequest(BaseModel):
    text: str = Field(
        min_length=1,
        max_length=2000,
        description="Texte en malagasy à convertir en audio"
    )


def set_tts_service(service):
    global tts_service
    tts_service = service


@router.post("/generate")
def generate_audio(request: TTSRequest):

    if tts_service is None:
        raise HTTPException(
            status_code=503,
            detail="Le service TTS n'est pas encore prêt."
        )

    try:
        audio_buffer = tts_service.generate(request.text)

        return StreamingResponse(
            audio_buffer,
            media_type="audio/wav",
            headers={
                "Content-Disposition": 'inline; filename="malagasy.wav"'
            }
        )

    except ValueError as error:
        raise HTTPException(
            status_code=400,
            detail=str(error)
        )

    except Exception as error:
        print("Erreur TTS :", repr(error))

        raise HTTPException(
            status_code=500,
            detail="Erreur pendant la génération audio."
        )
