"""AI Assistant, translation, language detection, STT, and TTS endpoints."""

import asyncio
import base64
import binascii

from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import FileResponse

from app.config import CODE_TO_LANGUAGE_MAP, LANGUAGES, MAX_AUDIO_BYTES
from app.database.db import (
    get_conversation_detail,
    log_activity,
    record_interaction,
)
from app.schemas.models import (
    DetectLanguageRequest,
    MessageRequest,
    PodcastRequest,
    SpeechToTextRequest,
    TTSRequest,
    TranslateRequest,
    VoiceActionRequest,
)
from app.services.ai_service import (
    compose_voice_actions,
    detect_language,
    generate_podcast_dialogue,
    process_assistant_message,
    transcribe_audio_bytes,
    translate_text_contextually,
)
from app.tts import generate_speech, get_voice_catalog
from app.utils.security import enforce_rate_limit

router = APIRouter(tags=["AI & Speech"])

_ALLOWED_AUDIO_MIMES = {
    "audio/webm",
    "audio/wav",
    "audio/wave",
    "audio/x-wav",
    "audio/mp3",
    "audio/mpeg",
    "audio/ogg",
    "audio/mp4",
    "audio/m4a",
}


def _normalize_language_hint(value: str | None) -> str | None:
    if not value:
        return None
    if value in LANGUAGES:
        return value
    return CODE_TO_LANGUAGE_MAP.get(value)


@router.post("/message", dependencies=[Depends(enforce_rate_limit)])
async def send_message(request: MessageRequest):
    if not request.text.strip():
        raise HTTPException(status_code=400, detail="Message cannot be empty")
    if request.target_language not in LANGUAGES:
        raise HTTPException(status_code=400, detail="Unsupported target language")

    recent_history = None
    if request.conversation_id:
        detail = await asyncio.to_thread(get_conversation_detail, request.conversation_id)
        if detail:
            recent_history = detail.get("messages", [])

    ai_result = await asyncio.to_thread(
        process_assistant_message,
        request.text,
        request.target_language,
        recent_history,
    )

    source_lang = (
        _normalize_language_hint(request.source_language)
        or (
            ai_result["detected_language"]
            if ai_result["detected_language"] in LANGUAGES
            else "English"
        )
    )

    saved = await asyncio.to_thread(
        record_interaction,
        conversation_id=request.conversation_id,
        entry_type="assistant",
        original_text=request.text,
        detected_language=ai_result["detected_language"],
        detected_code=ai_result["detected_code"],
        detection_confidence=ai_result["detection_confidence"],
        corrected_text=ai_result["corrected_message"],
        source_language=source_lang,
        target_language=request.target_language,
        response_text=ai_result["response"],
    )

    return {
        "original_message": request.text,
        "detected_language": ai_result["detected_language"],
        "detected_code": ai_result["detected_code"],
        "detection_confidence": ai_result["detection_confidence"],
        "corrected_message": ai_result["corrected_message"],
        "target_language": request.target_language,
        "response": ai_result["response"],
        "conversation_id": saved["conversation_id"],
        "message_id": saved["message_id"],
    }


@router.post("/translate", dependencies=[Depends(enforce_rate_limit)])
async def translate_text(request: TranslateRequest):
    if not request.text.strip():
        raise HTTPException(status_code=400, detail="Text cannot be empty")
    if request.target_language not in LANGUAGES:
        raise HTTPException(status_code=400, detail="Unsupported target language")

    source_lang = _normalize_language_hint(request.source_language)
    result = await asyncio.to_thread(
        translate_text_contextually,
        request.text,
        request.target_language,
        source_lang,
    )

    saved = await asyncio.to_thread(
        record_interaction,
        conversation_id=request.conversation_id,
        entry_type="translation",
        original_text=request.text,
        detected_language=result["detected_source_language"],
        detected_code=None,
        detection_confidence=None,
        corrected_text=None,
        source_language=source_lang or result["detected_source_language"],
        target_language=request.target_language,
        response_text=result["translated_text"],
    )

    return {
        "original_text": request.text,
        "detected_source_language": result["detected_source_language"],
        "target_language": request.target_language,
        "translated_text": result["translated_text"],
        "conversation_id": saved["conversation_id"],
        "message_id": saved["message_id"],
    }


@router.post("/detect-language", dependencies=[Depends(enforce_rate_limit)])
async def detect_text_language(request: DetectLanguageRequest):
    if not request.text.strip():
        raise HTTPException(status_code=400, detail="Text cannot be empty")
    return await asyncio.to_thread(detect_language, request.text)


