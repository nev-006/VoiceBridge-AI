"""Pydantic request and response schemas for VoiceBridge AI."""

from typing import List, Optional
from pydantic import BaseModel, Field


class MessageRequest(BaseModel):
    text: str = Field(..., min_length=1, max_length=5000)
    target_language: str = "English"
    source_language: Optional[str] = None
    conversation_id: Optional[str] = None


class TranslateRequest(BaseModel):
    text: str = Field(..., min_length=1, max_length=5000)
    target_language: str = "English"
    source_language: Optional[str] = None
    conversation_id: Optional[str] = None


class TTSRequest(BaseModel):
    text: str = Field(..., min_length=1, max_length=5000)
    language: str = "English"
    gender: str = "Female"
    rate: str = "+10%"


class DetectLanguageRequest(BaseModel):
    text: str = Field(..., min_length=1, max_length=5000)


class SpeechToTextRequest(BaseModel):
    audio_base64: str = Field(..., min_length=4)
    mime_type: str = "audio/webm"
    language: Optional[str] = None


class InterpreterTurnRequest(BaseModel):
    text: Optional[str] = Field(default=None, max_length=5000)
    audio_base64: Optional[str] = None
    mime_type: str = "audio/webm"
    speaker_label: str = "Person A"
    source_language: str = "English"
    target_language: str = "Malayalam"
    conversation_id: Optional[str] = None
    include_history: bool = True


class ConversationMessageItem(BaseModel):
    id: str
    conversation_id: str
    entry_type: str
    original_text: str
    detected_language: Optional[str] = None
    detected_code: Optional[str] = None
    detection_confidence: Optional[str] = None
    corrected_text: Optional[str] = None
    target_language: str
    response_text: str
    speaker_label: Optional[str] = None
    created_at: str


class ConversationSummary(BaseModel):
    id: str
    title: str
    source_language: str
    target_language: str
    created_at: str
    updated_at: str
    message_count: int
    last_preview: Optional[str] = None
    last_entry_type: Optional[str] = None


class ConversationDetail(BaseModel):
    id: str
    title: str
    source_language: str
    target_language: str
    created_at: str
    updated_at: str
    messages: List[ConversationMessageItem]


class VoiceActionRequest(BaseModel):
    text: str = Field(..., min_length=1, max_length=5000)
    target_language: str = "English"
    tone: str = "Professional"
    channel: str = "WhatsApp"
    conversation_id: Optional[str] = None


class PodcastRequest(BaseModel):
    topic: str = Field(..., min_length=2, max_length=3000)
    target_language: str = "English"
    style: str = "Conversational"
    turns: int = Field(default=6, ge=2, le=12)
    sentences_per_turn: int = Field(default=2, ge=1, le=5)
    conversation_id: Optional[str] = None
