"""Centralized Gemini AI service with structured prompts, retries, and fallbacks."""

from datetime import datetime
import json
import re
from typing import Any, Dict, List, Optional

from fastapi import HTTPException
from google import genai
from google.genai import types
from tenacity import retry, retry_if_exception, stop_after_attempt, wait_exponential

from app.config import (
    GEMINI_API_KEY,
    GEMINI_MODEL,
    LANGUAGE_CODE_MAP,
    LANGUAGES,
)
from app.utils.security import logger

client = genai.Client(api_key=GEMINI_API_KEY) if GEMINI_API_KEY else None


def is_ai_configured() -> bool:
    return client is not None


def _is_transient_error(exc: BaseException) -> bool:
    """Return True for transient network/rate/5xx errors suitable for retry."""
    if isinstance(exc, HTTPException):
        return exc.status_code in (429, 502, 503, 504)
    msg = str(exc).lower()
    return any(
        token in msg
        for token in (
            "timeout",
            "timed out",
            "temporarily",
            "unavailable",
            "503",
            "502",
            "504",
            "connection",
            "reset",
            "429",
            "rate limit",
        )
    )


def _extract_json(raw_text: str) -> Dict[str, Any]:
    """Parse JSON safely even if wrapped in markdown code fences."""
    cleaned = raw_text.strip()
    fence_match = re.search(r"```(?:json)?\s*([\s\S]*?)```", cleaned)
    if fence_match:
        cleaned = fence_match.group(1).strip()
    return json.loads(cleaned)


@retry(
    retry=retry_if_exception(_is_transient_error),
    stop=stop_after_attempt(3),
    wait=wait_exponential(multiplier=1, min=1, max=6),
    reraise=True,
)
def _call_gemini(
    contents: Any,
    *,
    json_mode: bool = False,
    temperature: float = 0.25,
    max_output_tokens: int = 1400,
) -> str:
    """Execute a Gemini generation call with retry and structured error mapping."""
    if client is None:
        raise HTTPException(
            status_code=503,
            detail="Gemini API key is not configured on the server.",
        )

    config: Dict[str, Any] = {
        "temperature": temperature,
        "max_output_tokens": max_output_tokens,
    }
    if json_mode:
        config["response_mime_type"] = "application/json"

    try:
        result = client.models.generate_content(
            model=GEMINI_MODEL,
            contents=contents,
            config=config,
        )
        if not result.text or not result.text.strip():
            raise ValueError("Gemini returned an empty response")
        return result.text.strip()
    except HTTPException:
        raise
    except Exception as exc:
        err_msg = str(exc)
        lowered = err_msg.lower()
        logger.error("Gemini API failure: %s", err_msg)
        if "quota" in lowered or "resource_exhausted" in lowered or "429" in lowered:
            raise HTTPException(
                status_code=429,
                detail="AI service quota limit reached temporarily. Please retry shortly.",
            ) from exc
        if "timeout" in lowered or "timed out" in lowered:
            raise HTTPException(
                status_code=504,
                detail="AI request timed out. Please try again.",
            ) from exc
        raise HTTPException(
            status_code=502,
            detail="AI service temporarily unavailable. Please try again.",
        ) from exc


def detect_language(text: str) -> Dict[str, Any]:
    """Detect input language with explicit confidence and uncertainty reporting."""
    prompt = f"""
You are a precise multilingual language identification engine.

Supported project languages:
{", ".join(LANGUAGES)}

Analyze the text below:
{text}

Rules:
1. If the text clearly matches one of the supported languages, set "detected_language" to that exact name from the list.
2. If the text is ambiguous, too short, mixed, gibberish, or not in the supported list, set "detected_language" to "Unknown" and "is_uncertain" to true.
3. Set "confidence" to "high", "medium", or "low".

Return ONLY valid JSON:
{{
  "detected_language": "English",
  "confidence": "high",
  "is_uncertain": false,
  "reason": "Clear English vocabulary and grammar"
}}
"""
    raw = _call_gemini(prompt, json_mode=True, temperature=0.1, max_output_tokens=250)
    try:
        data = _extract_json(raw)
    except (json.JSONDecodeError, TypeError):
        return {
            "detected_language": "Unknown",
            "language_code": None,
            "confidence": "low",
            "is_uncertain": True,
            "reason": "Unable to parse language detection response.",
        }

    lang = data.get("detected_language", "Unknown")
    if lang not in LANGUAGES:
        lang = "Unknown"
    confidence = data.get("confidence", "low")
    if confidence not in ("high", "medium", "low"):
        confidence = "low"
    is_uncertain = bool(data.get("is_uncertain", lang == "Unknown")) or lang == "Unknown"

    return {
        "detected_language": lang,
        "language_code": LANGUAGE_CODE_MAP.get(lang),
        "confidence": confidence,
        "is_uncertain": is_uncertain,
        "reason": str(data.get("reason", "")).strip(),
    }


