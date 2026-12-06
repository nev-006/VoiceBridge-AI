"""Automated backend unit & integration tests for VoiceBridge AI."""

import os
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

# Isolate test database before importing app modules
_TMP_DIR = tempfile.TemporaryDirectory()
os.environ["VOICEBRIDGE_DB_PATH"] = str(Path(_TMP_DIR.name) / "test_voicebridge.db")

from fastapi import HTTPException  # noqa: E402

from app.database.db import (  # noqa: E402
    clear_all_conversations,
    delete_conversation,
    get_analytics_summary,
    get_conversation_detail,
    init_db,
    list_conversations,
    record_interaction,
)
from app.main import app  # noqa: E402
from app.routers import interpreter as interpreter_router  # noqa: E402
from app.routers.assistant import list_voices  # noqa: E402
from app.routers.system import get_languages, health, home, project_info, project_status  # noqa: E402
from app.schemas.models import MessageRequest, TTSRequest, TranslateRequest  # noqa: E402
from app.services.ai_service import (  # noqa: E402
    _extract_json,
    compose_voice_actions,
    generate_podcast_dialogue,
    process_assistant_message,
)
from app.tts import get_voice_catalog, normalize_rate  # noqa: E402
from app.utils.security import SlidingWindowRateLimiter  # noqa: E402


class VoiceBridgeBackendTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        init_db()

    def setUp(self):
        clear_all_conversations()

    def test_app_routes_registered(self):
        paths = set(app.openapi()["paths"].keys())
        for route in interpreter_router.router.routes:
            if hasattr(route, "path"):
                paths.add(route.path)
        for expected in (
            "/",
            "/health",
            "/languages",
            "/project-info",
            "/status",
            "/message",
            "/translate",
            "/detect-language",
            "/speech-to-text",
            "/tts",
            "/voices",
            "/voice-to-action",
            "/podcast",
            "/conversations",
            "/analytics",
            "/interpreter/turn",
            "/ws/interpreter",
        ):
            self.assertIn(expected, paths)

    def test_system_endpoints(self):
        self.assertEqual(home()["status"], "Running")
        self.assertEqual(health()["status"], "healthy")
        self.assertEqual(project_status()["tts_integration"], "Edge TTS")
        self.assertEqual(len(project_info()["supported_languages"]), 10)
        langs = get_languages()
        self.assertEqual(langs["total"], 10)
        self.assertIn("Malayalam", langs["languages"])
        self.assertEqual(len(list_voices()["voices"]), 10)
        self.assertEqual(len(get_voice_catalog()), 10)

    def test_tts_rate_normalization(self):
        self.assertEqual(normalize_rate("+15%"), "+15%")
        self.assertEqual(normalize_rate("-90%"), "-40%")
        self.assertEqual(normalize_rate("+99%"), "+50%")
        self.assertEqual(normalize_rate("invalid"), "+10%")

    def test_rate_limiter(self):
        limiter = SlidingWindowRateLimiter(max_requests=2, window_seconds=60)
        limiter.check("127.0.0.1")
        limiter.check("127.0.0.1")
        with self.assertRaises(HTTPException) as ctx:
            limiter.check("127.0.0.1")
        self.assertEqual(ctx.exception.status_code, 429)

    def test_schema_validation(self):
        req = MessageRequest(text="Hello", target_language="Malayalam")
        self.assertEqual(req.target_language, "Malayalam")
        t_req = TranslateRequest(text="Hello", target_language="French")
        self.assertEqual(t_req.target_language, "French")
        tts_req = TTSRequest(text="Hello", language="English", gender="Female")
        self.assertEqual(tts_req.rate, "+10%")

    def test_extract_json_and_ai_service(self):
        parsed = _extract_json('```json\n{"detected_language": "English"}\n```')
        self.assertEqual(parsed["detected_language"], "English")

        with patch("app.services.ai_service._call_gemini") as mock_gemini:
            mock_gemini.return_value = (
                '{"detected_language": "English", "confidence": "high", '
                '"corrected_message": "Hello, how are you?", '
                '"response": "I am doing great!"}'
            )
            result = process_assistant_message("Helo how r u", "English")
            self.assertEqual(result["detected_language"], "English")
            self.assertEqual(result["corrected_message"], "Hello, how are you?")
            self.assertEqual(result["response"], "I am doing great!")

    def test_compose_voice_actions(self):
        with patch("app.services.ai_service._call_gemini") as mock_gemini:
            mock_gemini.return_value = (
                '{"detected_language": "English", '
                '"cleaned_transcript": "Tell Sarah tomorrow call is at 4 PM.", '
                '"summary": "Reschedule call with Sarah to 4 PM tomorrow.", '
                '"action_items": [{"task": "Notify Sarah about 4 PM call", "timing": "Tomorrow 4 PM", "priority": "High"}], '
                '"draft_subject": "", '
                '"draft_reply": "Hi Sarah, could we move tomorrow\'s call to 4 PM?"}'
            )
            res = compose_voice_actions(
                "uh tell Sarah tomorrow call 4pm",
                target_language="English",
                tone="Polite",
                channel="WhatsApp",
            )
            self.assertEqual(res["detected_language"], "English")
            self.assertEqual(len(res["action_items"]), 1)
            self.assertEqual(res["action_items"][0]["priority"], "High")
            self.assertIn("4 PM", res["draft_reply"])

    def test_generate_podcast_dialogue(self):
        with patch("app.services.ai_service._call_gemini") as mock_gemini:
            mock_gemini.return_value = (
                '{"title": "How Wi-Fi Works", '
                '"summary": "A quick two-host breakdown of wireless waves.", '
                '"script": ['
                '{"speaker": "Host", "gender": "Male", "text": "Welcome back to VoiceBridge Radio!"}, '
                '{"speaker": "Co-Host", "gender": "Female", "text": "Today we unpack how Wi-Fi carries data through the air."}'
                ']}'
            )
            ep = generate_podcast_dialogue("How Wi-Fi works", "English", "Educational", 4, 2)
            self.assertEqual(ep["title"], "How Wi-Fi Works")
            self.assertEqual(len(ep["script"]), 2)
            self.assertEqual(ep["script"][0]["gender"], "Male")
            self.assertEqual(ep["script"][1]["gender"], "Female")

    def test_sqlite_persistence_and_analytics(self):
        saved = record_interaction(
            conversation_id=None,
            entry_type="assistant",
            original_text="Hello",
            detected_language="English",
            detected_code="en-US",
            detection_confidence="high",
            corrected_text="Hello",
            source_language="English",
            target_language="Malayalam",
            response_text="നമസ്കാരം",
        )
        conv_id = saved["conversation_id"]
        convs = list_conversations()
        self.assertEqual(len(convs), 1)
        self.assertEqual(convs[0]["id"], conv_id)

        detail = get_conversation_detail(conv_id)
        self.assertIsNotNone(detail)
        self.assertEqual(len(detail["messages"]), 1)

        analytics = get_analytics_summary()
        self.assertEqual(analytics["total_conversations"], 1)
        self.assertEqual(analytics["total_messages"], 1)
        self.assertEqual(analytics["assistant_interactions"], 1)

        self.assertTrue(delete_conversation(conv_id))
        self.assertEqual(len(list_conversations()), 0)


if __name__ == "__main__":
    unittest.main()
