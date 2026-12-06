"""Two-person Live Interpreter REST and WebSocket endpoints."""

import asyncio
import base64
import binascii
from typing import Any, Dict

from fastapi import APIRouter, Depends, HTTPException, WebSocket, WebSocketDisconnect

from app.config import CODE_TO_LANGUAGE_MAP, LANGUAGE_CODE_MAP, LANGUAGES, MAX_AUDIO_BYTES
from app.database.db import record_interaction
from app.schemas.models import InterpreterTurnRequest
from app.services.ai_service import (
    detect_language,
    transcribe_audio_bytes,
    translate_text_contextually,
)
from app.utils.security import enforce_rate_limit, logger

router = APIRouter(tags=["Live Interpreter"])


def _resolve_language(value: str) -> str:
    if value in LANGUAGES:
        return value
    mapped = CODE_TO_LANGUAGE_MAP.get(value)
    if mapped:
        return mapped
    raise HTTPException(status_code=400, detail=f"Unsupported language: {value}")


async def _run_interpreter_turn(payload: InterpreterTurnRequest) -> Dict[str, Any]:
    source_lang = _resolve_language(payload.source_language)
    target_lang = _resolve_language(payload.target_language)

    transcript = (payload.text or "").strip()
    detected_language = source_lang
    confidence = "high"

    if payload.audio_base64:
        base_mime = payload.mime_type.split(";")[0].strip().lower()
        raw_b64 = payload.audio_base64.split(",", 1)[1] if "," in payload.audio_base64 and payload.audio_base64.startswith("data:") else payload.audio_base64
        try:
            audio_bytes = base64.b64decode(raw_b64, validate=True)
        except (binascii.Error, ValueError) as exc:
            raise HTTPException(status_code=400, detail="Invalid audio data") from exc
        if len(audio_bytes) > MAX_AUDIO_BYTES:
            raise HTTPException(status_code=413, detail="Audio exceeds 10 MB limit")

        stt = await asyncio.to_thread(transcribe_audio_bytes, audio_bytes, base_mime, source_lang)
        transcript = stt["transcript"]
        if stt["detected_language"] in LANGUAGES:
            detected_language = stt["detected_language"]
        confidence = stt["confidence"]
    else:
        if not transcript:
            raise HTTPException(status_code=400, detail="Provide spoken audio or text for interpretation")
        det = await asyncio.to_thread(detect_language, transcript)
        if det["detected_language"] in LANGUAGES:
            detected_language = det["detected_language"]
        confidence = det["confidence"]

    if not transcript:
        raise HTTPException(status_code=422, detail="No speech detected in audio")

    translation = await asyncio.to_thread(
        translate_text_contextually,
        transcript,
        target_lang,
        detected_language if detected_language in LANGUAGES else source_lang,
    )

    conv_id = payload.conversation_id
    msg_id = None
    if payload.include_history:
        saved = await asyncio.to_thread(
            record_interaction,
            conversation_id=payload.conversation_id,
            entry_type="interpreter",
            original_text=transcript,
            detected_language=detected_language,
            detected_code=LANGUAGE_CODE_MAP.get(detected_language),
            detection_confidence=confidence,
            corrected_text=None,
            source_language=source_lang,
            target_language=target_lang,
            response_text=translation["translated_text"],
            speaker_label=payload.speaker_label,
        )
        conv_id = saved["conversation_id"]
        msg_id = saved["message_id"]

    return {
        "speaker_label": payload.speaker_label,
        "source_language": source_lang,
        "target_language": target_lang,
        "detected_language": detected_language,
        "detection_confidence": confidence,
        "original_text": transcript,
        "translated_text": translation["translated_text"],
        "conversation_id": conv_id,
        "message_id": msg_id,
    }


@router.post("/interpreter/turn", dependencies=[Depends(enforce_rate_limit)])
async def interpret_turn(request: InterpreterTurnRequest):
    return await _run_interpreter_turn(request)


@router.websocket("/ws/interpreter")
async def interpreter_websocket(websocket: WebSocket):
    """Real-time WebSocket bridge for two-person Live Interpreter turns."""
    await websocket.accept()
    await websocket.send_json({"event": "connected", "status": "ready"})

    try:
        while True:
            data = await websocket.receive_json()
            action = data.get("action", "interpret")

            if action == "ping":
                await websocket.send_json({"event": "pong"})
                continue

            try:
                turn_req = InterpreterTurnRequest(
                    text=data.get("text"),
                    audio_base64=data.get("audio_base64"),
                    mime_type=data.get("mime_type", "audio/webm"),
                    speaker_label=data.get("speaker_label", "Person A"),
                    source_language=data.get("source_language", "English"),
                    target_language=data.get("target_language", "Malayalam"),
                    conversation_id=data.get("conversation_id"),
                    include_history=bool(data.get("include_history", True)),
                )
                await websocket.send_json(
                    {
                        "event": "processing",
                        "speaker_label": turn_req.speaker_label,
                    }
                )
                result = await _run_interpreter_turn(turn_req)
                await websocket.send_json({"event": "interpretation", **result})
            except HTTPException as exc:
                await websocket.send_json(
                    {
                        "event": "error",
                        "status_code": exc.status_code,
                        "detail": exc.detail,
                    }
                )
            except Exception as exc:
                logger.error("WebSocket interpreter error: %s", exc)
                await websocket.send_json(
                    {
                        "event": "error",
                        "status_code": 500,
                        "detail": "Live interpretation failed. Please try again.",
                    }
                )
    except WebSocketDisconnect:
        logger.info("Interpreter WebSocket client disconnected")