@router.post("/speech-to-text", dependencies=[Depends(enforce_rate_limit)])
async def speech_to_text(request: SpeechToTextRequest):
    base_mime = request.mime_type.split(";")[0].strip().lower()
    if base_mime not in _ALLOWED_AUDIO_MIMES:
        raise HTTPException(status_code=400, detail="Unsupported audio MIME type")

    payload = request.audio_base64
    if "," in payload and payload.startswith("data:"):
        payload = payload.split(",", 1)[1]

    try:
        audio_bytes = base64.b64decode(payload, validate=True)
    except (binascii.Error, ValueError) as exc:
        raise HTTPException(status_code=400, detail="Invalid base64 audio payload") from exc

    if not audio_bytes:
        raise HTTPException(status_code=400, detail="Audio payload is empty")
    if len(audio_bytes) > MAX_AUDIO_BYTES:
        raise HTTPException(status_code=413, detail="Audio file exceeds 10 MB limit")

    language_hint = _normalize_language_hint(request.language)
    result = await asyncio.to_thread(
        transcribe_audio_bytes,
        audio_bytes,
        base_mime,
        language_hint,
    )

    await asyncio.to_thread(
        log_activity,
        "stt",
        result["detected_language"] if result["detected_language"] != "Unknown" else (language_hint or "Unknown"),
        None,
    )
    return result


@router.get("/voices")
def list_voices():
    return {"voices": get_voice_catalog()}


@router.post("/tts", dependencies=[Depends(enforce_rate_limit)])
async def text_to_speech(request: TTSRequest):
    if not request.text.strip():
        raise HTTPException(status_code=400, detail="Text is required")
    if request.language not in LANGUAGES:
        raise HTTPException(status_code=400, detail="Unsupported language")
    if request.gender not in ["Male", "Female"]:
        raise HTTPException(status_code=400, detail="Gender must be Male or Female")

    try:
        filepath = await generate_speech(
            request.text,
            request.language,
            request.gender,
            request.rate,
        )
        if not filepath.exists():
            raise HTTPException(status_code=500, detail="Generated audio file not found")

        await asyncio.to_thread(log_activity, "tts", request.language, request.language)
        return FileResponse(
            path=filepath,
            media_type="audio/mpeg",
            filename=filepath.name,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"Speech generation failed: {str(exc)}") from exc


@router.post("/voice-to-action", dependencies=[Depends(enforce_rate_limit)])
async def voice_to_action(request: VoiceActionRequest):
    if not request.text.strip():
        raise HTTPException(status_code=400, detail="Voice note text cannot be empty")
    if request.target_language not in LANGUAGES:
        raise HTTPException(status_code=400, detail="Unsupported target language")

    allowed_tones = {"Professional", "Polite", "Friendly", "Urgent"}
    allowed_channels = {"WhatsApp", "Email", "SMS", "Slack"}
    tone = request.tone if request.tone in allowed_tones else "Professional"
    channel = request.channel if request.channel in allowed_channels else "WhatsApp"

    result = await asyncio.to_thread(
        compose_voice_actions,
        request.text,
        request.target_language,
        tone,
        channel,
    )

    saved = await asyncio.to_thread(
        record_interaction,
        conversation_id=request.conversation_id,
        entry_type="voice_action",
        original_text=request.text,
        detected_language=result["detected_language"],
        detected_code=result["detected_code"],
        detection_confidence=None,
        corrected_text=result["cleaned_transcript"],
        source_language=(
            result["detected_language"]
            if result["detected_language"] in LANGUAGES
            else "English"
        ),
        target_language=request.target_language,
        response_text=result["draft_reply"],
    )

    return {
        **result,
        "conversation_id": saved["conversation_id"],
        "message_id": saved["message_id"],
    }


@router.post("/podcast", dependencies=[Depends(enforce_rate_limit)])
async def create_podcast(request: PodcastRequest):
    if not request.topic.strip():
        raise HTTPException(status_code=400, detail="Topic cannot be empty")
    if request.target_language not in LANGUAGES:
        raise HTTPException(status_code=400, detail="Unsupported target language")

    allowed_styles = {"Conversational", "Educational", "Interview", "Storytelling"}
    style = request.style if request.style in allowed_styles else "Conversational"

    result = await asyncio.to_thread(
        generate_podcast_dialogue,
        request.topic,
        request.target_language,
        style,
        request.turns,
        request.sentences_per_turn,
    )

    transcript_preview = "\n".join(
        f"{line['speaker']}: {line['text']}" for line in result["script"]
    )
    saved = await asyncio.to_thread(
        record_interaction,
        conversation_id=request.conversation_id,
        entry_type="podcast",
        original_text=request.topic,
        detected_language=request.target_language,
        detected_code=None,
        detection_confidence=None,
        corrected_text=result["title"],
        source_language=request.target_language,
        target_language=request.target_language,
        response_text=transcript_preview,
    )

    return {
        **result,
        "conversation_id": saved["conversation_id"],
        "message_id": saved["message_id"],
    }
