
import io
import re
import threading

import numpy as np
import scipy.io.wavfile
import torch

from transformers import VitsModel, AutoTokenizer


class MalagasyTTS:

    def __init__(self, model_path="models/mms-tts-mlg/mms-tts-mlg"):

        self.device = "cpu"

        print("Chargement du tokenizer...")
        self.tokenizer = AutoTokenizer.from_pretrained(model_path)

        print("Chargement du modèle MMS-TTS-MLG...")
        self.model = VitsModel.from_pretrained(model_path)

        self.model.to(self.device)
        self.model.eval()

        self.sampling_rate = self.model.config.sampling_rate

        self.lock = threading.Lock()

        # Pause fixe après chaque segment
        self.pause_duration = 0.15

        print("Modèle TTS prêt !")

    def generate(self, texte):

        if not texte or not texte.strip():
            raise ValueError("Le texte ne peut pas être vide.")

        if len(texte) > 2000:
            raise ValueError("Le texte dépasse 2000 caractères.")

        pauses = {
            ",": 0.15,
            ";": 0.15,
            ":": 0.15,
            ".": 0.15,
            "!": 0.15,
            "?": 0.15,
        }

        segments = [
            s.strip()
            for s in re.findall(
                r"[^,.;:!?]+[,.;:!?]?",
                texte
            )
            if s.strip()
        ]

        segments_audio = []

        with self.lock:
            with torch.inference_mode():

                for i, seg in enumerate(segments):

                    dernier_car = (
                        seg[-1]
                        if seg[-1] in pauses
                        else "."
                    )

                    duree_pause = pauses[dernier_car]

                    texte_propre = re.sub(
                        r"[,.;:!?]+$",
                        "",
                        seg
                    ).strip()

                    if not texte_propre:
                        continue

                    inputs = self.tokenizer(
                        texte_propre,
                        return_tensors="pt"
                    ).to(self.device)

                    waveform = self.model(**inputs).waveform

                    audio = waveform.squeeze().cpu().numpy()

                    segments_audio.append(audio)

                    # Pause après chaque segment sauf le dernier
                    if i < len(segments) - 1:

                        silence = np.zeros(
                            int(self.sampling_rate * duree_pause),
                            dtype=np.float32
                        )

                        segments_audio.append(silence)

        if not segments_audio:
            raise ValueError("Aucun texte valide à synthétiser.")

        audio_complet = np.concatenate(segments_audio)

        max_val = np.max(np.abs(audio_complet))

        if max_val > 0:
            audio_complet = audio_complet / max_val

        audio_int16 = (
            audio_complet * 32767
        ).astype(np.int16)

        buffer = io.BytesIO()

        scipy.io.wavfile.write(
            buffer,
            rate=self.sampling_rate,
            data=audio_int16
        )

        buffer.seek(0)

        return buffer
