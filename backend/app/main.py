import os
import json
import asyncio
import logging
import tempfile
import numpy as np

from pathlib import Path
from fastapi import (
    FastAPI,
    UploadFile,
    File,
    HTTPException,
    WebSocket,
    WebSocketDisconnect,
)

from app.services.speech_service import SpeechRecognitionService


# ==================================================
# APPLICATION CONFIGURATION
# ==================================================

logging.basicConfig(level=logging.INFO)
logger = logging.getLogger(__name__)

app = FastAPI(
    title="Real-Time Speech-to-Text API",
    description="Progressive speech recognition using Faster-Whisper",
    version="3.1.0",
)

speech_service = None


# ==================================================
# LOAD WHISPER MODELS
# ==================================================

@app.on_event("startup")
def load_model():
    global speech_service

    logger.info("Loading Whisper models...")
    speech_service = SpeechRecognitionService()
    logger.info("Whisper models loaded successfully")


# ==================================================
# BASIC ROUTES
# ==================================================

@app.get("/")
def home():
    return {"message": "Speech-to-Text API is running"}


@app.get("/health")
def health():
    return {
        "status": "healthy",
        "models_loaded": speech_service is not None,
    }


# ==================================================
# FILE-BASED TRANSCRIPTION
# ==================================================

@app.post("/transcribe")
def transcribe_audio(file: UploadFile = File(...)):
    if speech_service is None:
        raise HTTPException(
            status_code=503,
            detail="Whisper models are not loaded",
        )

    allowed_extensions = {
        ".wav", ".mp3", ".m4a", ".webm", ".ogg", ".flac"
    }
    extension = Path(file.filename or "").suffix.lower()

    if extension not in allowed_extensions:
        raise HTTPException(
            status_code=400,
            detail="Unsupported audio format",
        )

    temp_path = None

    try:
        with tempfile.NamedTemporaryFile(
            delete=False,
            suffix=extension,
        ) as temp_file:
            temp_path = temp_file.name

            while chunk := file.file.read(1024 * 1024):
                temp_file.write(chunk)

        result = speech_service.transcribe(temp_path)

        return {
            "success": True,
            "filename": file.filename,
            "transcription": result["text"],
            "language": result["language"],
            "language_probability": result["language_probability"],
        }

    except Exception as exc:
        logger.exception("File transcription failed")
        raise HTTPException(
            status_code=500,
            detail=f"Transcription failed: {str(exc)}",
        )

    finally:
        if temp_path and os.path.exists(temp_path):
            os.remove(temp_path)
        file.file.close()


# ==================================================
# PROGRESSIVE INTERIM TRANSCRIPTION WORKER
# ==================================================

async def interim_transcription_worker(
    websocket: WebSocket,
    complete_audio: bytearray,
    state: dict,
    stop_event: asyncio.Event,
    send_lock: asyncio.Lock,
):
    """
    Periodically transcribe a snapshot of ALL audio received so far.

    The interim transcript is a replaceable preview, not an append-only
    fragment. This avoids duplicate words and incorrect overlap merging
    from sliding audio windows. The final Large V3 Turbo pass remains
    authoritative and replaces this preview.
    """

    sample_rate = 16000
    minimum_audio_seconds = 3.0
    interim_interval_seconds = 3.0
    minimum_samples = int(sample_rate * minimum_audio_seconds)

    last_processed_sample = 0

    logger.info("Interim transcription worker started")

    try:
        while not stop_event.is_set():
            try:
                await asyncio.wait_for(
                    stop_event.wait(),
                    timeout=interim_interval_seconds,
                )
                break
            except asyncio.TimeoutError:
                pass

            if stop_event.is_set():
                break

            current_samples = state["total_samples"]

            if current_samples < minimum_samples:
                continue

            if current_samples <= last_processed_sample:
                continue

            # Snapshot the complete recording so far. There is no await
            # between reading the sample count and copying the bytearray.
            audio_snapshot_bytes = bytes(complete_audio)
            snapshot_samples = len(audio_snapshot_bytes) // 2

            if snapshot_samples < minimum_samples:
                continue

            last_processed_sample = snapshot_samples

            audio_snapshot = (
                np.frombuffer(
                    audio_snapshot_bytes,
                    dtype="<i2",
                ).astype(np.float32) / 32768.0
            )

            duration = len(audio_snapshot) / sample_rate

            logger.info(
                "Running cumulative interim transcription: %.2f seconds",
                duration,
            )

            # The lightweight Base English model is used only for preview.
            # Run inference in a worker thread so audio reception continues.
            interim_result = await asyncio.to_thread(
                speech_service.transcribe_interim_audio_array,
                audio_snapshot,
            )

            # If the user stopped while inference was running, discard this
            # preview. The final model will process the complete recording.
            if stop_event.is_set():
                break

            preview_text = interim_result.get("text", "").strip()

            if not preview_text:
                continue

            async with send_lock:
                await websocket.send_json({
                    "type": "transcription_update",
                    "text": preview_text,
                    "language": interim_result.get("language", "en"),
                    "language_probability": interim_result.get(
                        "language_probability", 0.0
                    ),
                    "model": "base.en",
                    "is_final": False,
                    "duration_seconds": duration,
                })

            logger.info(
                "Interim preview updated (%.2f seconds): %s",
                duration,
                preview_text,
            )

    except asyncio.CancelledError:
        logger.info("Interim transcription worker cancelled")
        raise

    except Exception:
        logger.exception("Interim transcription worker failed")

        if not stop_event.is_set():
            try:
                async with send_lock:
                    await websocket.send_json({
                        "type": "warning",
                        "message": "Live preview is temporarily unavailable. "
                                   "The final transcription will still run.",
                    })
            except Exception:
                pass

    finally:
        logger.info("Interim transcription worker stopped")