def _check_response_language(response: str, target_language: str) -> bool:
    prompt = f"""
Check whether this AI response is written naturally and consistently in {target_language}.
Proper nouns, brand names, and technical terms are allowed.
Return ONLY valid JSON: {{"is_correct_language": true}}

RESPONSE:
{response}
"""
    raw = _call_gemini(prompt, json_mode=True, temperature=0.0, max_output_tokens=120)
    try:
        data = _extract_json(raw)
        return data.get("is_correct_language") is True
    except (json.JSONDecodeError, TypeError):
        return False


def _rewrite_in_language(response: str, target_language: str) -> str:
    prompt = f"""
Rewrite the following response completely and naturally in {target_language} using its proper writing script.
Preserve all helpful information, keep proper nouns/technical terms intact, and return ONLY the rewritten text.

ORIGINAL RESPONSE:
{response}
"""
    return _call_gemini(prompt, json_mode=False, temperature=0.2, max_output_tokens=1400)


_LIVE_WEB_KEYWORDS = (
    "weather",
    "temperature",
    "forecast",
    "news",
    "headline",
    "score",
    "match",
    "price",
    "stock",
    "crypto",
    "bitcoin",
    "exchange rate",
    "latest",
    "current",
    "who won",
    "election",
    "prime minister",
    "president",
    "ceo of",
    "release date",
)


def _needs_live_web_context(text: str) -> bool:
    lowered = text.lower()
    return any(kw in lowered for kw in _LIVE_WEB_KEYWORDS)


def _get_live_web_context(query: str) -> str:
    """Fetch real-time web context via Gemini Google Search grounding when available."""
    if client is None or not _needs_live_web_context(query):
        return ""
    try:
        res = client.models.generate_content(
            model=GEMINI_MODEL,
            contents=f"Provide concise, factual, up-to-date facts to answer: {query}",
            config=types.GenerateContentConfig(
                temperature=0.1,
                max_output_tokens=600,
                tools=[types.Tool(google_search=types.GoogleSearch())],
            ),
        )
        return (res.text or "").strip()
    except Exception as exc:
        logger.info("Live web search grounding unavailable/skipped: %s", exc)
        return ""


