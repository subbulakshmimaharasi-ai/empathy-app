"""
EMPATHIX Configuration Module
Loads application settings and optional environment variables safely.
Never hardcode real passwords or API keys in this file.
"""

import os
import secrets
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent
INSTANCE_DIR = BASE_DIR / "instance"
MODELS_DIR = BASE_DIR / "models"

INSTANCE_DIR.mkdir(parents=True, exist_ok=True)
MODELS_DIR.mkdir(parents=True, exist_ok=True)


def _load_or_create_secret_key() -> str:
    """Use SECRET_KEY from environment, or generate a persistent local key in instance/."""
    env_key = os.environ.get("SECRET_KEY")
    if env_key:
        return env_key

    key_file = INSTANCE_DIR / ".secret_key"
    if key_file.exists():
        stored = key_file.read_text(encoding="utf-8").strip()
        if stored:
            return stored

    generated = secrets.token_hex(32)
    key_file.write_text(generated, encoding="utf-8")
    return generated


def _load_dotenv_if_present() -> None:
    """Lightweight .env loader (avoids extra required dependencies)."""
    env_path = BASE_DIR / ".env"
    if not env_path.exists():
        return
    for raw_line in env_path.read_text(encoding="utf-8").splitlines():
        line = raw_line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, value = line.split("=", 1)
        key = key.strip()
        value = value.strip().strip('"').strip("'")
        if key and key not in os.environ:
            os.environ[key] = value


_load_dotenv_if_present()


class Config:
    APP_NAME = "EMPATHIX"
    APP_TAGLINE = "AI-Powered Inclusive Assistance System"
    SECRET_KEY = _load_or_create_secret_key()

    # SQLite database path inside Flask's instance/ directory
    DATABASE_PATH = str(INSTANCE_DIR / "empathix.db")

    # Session cookie hardening
    SESSION_COOKIE_HTTPONLY = True
    SESSION_COOKIE_SAMESITE = "Lax"

    # Maximum upload size for image detection / frames (6 MB)
    MAX_CONTENT_LENGTH = 6 * 1024 * 1024

    # Pretrained MediaPipe task model paths (downloaded into models/)
    HAND_MODEL_PATH = str(MODELS_DIR / "hand_landmarker.task")
    OBJECT_MODEL_PATH = str(MODELS_DIR / "efficientdet_lite0.tflite")

    HAND_MODEL_URL = (
        "https://storage.googleapis.com/mediapipe-models/"
        "hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task"
    )
    OBJECT_MODEL_URL = (
        "https://storage.googleapis.com/mediapipe-models/"
        "object_detector/efficientdet_lite0/int8/1/efficientdet_lite0.tflite"
    )

    # Optional SMTP settings for real emergency email delivery (never hardcoded)
    SMTP_HOST = os.environ.get("SMTP_HOST", "").strip()
    SMTP_PORT = int(os.environ.get("SMTP_PORT", "587") or 587)
    SMTP_USER = os.environ.get("SMTP_USER", "").strip()
    SMTP_PASSWORD = os.environ.get("SMTP_PASSWORD", "").strip()
    SMTP_FROM = os.environ.get("SMTP_FROM", SMTP_USER).strip()

    @classmethod
    def smtp_configured(cls) -> bool:
        return bool(cls.SMTP_HOST and cls.SMTP_USER and cls.SMTP_PASSWORD and cls.SMTP_FROM)