# ==================================================
# REAL-TIME WEBSOCKET TRANSCRIPTION
# ==================================================

@app.websocket("/ws/transcribe")
async def websocket_transcribe(websocket: WebSocket):
    await websocket.accept()
    logger.info("WebSocket client connected")

    if speech_service is None:
        await websocket.send_json({
            "type": "error",
            "message": "Whisper models are not loaded",
        })
        await websocket.close(code=1011)
        return

    sample_rate = 16000
    max_recording_seconds = 300
    max_samples = sample_rate * max_recording_seconds

    # Store every sample. The final Large V3 Turbo pass uses this exact
    # complete recording, independent of the interim preview.
    complete_audio = bytearray()

    state = {"total_samples": 0}
    stop_event = asyncio.Event()
    send_lock = asyncio.Lock()
    worker_task = None

    try:
        async with send_lock:
            await websocket.send_json({
                "type": "connected",
                "message": "Audio streaming connection established",
            })

        worker_task = asyncio.create_task(
            interim_transcription_worker(
                websocket,
                complete_audio,
                state,
                stop_event,
                send_lock,
            )
        )

        while True:
            message = await websocket.receive()

            if message["type"] == "websocket.disconnect":
                logger.info("Client disconnected before finalization")
                break

            # ------------------------------------------
            # CONTROL MESSAGES
            # ------------------------------------------

            text_message = message.get("text")

            if text_message:
                try:
                    if text_message.strip().upper() == "END_OF_AUDIO":
                        control = {"type": "end_of_audio"}
                    else:
                        control = json.loads(text_message)
                except json.JSONDecodeError:
                    logger.warning(
                        "Invalid WebSocket control message: %s",
                        text_message,
                    )
                    continue

                if control.get("type") != "end_of_audio":
                    continue

                logger.info("Received END_OF_AUDIO from frontend")

                # Stop further interim scheduling and wait for any active
                # Base model inference to finish before using the model
                # for the final Large V3 Turbo inference.
                stop_event.set()

                if worker_task is not None:
                    logger.info("Waiting for interim transcription worker")
                    await worker_task

                total_samples = state["total_samples"]

                if total_samples == 0:
                    async with send_lock:
                        await websocket.send_json({
                            "type": "error",
                            "message": "No audio was received",
                        })
                    break

                duration = total_samples / sample_rate
                logger.info(
                    "Starting final transcription for %.2f seconds",
                    duration,
                )

                final_audio = (
                    np.frombuffer(
                        bytes(complete_audio),
                        dtype="<i2",
                    ).astype(np.float32) / 32768.0
                )

                logger.info(
                    "Running Large V3 Turbo on complete recording"
                )

                final_result = await asyncio.to_thread(
                    speech_service.transcribe_final_audio_array,
                    final_audio,
                )

                async with send_lock:
                    await websocket.send_json({
                        "type": "final_transcription",
                        "text": final_result["text"],
                        "language": final_result["language"],
                        "language_probability": final_result[
                            "language_probability"
                        ],
                        "duration_seconds": duration,
                        "model": "large-v3-turbo",
                        "is_final": True,
                    })

                logger.info(
                    "Final transcription completed: %s",
                    final_result["text"],
                )
                logger.info("Final transcription delivered to frontend")
                break

            # ------------------------------------------
            # BINARY PCM16 AUDIO
            # ------------------------------------------

            audio_bytes = message.get("bytes")

            if audio_bytes is None:
                continue

            if len(audio_bytes) % 2 != 0:
                logger.warning("Ignoring invalid PCM16 audio packet")
                continue

            samples = np.frombuffer(audio_bytes, dtype="<i2")

            if len(samples) == 0:
                continue

            if state["total_samples"] + len(samples) > max_samples:
                stop_event.set()

                async with send_lock:
                    await websocket.send_json({
                        "type": "error",
                        "message": "Maximum recording duration reached",
                    })
                break

            complete_audio.extend(audio_bytes)
            state["total_samples"] += len(samples)

            duration = state["total_samples"] / sample_rate
            previous_duration = (
                state["total_samples"] - len(samples)
            ) / sample_rate

            if int(duration) != int(previous_duration):
                logger.info("Audio received: %.2f seconds", duration)

    except WebSocketDisconnect:
        logger.info("WebSocket client disconnected")

    except Exception:
        logger.exception("WebSocket transcription failed")

        try:
            async with send_lock:
                await websocket.send_json({
                    "type": "error",
                    "message": "WebSocket transcription failed",
                })
        except Exception:
            pass

    finally:
        stop_event.set()

        if worker_task is not None and not worker_task.done():
            try:
                await worker_task
            except Exception:
                logger.exception("Error while stopping interim worker")

        logger.info("WebSocket session ended")

        try:
            await websocket.close(code=1000)
        except Exception:
            pass
