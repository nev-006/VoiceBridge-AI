"""SQLite database connection and persistence helpers for VoiceBridge AI."""

from contextlib import contextmanager
from datetime import datetime, timezone
import sqlite3
import uuid
from typing import Any, Dict, List, Optional

from app.config import DB_PATH


def _utc_now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


@contextmanager
def get_db():
    """Yield a configured SQLite connection with row dictionary access."""
    DB_PATH.parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(str(DB_PATH), check_same_thread=False)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON;")
    conn.execute("PRAGMA journal_mode = WAL;")
    try:
        yield conn
        conn.commit()
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()


def init_db() -> None:
    """Create database tables if they do not exist."""
    with get_db() as conn:
        conn.executescript(
            """
            CREATE TABLE IF NOT EXISTS conversations (
                id TEXT PRIMARY KEY,
                title TEXT NOT NULL,
                source_language TEXT NOT NULL DEFAULT 'English',
                target_language TEXT NOT NULL DEFAULT 'Malayalam',
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS messages (
                id TEXT PRIMARY KEY,
                conversation_id TEXT NOT NULL,
                entry_type TEXT NOT NULL DEFAULT 'assistant',
                original_text TEXT NOT NULL,
                detected_language TEXT,
                detected_code TEXT,
                detection_confidence TEXT,
                corrected_text TEXT,
                target_language TEXT NOT NULL,
                response_text TEXT NOT NULL,
                speaker_label TEXT,
                created_at TEXT NOT NULL,
                FOREIGN KEY (conversation_id) REFERENCES conversations(id) ON DELETE CASCADE
            );

            CREATE TABLE IF NOT EXISTS activity_logs (
                id TEXT PRIMARY KEY,
                event_type TEXT NOT NULL,
                language TEXT NOT NULL,
                target_language TEXT,
                created_at TEXT NOT NULL
            );

            CREATE INDEX IF NOT EXISTS idx_messages_conversation
                ON messages(conversation_id, created_at);
            CREATE INDEX IF NOT EXISTS idx_activity_created
                ON activity_logs(created_at);
            """
        )


def _derive_title(text: str) -> str:
    cleaned = " ".join(text.strip().split())
    if len(cleaned) <= 56:
        return cleaned or "New Conversation"
    return cleaned[:53].rstrip() + "..."


