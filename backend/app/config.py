"""Centralized configuration and language catalog for VoiceBridge AI."""

import os
from pathlib import Path
from dotenv import load_dotenv

BASE_DIR = Path(__file__).resolve().parent.parent
load_dotenv(BASE_DIR / ".env")

APP_NAME = "VoiceBridge AI"
APP_VERSION = "2.0.0"
APP_DESCRIPTION = "Intelligent Multilingual Voice Communication Platform"

GEMINI_API_KEY = os.getenv("GEMINI_API_KEY", "")
GEMINI_MODEL = os.getenv("GEMINI_MODEL", "gemini-2.5-flash")
GEMINI_TIMEOUT_SECONDS = int(os.getenv("GEMINI_TIMEOUT_SECONDS", "30"))

AUDIO_DIR = BASE_DIR / "generated_audio"
AUDIO_DIR.mkdir(parents=True, exist_ok=True)
AUDIO_TTL_SECONDS = int(os.getenv("AUDIO_TTL_SECONDS", "1800"))

DB_DIR = BASE_DIR / "data"
DB_DIR.mkdir(parents=True, exist_ok=True)
DB_PATH = Path(os.getenv("VOICEBRIDGE_DB_PATH", str(DB_DIR / "voicebridge.db")))

MAX_TEXT_LENGTH = 5000
MAX_AUDIO_BYTES = 10 * 1024 * 1024  # 10 MB

ALLOWED_ORIGINS = [
    origin.strip()
    for origin in os.getenv(
        "ALLOWED_ORIGINS",
        "http://localhost:5173,http://127.0.0.1:5173,http://localhost:5174,http://127.0.0.1:5174",
    ).split(",")
    if origin.strip()
]

RATE_LIMIT_REQUESTS = int(os.getenv("RATE_LIMIT_REQUESTS", "60"))
RATE_LIMIT_WINDOW_SECONDS = int(os.getenv("RATE_LIMIT_WINDOW_SECONDS", "60"))

LANGUAGE_CATALOG = [
    {
        "name": "English",
        "code": "en-US",
        "native_name": "English",
        "script": "Latin",
        "flag": "🇺🇸",
        "region": "Global",
        "browser_stt_support": "High",
    },
    {
        "name": "Malayalam",
        "code": "ml-IN",
        "native_name": "മലയാളം",
        "script": "Malayalam",
        "flag": "🇮🇳",
        "region": "India (Kerala)",
        "browser_stt_support": "Partial (AI fallback ready)",
    },
    {
        "name": "Hindi",
        "code": "hi-IN",
        "native_name": "हिन्दी",
        "script": "Devanagari",
        "flag": "🇮🇳",
        "region": "India",
        "browser_stt_support": "High",
    },
    {
        "name": "Tamil",
        "code": "ta-IN",
        "native_name": "தமிழ்",
        "script": "Tamil",
        "flag": "🇮🇳",
        "region": "India / Sri Lanka",
        "browser_stt_support": "Moderate (AI fallback ready)",
    },
    {
        "name": "Telugu",
        "code": "te-IN",
        "native_name": "తెలుగు",
        "script": "Telugu",
        "flag": "🇮🇳",
        "region": "India",
        "browser_stt_support": "Moderate (AI fallback ready)",
    },
    {
        "name": "Kannada",
        "code": "kn-IN",
        "native_name": "ಕನ್ನಡ",
        "script": "Kannada",
        "flag": "🇮🇳",
        "region": "India",
        "browser_stt_support": "Moderate (AI fallback ready)",
    },
    {
        "name": "Bengali",
        "code": "bn-IN",
        "native_name": "বাংলা",
        "script": "Bengali",
        "flag": "🇮🇳",
        "region": "India / Bangladesh",
        "browser_stt_support": "Moderate (AI fallback ready)",
    },
    {
        "name": "Marathi",
        "code": "mr-IN",
        "native_name": "मराठी",
        "script": "Devanagari",
        "flag": "🇮🇳",
        "region": "India",
        "browser_stt_support": "Moderate (AI fallback ready)",
    },
    {
        "name": "Arabic",
        "code": "ar-SA",
        "native_name": "العربية",
        "script": "Arabic",
        "flag": "🇸🇦",
        "region": "Middle East & North Africa",
        "browser_stt_support": "High",
    },
    {
        "name": "French",
        "code": "fr-FR",
        "native_name": "Français",
        "script": "Latin",
        "flag": "🇫🇷",
        "region": "France / Global",
        "browser_stt_support": "High",
    },
]

LANGUAGES = [item["name"] for item in LANGUAGE_CATALOG]
LANGUAGE_CODE_MAP = {item["name"]: item["code"] for item in LANGUAGE_CATALOG}
CODE_TO_LANGUAGE_MAP = {item["code"]: item["name"] for item in LANGUAGE_CATALOG}