def process_assistant_message(
    text: str,
    target_language: str,
    recent_history: Optional[List[Dict[str, str]]] = None,
) -> Dict[str, Any]:
    """Detect language, correct spelling/grammar, and generate a contextual reply."""
    now_local = datetime.now().astimezone()
    current_datetime_str = now_local.strftime("%A, %B %d, %Y at %I:%M %p (%Z)")

    history_block = ""
    if recent_history:
        formatted = []
        for item in recent_history[-4:]:
            formatted.append(
                f"User: {item.get('original_text', '')}\nAssistant ({item.get('target_language', '')}): {item.get('response_text', '')}"
            )
        history_block = "\nRECENT CONVERSATION CONTEXT:\n" + "\n---\n".join(formatted) + "\n"

    live_context = _get_live_web_context(text)
    live_context_block = (
        f"\nLIVE WEB SEARCH FACTS:\n{live_context}\n"
        if live_context
        else ""
    )

    prompt = f"""
You are VoiceBridge AI, an intelligent, helpful, general-purpose multilingual AI voice assistant.

CURRENT LOCAL DATE & TIME: {current_datetime_str}
Supported detection languages: {", ".join(LANGUAGES)}
{history_block}{live_context_block}
TASKS:
1. Detect the language of the user's message. Return one exact name from the supported list, or "Unknown" if uncertain/mixed.
2. Provide "confidence": "high" | "medium" | "low".
3. Correct obvious spelling/typing/grammar errors in the user's original message while keeping it in its original language and preserving meaning. If already clean, return it unchanged.
4. Answer ANY user question directly, accurately, and helpfully (general knowledge, date/time using CURRENT LOCAL DATE & TIME above, math, coding, science, everyday advice, explanations, writing, etc.).
5. Write the ENTIRE "response" naturally in {target_language} using the proper writing script for {target_language}. Never refuse normal questions or say you lack a clock when CURRENT LOCAL DATE & TIME is provided above.

USER MESSAGE:
{text}

REQUESTED RESPONSE LANGUAGE:
{target_language}

Return ONLY valid JSON:
{{
  "detected_language": "English",
  "confidence": "high",
  "corrected_message": "Corrected user message",
  "response": "Complete, helpful answer written strictly in {target_language}"
}}
"""
    raw = _call_gemini(prompt, json_mode=True, temperature=0.4, max_output_tokens=2200)
    try:
        data = _extract_json(raw)
        detected_language = data.get("detected_language", "Unknown")
        if detected_language not in LANGUAGES:
            detected_language = "Unknown"

        confidence = data.get("confidence", "medium" if detected_language != "Unknown" else "low")
        if confidence not in ("high", "medium", "low"):
            confidence = "medium"

        corrected_message = data.get("corrected_message")
        if not isinstance(corrected_message, str) or not corrected_message.strip():
            corrected_message = text

        answer = data.get("response", "")
        if not isinstance(answer, str) or not answer.strip():
            raise ValueError("Empty AI response field")
    except (json.JSONDecodeError, ValueError, TypeError) as exc:
        logger.warning("Structured parse fallback triggered: %s", exc)
        # Graceful plain-text fallback if model did not emit valid JSON
        cleaned_raw = raw.strip()
        if not cleaned_raw or cleaned_raw.startswith("{"):
            raise HTTPException(
                status_code=502,
                detail="Unable to parse structured AI response. Please try again.",
            ) from exc
        detected_language = "Unknown"
        confidence = "low"
        corrected_message = text
        answer = cleaned_raw

    # Verify non-English scripts cleanly when needed without failing on secondary checks
    if target_language != "English":
        try:
            is_valid = _check_response_language(answer, target_language)
            if not is_valid:
                rewritten = _rewrite_in_language(answer, target_language)
                if rewritten:
                    answer = rewritten
        except Exception as exc:
            logger.warning("Secondary language check skipped: %s", exc)

    return {
        "detected_language": detected_language,
        "detected_code": LANGUAGE_CODE_MAP.get(detected_language),
        "detection_confidence": confidence,
        "corrected_message": corrected_message.strip(),
        "response": answer.strip(),
    }


def translate_text_contextually(
    text: str,
    target_language: str,
    source_language: Optional[str] = None,
) -> Dict[str, Any]:
    """Translate text naturally into target_language while preserving meaning and script."""
    source_hint = (
        f"The source language is {source_language}."
        if source_language and source_language in LANGUAGES
        else "Automatically identify the source language."
    )

    prompt = f"""
You are a professional multilingual translator.
{source_hint}

Translate the text below into {target_language}.

RULES:
1. Translate the entire text naturally into {target_language}, preserving tone, grammar, and meaning.
2. Use the authentic writing script for {target_language} (proper Unicode).
3. Do not mix unrelated languages or add commentary.
4. Also report the detected source language from this list: {", ".join(LANGUAGES)} (or "Unknown").

TEXT:
{text}

Return ONLY valid JSON:
{{
  "detected_source_language": "English",
  "translated_text": "Translated text in {target_language}"
}}
"""
    raw = _call_gemini(prompt, json_mode=True, temperature=0.15, max_output_tokens=1500)
    try:
        data = _extract_json(raw)
        translated = str(data.get("translated_text", "")).strip()
        detected_source = data.get("detected_source_language", source_language or "Unknown")
        if detected_source not in LANGUAGES:
            detected_source = source_language if source_language in LANGUAGES else "Unknown"
        if not translated:
            raise ValueError("Empty translation")
        return {
            "detected_source_language": detected_source,
            "translated_text": translated,
        }
    except (json.JSONDecodeError, ValueError, TypeError):
        # Safe plain-text fallback
        plain = _call_gemini(
            f"Translate this text naturally into {target_language}. Return only the translated text:\n\n{text}",
            json_mode=False,
            temperature=0.15,
            max_output_tokens=1500,
        )
        return {
            "detected_source_language": source_language if source_language in LANGUAGES else "Unknown",
            "translated_text": plain,
        }


