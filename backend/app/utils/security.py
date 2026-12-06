"""Logging, rate limiting, and validation utilities for VoiceBridge AI."""

from collections import defaultdict, deque
import logging
import time
from typing import Deque, Dict

from fastapi import HTTPException, Request

from app.config import RATE_LIMIT_REQUESTS, RATE_LIMIT_WINDOW_SECONDS

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s | %(levelname)s | %(name)s | %(message)s",
)
logger = logging.getLogger("voicebridge")


class SlidingWindowRateLimiter:
    """Simple in-memory sliding-window rate limiter keyed by client IP."""

    def __init__(self, max_requests: int, window_seconds: int) -> None:
        self.max_requests = max_requests
        self.window_seconds = window_seconds
        self._hits: Dict[str, Deque[float]] = defaultdict(deque)

    def check(self, key: str) -> None:
        now = time.monotonic()
        bucket = self._hits[key]
        cutoff = now - self.window_seconds
        while bucket and bucket[0] < cutoff:
            bucket.popleft()
        if len(bucket) >= self.max_requests:
            raise HTTPException(
                status_code=429,
                detail="Too many requests. Please wait a moment and try again.",
            )
        bucket.append(now)


rate_limiter = SlidingWindowRateLimiter(
    max_requests=RATE_LIMIT_REQUESTS,
    window_seconds=RATE_LIMIT_WINDOW_SECONDS,
)


async def enforce_rate_limit(request: Request) -> None:
    """FastAPI dependency that applies per-IP rate limiting."""
    client_ip = request.client.host if request.client else "unknown"
    rate_limiter.check(client_ip)
