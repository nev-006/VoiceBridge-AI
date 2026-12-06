"""FastAPI application entrypoint for VoiceBridge AI."""

from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.config import ALLOWED_ORIGINS, APP_DESCRIPTION, APP_NAME, APP_VERSION
from app.database.db import init_db
from app.routers import assistant, conversations, interpreter, system
from app.tts import cleanup_old_audio_files
from app.utils.security import logger


@asynccontextmanager
async def lifespan(_app: FastAPI):
    """Initialize SQLite storage and prune stale audio files on startup."""
    init_db()
    removed = cleanup_old_audio_files()
    logger.info("%s v%s started (cleaned %d stale audio files)", APP_NAME, APP_VERSION, removed)
    yield


app = FastAPI(
    title=APP_NAME,
    description=APP_DESCRIPTION,
    version=APP_VERSION,
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=ALLOWED_ORIGINS,
    allow_origin_regex=r"^https?://(localhost|127\.0\.0\.1|192\.168\.\d+\.\d+|10\.\d+\.\d+\.\d+)(:\d+)?$",
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(system.router)
app.include_router(assistant.router)
app.include_router(conversations.router)
app.include_router(interpreter.router)