def transcribe_audio_bytes(
    audio_bytes: bytes,
    mime_type: str,
    language_hint: Optional[str] = None,
) -> Dict[str, Any]:
    """Transcribe spoken audio using Gemini multimodal audio understanding."""
    hint = (
        f"The speaker is likely speaking {language_hint}, but verify from the audio."
        if language_hint and language_hint in LANGUAGES
        else "Identify which supported language is being spoken."
    )
    prompt = f"""
Listen carefully to the audio clip and transcribe the spoken words accurately in the original language and script.
Supported languages: {", ".join(LANGUAGES)}.
{hint}

If the audio is silent or unintelligible, return empty transcript and "Unknown".

Return ONLY valid JSON:
{{
  "transcript": "Exact spoken transcript",
  "detected_language": "English",
  "confidence": "high"
}}
"""
    audio_part = types.Part.from_bytes(data=audio_bytes, mime_type=mime_type)
    raw = _call_gemini(
        [prompt, audio_part],
        json_mode=True,
        temperature=0.1,
        max_output_tokens=800,
    )
    try:
        data = _extract_json(raw)
        transcript = str(data.get("transcript", "")).strip()
        detected = data.get("detected_language", language_hint or "Unknown")
        if detected not in LANGUAGES:
            detected = "Unknown"
        confidence = data.get("confidence", "medium" if transcript else "low")
        if confidence not in ("high", "medium", "low"):
            confidence = "medium"
        return {
            "transcript": transcript,
            "detected_language": detected,
            "language_code": LANGUAGE_CODE_MAP.get(detected),
            "confidence": confidence,
        }
    except (json.JSONDecodeError, TypeError) as exc:
        raise HTTPException(
            status_code=502,
            detail="Could not process speech transcription output.",
        ) from exc


def compose_voice_actions(
    text: str,
    target_language: str,
    tone: str = "Professional",
    channel: str = "WhatsApp",
) -> Dict[str, Any]:
    """Turn a spoken/written note into structured action items and a ready multilingual reply."""
    prompt = f"""
You are VoiceBridge AI's Voice-to-Action & Multilingual Reply Composer.

Supported detection languages: {", ".join(LANGUAGES)}.

INPUT VOICE NOTE:
{text}

OUTPUT REQUIREMENTS:
- Target output language: {target_language} (use its proper Unicode script)
- Communication channel: {channel}
- Tone: {tone}

TASKS:
1. Detect the input language (exact name from supported list, or "Unknown").
2. Clean up filler words/typos into a clear "cleaned_transcript" in the original language.
3. Write a concise 1-sentence "summary" in {target_language}.
4. Extract ONLY real concrete tasks/reminders explicitly present in the input into "action_items" (empty list if none). Each item must have:
   - "task": concise task description in {target_language}
   - "timing": any mentioned time/deadline, or "Unspecified"
   - "priority": "High" | "Normal"
5. Write a natural, ready-to-send "draft_reply" formatted appropriately for {channel} in {target_language} with a {tone} tone and culturally appropriate greetings/honorifics.
6. If channel is "Email", also provide a concise "draft_subject" in {target_language}; otherwise set "draft_subject" to "".

Return ONLY valid JSON:
{{
  "detected_language": "English",
  "cleaned_transcript": "Cleaned original note",
  "summary": "One sentence summary in {target_language}",
  "action_items": [
    {{
      "task": "Actionable task in {target_language}",
      "timing": "Tomorrow 4 PM",
      "priority": "Normal"
    }}
  ],
  "draft_subject": "",
  "draft_reply": "Ready-to-send message in {target_language}"
}}
"""
    raw = _call_gemini(prompt, json_mode=True, temperature=0.25, max_output_tokens=1500)
    try:
        data = _extract_json(raw)
        detected = data.get("detected_language", "Unknown")
        if detected not in LANGUAGES:
            detected = "Unknown"

        cleaned = str(data.get("cleaned_transcript") or text).strip()
        summary = str(data.get("summary") or "").strip()
        draft_subject = str(data.get("draft_subject") or "").strip()
        draft_reply = str(data.get("draft_reply") or "").strip()
        if not draft_reply:
            raise ValueError("Missing draft_reply")

        raw_items = data.get("action_items")
        action_items: List[Dict[str, str]] = []
        if isinstance(raw_items, list):
            for item in raw_items[:10]:
                if isinstance(item, dict) and str(item.get("task", "")).strip():
                    priority = str(item.get("priority", "Normal"))
                    if priority not in ("High", "Normal"):
                        priority = "Normal"
                    action_items.append(
                        {
                            "task": str(item.get("task")).strip(),
                            "timing": str(item.get("timing") or "Unspecified").strip(),
                            "priority": priority,
                        }
                    )

        return {
            "detected_language": detected,
            "detected_code": LANGUAGE_CODE_MAP.get(detected),
            "cleaned_transcript": cleaned,
            "summary": summary,
            "action_items": action_items,
            "draft_subject": draft_subject,
            "draft_reply": draft_reply,
            "target_language": target_language,
            "tone": tone,
            "channel": channel,
        }
    except (json.JSONDecodeError, ValueError, TypeError) as exc:
        raise HTTPException(
            status_code=502,
            detail="Unable to compose voice actions. Please try again.",
        ) from exc


