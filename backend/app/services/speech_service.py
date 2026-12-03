
import numpy as np
from faster_whisper import WhisperModel


class SpeechRecognitionService:

    def __init__(self):

        print("Loading Whisper models...")

        # ------------------------------------------
        # INTERIM MODEL: WHISPER BASE ENGLISH
        # ------------------------------------------

        print("Loading Whisper Base English...")

        self.interim_model = WhisperModel(
            "base.en",
            device="cpu",
            compute_type="int8",
            cpu_threads=2,
            num_workers=1
        )

        print("Whisper Base English loaded successfully!")

        # ------------------------------------------
        # FINAL MODEL: WHISPER LARGE V3 TURBO
        # ------------------------------------------

        print("Loading Whisper Large V3 Turbo...")

        self.final_model = WhisperModel(
            "large-v3-turbo",
            device="cpu",
            compute_type="int8",
            cpu_threads=4,
            num_workers=1
        )

        print("Whisper Large V3 Turbo loaded successfully!")

        # ------------------------------------------
        # SHARED CONFIGURATION
        # ------------------------------------------

        self.language = "en"

        self.initial_prompt = (
            "The speaker is speaking Indian English. "
            "The speaker's name is Atharva Khairnar."
        )

        print("All Whisper models loaded successfully!")

    # ==========================================
    # INTERIM TRANSCRIPTION
    # ==========================================

    def transcribe_interim_audio_array(
        self,
        audio: np.ndarray
    ):

        if audio is None or len(audio) == 0:
            return {
                "text": "",
                "language": "en",
                "language_probability": 0.0
            }

        segments, info = self.interim_model.transcribe(
            audio,
            language=self.language,
            beam_size=1,
            vad_filter=False,
            temperature=0.0,
            condition_on_previous_text=False
        )

        text = " ".join(
            segment.text.strip()
            for segment in segments
        ).strip()

        return {
            "text": text,
            "language": info.language,
            "language_probability": info.language_probability
        }

    # ==========================================
    # FINAL TRANSCRIPTION
    # ==========================================

    def transcribe_final_audio_array(
        self,
        audio: np.ndarray
    ):

        if audio is None or len(audio) == 0:
            return {
                "text": "",
                "language": "en",
                "language_probability": 0.0
            }

        segments, info = self.final_model.transcribe(
            audio,
            language=self.language,
            beam_size=3,
            initial_prompt=self.initial_prompt,
            vad_filter=False,
            temperature=0.0,
            condition_on_previous_text=False
        )

        text = " ".join(
            segment.text.strip()
            for segment in segments
        ).strip()

        return {
            "text": text,
            "language": info.language,
            "language_probability": info.language_probability
        }

    # ==========================================
    # FILE-BASED TRANSCRIPTION
    # ==========================================

    def transcribe(self, audio_path: str):

        segments, info = self.final_model.transcribe(
            audio_path,
            language=self.language,
            beam_size=3,
            initial_prompt=self.initial_prompt,
            vad_filter=False,
            temperature=0.0,
            condition_on_previous_text=False
        )

        text = " ".join(
            segment.text.strip()
            for segment in segments
        ).strip()

        return {
            "text": text,
            "language": info.language,
            "language_probability": info.language_probability
        }

    # ==========================================
    # BACKWARD COMPATIBILITY
    # ==========================================

    def transcribe_audio_array(
        self,
        audio: np.ndarray,
        beam_size: int = 1
    ):

        return self.transcribe_interim_audio_array(audio)
