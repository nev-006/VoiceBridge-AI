"""Edge TTS speech generation, voice catalog, and temporary file cleanup."""

import re
import time
import uuid
from pathlib import Path
from typing import Dict, List

import edge_tts

from app.config import AUDIO_DIR, AUDIO_TTL_SECONDS
from app.utils.security import logger

AUDIO_DIR.mkdir(parents=True, exist_ok=True)

VOICE_MAP: Dict[str, Dict[str, str]] = {
    "English": {
        "Male": "en-US-GuyNeural",
        "Female": "en-US-JennyNeural",
    },
    "Malayalam": {
        "Male": "ml-IN-MidhunNeural",
        "Female": "ml-IN-SobhanaNeural",
    },
    "Hindi": {
        "Male": "hi-IN-MadhurNeural",
        "Female": "hi-IN-SwaraNeural",
    },
    "Tamil": {
        "Male": "ta-IN-ValluvarNeural",
        "Female": "ta-IN-PallaviNeural",
    },
    "Telugu": {
        "Male": "te-IN-MohanNeural",
        "Female": "te-IN-ShrutiNeural",
    },
    "Kannada": {
        "Male": "kn-IN-GaganNeural",
        "Female": "kn-IN-SapnaNeural",
    },
    "Bengali": {
        "Male": "bn-IN-BashkarNeural",
        "Female": "bn-IN-TanishaaNeural",
    },
    "Marathi": {
        "Male": "mr-IN-ManoharNeural",
        "Female": "mr-IN-AarohiNeural",
    },
    "Arabic": {
        "Male": "ar-SA-HamedNeural",
        "Female": "ar-SA-ZariyahNeural",
    },
    "French": {
        "Male": "fr-FR-YvesNeural",
        "Female": "fr-FR-YvetteNeural",
    },
}

_RATE_PATTERN = re.compile(r"^[+-]\d{1,2}%$")


def normalize_rate(rate: str) -> str:
    """Validate and clamp Edge TTS speaking rate string (e.g., '+10%', '-15%')."""
    if not isinstance(rate, str) or not _RATE_PATTERN.match(rate.strip()):
        return "+10%"
    numeric = int(rate.strip()[:-1])
    clamped = max(-40, min(50, numeric))
    sign = "+" if clamped >= 0 else ""
    return f"{sign}{clamped}%"


def cleanup_old_audio_files(max_age_seconds: int = AUDIO_TTL_SECONDS) -> int:
    """Delete expired generated MP3 files to prevent unbounded disk growth."""
    if not AUDIO_DIR.exists():
        return 0
    now = time.time()
    removed = 0
    for item in AUDIO_DIR.glob("*.mp3"):
        try:
            if now - item.stat().st_mtime >= max_age_seconds:
                item.unlink(missing_ok=True)
                removed += 1
        except OSError as exc:
            logger.warning("Failed removing stale audio file %s: %s", item.name, exc)
    return removed


def get_voice_catalog() -> List[Dict[str, str]]:
    """Return all configured neural voices across the 10 supported languages."""
    catalog: List[Dict[str, str]] = []
    for language, voices in VOICE_MAP.items():
        catalog.append(
            {
                "language": language,
                "male_voice": voices["Male"],
                "female_voice": voices["Female"],
            }
        )
    return catalog


async def generate_speech(
    text: str,
    language: str,
    gender: str,
    rate: str = "+10%",
) -> Path:
    """Generate an MP3 speech file using Edge TTS and return its absolute Path."""
    voice = VOICE_MAP.get(language, {}).get(gender)
    if not voice:
        raise ValueError("Voice not available for this language and gender")

    cleanup_old_audio_files()

    safe_rate = normalize_rate(rate)
    filename = f"{uuid.uuid4()}.mp3"
    filepath = AUDIO_DIR / filename

    communicate = edge_tts.Communicate(
        text,
        voice,
        rate=safe_rate,
    )
    await communicate.save(str(filepath))
    return filepath
