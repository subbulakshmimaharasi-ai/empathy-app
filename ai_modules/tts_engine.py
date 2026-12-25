"""
EMPATHIX Backend Text-to-Speech Fallback Engine
Uses gTTS to synthesize real MP3 speech audio in memory for Tamil and English.
Used when the user's browser/OS does not have a Tamil voice pack installed.
"""

from __future__ import annotations

import io
from gtts import gTTS

SUPPORTED_LANG_MAP = {
    "en-IN": ("en", "co.in"),
    "en-US": ("en", "com"),
    "ta-IN": ("ta", "co.in"),
    "en": ("en", "co.in"),
    "ta": ("ta", "co.in"),
}


def synthesize_mp3(text: str, language: str = "en-IN") -> bytes:
    """Return real MP3 audio bytes for the supplied text and language."""
    clean_text = (text or "").strip()
    if not clean_text:
        raise ValueError("Text cannot be empty.")
    if len(clean_text) > 1000:
        raise ValueError("Text must be 1000 characters or fewer for backend audio generation.")

    lang_code, tld = SUPPORTED_LANG_MAP.get(language, ("en", "co.in"))
    tts = gTTS(text=clean_text, lang=lang_code, tld=tld, slow=False)
    buffer = io.BytesIO()
    tts.write_to_fp(buffer)
    return buffer.getvalue()
