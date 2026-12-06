"""System, health, language catalog, and project metadata routes."""

from fastapi import APIRouter

from app.config import (
    APP_DESCRIPTION,
    APP_NAME,
    APP_VERSION,
    LANGUAGE_CATALOG,
    LANGUAGES,
)
from app.services.ai_service import is_ai_configured

router = APIRouter(tags=["System"])


@router.get("/")
def home():
    return {
        "message": f"Welcome to {APP_NAME}",
        "status": "Running",
        "version": APP_VERSION,
    }


@router.get("/health")
def health():
    return {
        "status": "healthy",
        "backend": "FastAPI",
        "gemini": "Configured" if is_ai_configured() else "Not configured",
        "tts": "Edge TTS Ready",
        "database": "SQLite Connected",
        "version": APP_VERSION,
    }


@router.get("/languages")
def get_languages():
    return {
        "languages": LANGUAGES,
        "catalog": LANGUAGE_CATALOG,
        "total": len(LANGUAGES),
    }


@router.get("/project-info")
def project_info():
    return {
        "project": APP_NAME,
        "description": APP_DESCRIPTION,
        "version": APP_VERSION,
        "technologies": [
            "React",
            "Vite",
            "FastAPI",
            "Python",
            "Google Gemini AI",
            "Edge TTS",
            "SQLite",
            "WebSockets",
        ],
        "supported_languages": LANGUAGES,
    }


@router.get("/status")
def project_status():
    return {
        "project": APP_NAME,
        "status": "Operational",
        "version": APP_VERSION,
        "ai_integration": "Gemini connected" if is_ai_configured() else "Not configured",
        "tts_integration": "Edge TTS",
        "database_integration": "SQLite",
    }