def record_interaction(
    *,
    conversation_id: Optional[str],
    entry_type: str,
    original_text: str,
    detected_language: Optional[str],
    detected_code: Optional[str],
    detection_confidence: Optional[str],
    corrected_text: Optional[str],
    source_language: str,
    target_language: str,
    response_text: str,
    speaker_label: Optional[str] = None,
) -> Dict[str, str]:
    """Persist a conversation message and activity event in SQLite."""
    now = _utc_now_iso()
    conv_id = conversation_id or str(uuid.uuid4())
    msg_id = str(uuid.uuid4())
    log_id = str(uuid.uuid4())

    with get_db() as conn:
        existing = conn.execute(
            "SELECT id FROM conversations WHERE id = ?",
            (conv_id,),
        ).fetchone()

        if existing is None:
            conn.execute(
                """
                INSERT INTO conversations (id, title, source_language, target_language, created_at, updated_at)
                VALUES (?, ?, ?, ?, ?, ?)
                """,
                (
                    conv_id,
                    _derive_title(original_text),
                    source_language,
                    target_language,
                    now,
                    now,
                ),
            )
        else:
            conn.execute(
                """
                UPDATE conversations
                SET target_language = ?, updated_at = ?
                WHERE id = ?
                """,
                (target_language, now, conv_id),
            )

        conn.execute(
            """
            INSERT INTO messages (
                id, conversation_id, entry_type, original_text,
                detected_language, detected_code, detection_confidence,
                corrected_text, target_language, response_text,
                speaker_label, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                msg_id,
                conv_id,
                entry_type,
                original_text,
                detected_language,
                detected_code,
                detection_confidence,
                corrected_text,
                target_language,
                response_text,
                speaker_label,
                now,
            ),
        )

        conn.execute(
            """
            INSERT INTO activity_logs (id, event_type, language, target_language, created_at)
            VALUES (?, ?, ?, ?, ?)
            """,
            (
                log_id,
                entry_type,
                detected_language or source_language or "Unknown",
                target_language,
                now,
            ),
        )

    return {"conversation_id": conv_id, "message_id": msg_id}


def log_activity(event_type: str, language: str, target_language: Optional[str] = None) -> None:
    """Log standalone speech/TTS/detection usage events for real analytics."""
    with get_db() as conn:
        conn.execute(
            """
            INSERT INTO activity_logs (id, event_type, language, target_language, created_at)
            VALUES (?, ?, ?, ?, ?)
            """,
            (str(uuid.uuid4()), event_type, language, target_language, _utc_now_iso()),
        )


def list_conversations(search: str = "", limit: int = 50) -> List[Dict[str, Any]]:
    """Return saved conversations ordered by most recently updated."""
    with get_db() as conn:
        params: List[Any] = []
        where_clause = ""
        if search.strip():
            like = f"%{search.strip()}%"
            where_clause = """
                WHERE c.title LIKE ?
                   OR c.source_language LIKE ?
                   OR c.target_language LIKE ?
                   OR EXISTS (
                        SELECT 1 FROM messages m2
                        WHERE m2.conversation_id = c.id
                          AND (m2.original_text LIKE ? OR m2.response_text LIKE ?)
                   )
            """
            params.extend([like, like, like, like, like])

        params.append(limit)
        rows = conn.execute(
            f"""
            SELECT
                c.id,
                c.title,
                c.source_language,
                c.target_language,
                c.created_at,
                c.updated_at,
                COUNT(m.id) AS message_count,
                (
                    SELECT m3.response_text
                    FROM messages m3
                    WHERE m3.conversation_id = c.id
                    ORDER BY m3.created_at DESC
                    LIMIT 1
                ) AS last_preview,
                (
                    SELECT m4.entry_type
                    FROM messages m4
                    WHERE m4.conversation_id = c.id
                    ORDER BY m4.created_at DESC
                    LIMIT 1
                ) AS last_entry_type
            FROM conversations c
            LEFT JOIN messages m ON m.conversation_id = c.id
            {where_clause}
            GROUP BY c.id
            ORDER BY c.updated_at DESC
            LIMIT ?
            """,
            params,
        ).fetchall()

        return [dict(row) for row in rows]


def get_conversation_detail(conversation_id: str) -> Optional[Dict[str, Any]]:
    """Fetch a single conversation and all its ordered messages."""
    with get_db() as conn:
        conv = conn.execute(
            "SELECT * FROM conversations WHERE id = ?",
            (conversation_id,),
        ).fetchone()
        if conv is None:
            return None

        messages = conn.execute(
            """
            SELECT * FROM messages
            WHERE conversation_id = ?
            ORDER BY created_at ASC
            """,
            (conversation_id,),
        ).fetchall()

        result = dict(conv)
        result["messages"] = [dict(m) for m in messages]
        return result


def delete_conversation(conversation_id: str) -> bool:
    """Delete a conversation by ID. Returns True if a row was removed."""
    with get_db() as conn:
        cursor = conn.execute(
            "DELETE FROM conversations WHERE id = ?",
            (conversation_id,),
        )
        return cursor.rowcount > 0


def clear_all_conversations() -> int:
    """Delete all saved conversations and activity logs."""
    with get_db() as conn:
        cursor = conn.execute("DELETE FROM conversations")
        conn.execute("DELETE FROM activity_logs")
        return cursor.rowcount


def get_analytics_summary() -> Dict[str, Any]:
    """Compute real usage analytics directly from persisted SQLite tables."""
    with get_db() as conn:
        total_conversations = conn.execute(
            "SELECT COUNT(*) AS cnt FROM conversations"
        ).fetchone()["cnt"]

        total_messages = conn.execute(
            "SELECT COUNT(*) AS cnt FROM messages"
        ).fetchone()["cnt"]

        counts_by_type_rows = conn.execute(
            """
            SELECT event_type, COUNT(*) AS cnt
            FROM activity_logs
            GROUP BY event_type
            """
        ).fetchall()
        counts_by_type = {row["event_type"]: row["cnt"] for row in counts_by_type_rows}

        top_languages_rows = conn.execute(
            """
            SELECT target_language AS language, COUNT(*) AS cnt
            FROM messages
            GROUP BY target_language
            ORDER BY cnt DESC
            LIMIT 10
            """
        ).fetchall()

        daily_activity_rows = conn.execute(
            """
            SELECT substr(created_at, 1, 10) AS day, COUNT(*) AS cnt
            FROM activity_logs
            GROUP BY substr(created_at, 1, 10)
            ORDER BY day DESC
            LIMIT 7
            """
        ).fetchall()

        recent_activity_rows = conn.execute(
            """
            SELECT id, event_type, language, target_language, created_at
            FROM activity_logs
            ORDER BY created_at DESC
            LIMIT 12
            """
        ).fetchall()

    return {
        "total_conversations": total_conversations,
        "total_messages": total_messages,
        "assistant_interactions": counts_by_type.get("assistant", 0),
        "translations": counts_by_type.get("translation", 0),
        "interpreter_turns": counts_by_type.get("interpreter", 0),
        "tts_generations": counts_by_type.get("tts", 0),
        "stt_transcriptions": counts_by_type.get("stt", 0),
        "language_usage": [dict(r) for r in top_languages_rows],
        "daily_activity": list(reversed([dict(r) for r in daily_activity_rows])),
        "recent_activity": [dict(r) for r in recent_activity_rows],
    }