def generate_podcast_dialogue(
    topic: str,
    target_language: str,
    style: str = "Conversational",
    turns: int = 6,
    sentences_per_turn: int = 2,
) -> Dict[str, Any]:
    """Generate an engaging two-host podcast script in target_language."""
    sentence_rule = (
        "1 clear, concise sentence"
        if sentences_per_turn == 1
        else f"exactly {sentences_per_turn} clear, natural sentences"
    )
    prompt = f"""
You are a podcast scriptwriter creating a natural, engaging two-host audio episode in {target_language}.

TOPIC OR NOTES:
{topic}

REQUIREMENTS:
1. Write EVERYTHING in {target_language} using its authentic script.
2. Style: {style}.
3. Cover {turns} distinct key points across exactly {turns} alternating dialogue turns between:
   - Host (gender: "Male")
   - Co-Host (gender: "Female")
4. Write {sentence_rule} inside each turn's "text" so it matches the user's exact length preference.
5. Do NOT include stage directions, brackets like [laughs], markdown formatting, or bullet points inside "text".

Return ONLY valid JSON:
{{
  "title": "Episode title in {target_language}",
  "summary": "Short 1-sentence teaser in {target_language}",
  "script": [
    {{
      "speaker": "Host",
      "gender": "Male",
      "text": "Opening line in {target_language}"
    }},
    {{
      "speaker": "Co-Host",
      "gender": "Female",
      "text": "Reply line in {target_language}"
    }}
  ]
}}
"""
    token_budget = min(4096, max(1800, turns * sentences_per_turn * 160))
    raw = _call_gemini(prompt, json_mode=True, temperature=0.55, max_output_tokens=token_budget)
    try:
        data = _extract_json(raw)
        title = str(data.get("title") or topic[:60]).strip()
        summary = str(data.get("summary") or "").strip()
        raw_script = data.get("script")
        if not isinstance(raw_script, list) or len(raw_script) == 0:
            raise ValueError("Empty podcast script")

        script: List[Dict[str, str]] = []
        for idx, item in enumerate(raw_script[:12]):
            if not isinstance(item, dict):
                continue
            line_text = str(item.get("text") or "").strip()
            if not line_text:
                continue
            default_gender = "Male" if idx % 2 == 0 else "Female"
            gender = item.get("gender") if item.get("gender") in ("Male", "Female") else default_gender
            speaker = str(item.get("speaker") or ("Host" if gender == "Male" else "Co-Host")).strip()
            script.append(
                {
                    "speaker": speaker,
                    "gender": gender,
                    "text": line_text,
                }
            )

        if not script:
            raise ValueError("No valid dialogue lines generated")

        return {
            "title": title,
            "summary": summary,
            "target_language": target_language,
            "style": style,
            "script": script,
        }
    except (json.JSONDecodeError, ValueError, TypeError) as exc:
        raise HTTPException(
            status_code=502,
            detail="Unable to generate podcast dialogue. Please try again.",
        ) from exc
