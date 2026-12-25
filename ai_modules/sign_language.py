"""
EMPATHIX Sign Language Gesture Recognizer
Uses Google MediaPipe Hand Landmarker (21 real 3D hand landmarks)
with a clear, beginner-friendly geometric finger-state classifier.

Scope Note:
This starter version classifies a predefined vocabulary of 10 static
hand gestures. It does NOT perform full continuous sign language translation.
"""

from __future__ import annotations

import base64
import math
import threading
import urllib.request
from pathlib import Path
from typing import Any

import cv2
import numpy as np

from config import Config

# Vocabulary displayed on the Sign Language page
GESTURE_VOCABULARY: list[dict[str, str]] = [
    {"gesture": "Hello", "tamil": "வணக்கம்", "hint": "Open palm with all 5 fingers extended"},
    {"gesture": "Yes", "tamil": "ஆம்", "hint": "Thumbs up with other fingers curled"},
    {"gesture": "No", "tamil": "இல்லை", "hint": "Closed fist (all fingers curled)"},
    {"gesture": "Peace", "tamil": "அமைதி", "hint": "Index and middle fingers raised in a V"},
    {"gesture": "Stop", "tamil": "நிறுத்து", "hint": "Four fingers raised, thumb tucked in"},
    {"gesture": "One", "tamil": "ஒன்று", "hint": "Only the index finger raised"},
    {"gesture": "OK", "tamil": "சரி", "hint": "Thumb and index tips touching, 3 fingers open"},
    {"gesture": "I Love You", "tamil": "நான் உன்னை நேசிக்கிறேன்", "hint": "Thumb, index, and pinky extended"},
    {"gesture": "Call Me", "tamil": "என்னை அழைக்கவும்", "hint": "Thumb and pinky extended"},
    {"gesture": "Rock On", "tamil": "அருமை", "hint": "Index and pinky extended, thumb tucked"},
]

_VOCAB_MAP = {item["gesture"]: item for item in GESTURE_VOCABULARY}

_lock = threading.Lock()
_landmarker = None
_load_error: str | None = None


def _ensure_model_file() -> Path:
    model_path = Path(Config.HAND_MODEL_PATH)
    if model_path.exists() and model_path.stat().st_size > 100_000:
        return model_path

    model_path.parent.mkdir(parents=True, exist_ok=True)
    urllib.request.urlretrieve(Config.HAND_MODEL_URL, str(model_path))
    return model_path


def _get_landmarker():
    """Lazy-load MediaPipe HandLandmarker once (thread-safe)."""
    global _landmarker, _load_error
    if _landmarker is not None:
        return _landmarker
    if _load_error is not None:
        return None

    with _lock:
        if _landmarker is not None:
            return _landmarker
        try:
            import mediapipe as mp
            from mediapipe.tasks import python as mp_python
            from mediapipe.tasks.python import vision

            model_path = _ensure_model_file()
            base_options = mp_python.BaseOptions(model_asset_path=str(model_path))
            options = vision.HandLandmarkerOptions(
                base_options=base_options,
                running_mode=vision.RunningMode.IMAGE,
                num_hands=1,
                min_hand_detection_confidence=0.5,
                min_hand_presence_confidence=0.5,
                min_tracking_confidence=0.5,
            )
            _landmarker = vision.HandLandmarker.create_from_options(options)
            return _landmarker
        except Exception as exc:
            _load_error = f"Could not load MediaPipe HandLandmarker: {exc}"
            return None


def get_status() -> dict[str, Any]:
    return {
        "model_exists": Path(Config.HAND_MODEL_PATH).exists(),
        "loaded": _landmarker is not None,
        "error": _load_error,
    }


def _decode_data_url(data_url: str) -> np.ndarray:
    """Decode base64 image data URL into an OpenCV BGR image."""
    if "," in data_url:
        _, b64_part = data_url.split(",", 1)
    else:
        b64_part = data_url
    raw_bytes = base64.b64decode(b64_part)
    arr = np.frombuffer(raw_bytes, dtype=np.uint8)
    image = cv2.imdecode(arr, cv2.IMREAD_COLOR)
    if image is None:
        raise ValueError("Invalid image data received.")
    return image


def _dist(a, b) -> float:
    return math.hypot(a.x - b.x, a.y - b.y)


def _classify_landmarks(lm) -> tuple[str, dict[str, bool], str]:
    """
    Classify a single hand's 21 MediaPipe landmarks into a predefined gesture.
    Uses wrist-relative distances so it works regardless of hand size or distance.
    """
    wrist = lm[0]
    palm_scale = max(_dist(wrist, lm[9]), 1e-4)

    # For index, middle, ring, pinky: tip farther from wrist than PIP joint => extended
    def is_finger_extended(tip_idx: int, pip_idx: int) -> bool:
        return _dist(lm[tip_idx], wrist) > _dist(lm[pip_idx], wrist) * 1.12

    index_ext = is_finger_extended(8, 6)
    middle_ext = is_finger_extended(12, 10)
    ring_ext = is_finger_extended(16, 14)
    pinky_ext = is_finger_extended(20, 18)

    # Thumb extended if thumb tip is clearly farther from pinky MCP than thumb IP joint
    thumb_ext = _dist(lm[4], lm[17]) > _dist(lm[3], lm[17]) * 1.18
    # Extra check: thumb pointing clearly upward (for "Yes")
    thumb_up = lm[4].y < lm[3].y and lm[4].y < lm[5].y

    # Pinch distance for "OK"
    pinch_ratio = _dist(lm[4], lm[8]) / palm_scale

    states = {
        "thumb": thumb_ext,
        "index": index_ext,
        "middle": middle_ext,
        "ring": ring_ext,
        "pinky": pinky_ext,
    }

    if pinch_ratio < 0.34 and middle_ext and ring_ext and pinky_ext:
        return "OK", states, "Thumb and index fingertips are pinched while the other three fingers are open."

    if thumb_ext and index_ext and middle_ext and ring_ext and pinky_ext:
        return "Hello", states, "All five fingers are extended in an open palm."

    if not thumb_ext and index_ext and middle_ext and ring_ext and pinky_ext:
        return "Stop", states, "Four fingers are raised with the thumb tucked across the palm."

    if thumb_ext and thumb_up and not index_ext and not middle_ext and not ring_ext and not pinky_ext:
        return "Yes", states, "Thumb is raised upward with the remaining fingers curled."

    if not thumb_ext and not index_ext and not middle_ext and not ring_ext and not pinky_ext:
        return "No", states, "Hand is forming a closed fist."

    if index_ext and middle_ext and not ring_ext and not pinky_ext:
        return "Peace", states, "Index and middle fingers are raised together."

    if index_ext and not middle_ext and not ring_ext and not pinky_ext and not thumb_ext:
        return "One", states, "Only the index finger is extended."

    if thumb_ext and index_ext and not middle_ext and not ring_ext and pinky_ext:
        return "I Love You", states, "Thumb, index, and pinky fingers are extended."

    if thumb_ext and not index_ext and not middle_ext and not ring_ext and pinky_ext:
        return "Call Me", states, "Thumb and pinky fingers are extended."

    if not thumb_ext and index_ext and not middle_ext and not ring_ext and pinky_ext:
        return "Rock On", states, "Index and pinky fingers are extended with thumb tucked."

    active = [name for name, ext in states.items() if ext]
    detail = f"Extended fingers: {', '.join(active) if active else 'none'}. Try a gesture from the guide below."
    return "Unknown Gesture", states, detail


def detect_gesture_from_data_url(data_url: str) -> dict[str, Any]:
    """Run real MediaPipe hand landmark detection on a base64 image."""
    landmarker = _get_landmarker()
    if landmarker is None:
        return {
            "model_ready": False,
            "hand_detected": False,
            "message": _load_error or "MediaPipe HandLandmarker model is unavailable.",
        }

    import mediapipe as mp

    bgr = _decode_data_url(data_url)
    rgb = cv2.cvtColor(bgr, cv2.COLOR_BGR2RGB)
    mp_image = mp.Image(image_format=mp.ImageFormat.SRGB, data=rgb)

    with _lock:
        result = landmarker.detect(mp_image)

    if not result.hand_landmarks:
        return {
            "model_ready": True,
            "hand_detected": False,
            "landmarks": [],
        }

    first_hand = result.hand_landmarks[0]
    gesture, states, description = _classify_landmarks(first_hand)
    meta = _VOCAB_MAP.get(gesture, {})

    hand_label = ""
    if result.handedness and result.handedness[0]:
        hand_label = result.handedness[0][0].category_name or ""

    serialized_landmarks = [
        [{"x": round(float(pt.x), 4), "y": round(float(pt.y), 4)} for pt in hand]
        for hand in result.hand_landmarks
    ]

    return {
        "model_ready": True,
        "hand_detected": True,
        "gesture": gesture,
        "tamil_meaning": meta.get("tamil", ""),
        "description": description,
        "hand_label": hand_label,
        "finger_states": states,
        "landmarks": serialized_landmarks,
    }
