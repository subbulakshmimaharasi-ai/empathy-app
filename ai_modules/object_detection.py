"""
EMPATHIX Object Detection Module
Uses Google MediaPipe ObjectDetector with the official pretrained
EfficientDet-Lite0 model (trained on COCO 80 everyday object classes).

Safety Note:
Object detection does NOT guarantee safe navigation and must never replace
mobility aids such as a white cane or guide dog.
"""

from __future__ import annotations

import base64
import threading
import urllib.request
from pathlib import Path
from typing import Any

import cv2
import numpy as np

from config import Config

# Common everyday COCO labels translated to Tamil for spoken accessibility cues
TAMIL_LABELS: dict[str, str] = {
    "person": "மனிதர்",
    "bicycle": "மிதிவண்டி",
    "car": "கார்",
    "motorcycle": "மோட்டார் சைக்கிள்",
    "bus": "பேருந்து",
    "truck": "லாரி",
    "traffic light": "போக்குவரத்து விளக்கு",
    "bench": "பெஞ்ச்",
    "bird": "பறவை",
    "cat": "பூனை",
    "dog": "நாய்",
    "backpack": "முதுகுப்பை",
    "umbrella": "குடை",
    "handbag": "கைப்பை",
    "suitcase": "சூட்கேஸ்",
    "bottle": "பாட்டில்",
    "cup": "கோப்பை",
    "fork": "முள்கரண்டி",
    "knife": "கத்தி",
    "spoon": "கரண்டி",
    "bowl": "கிண்ணம்",
    "banana": "வாழைப்பழம்",
    "apple": "ஆப்பிள்",
    "orange": "ஆரஞ்சு",
    "chair": "நாற்காலி",
    "couch": "சோபா",
    "potted plant": "செடி",
    "bed": "படுக்கை",
    "dining table": "சாப்பாட்டு மேசை",
    "toilet": "கழிப்பறை",
    "tv": "தொலைக்காட்சி",
    "laptop": "மடிக்கணினி",
    "mouse": "மவுஸ்",
    "remote": "ரிமோட்",
    "keyboard": "விசைப்பலகை",
    "cell phone": "கைபேசி",
    "microwave": "மைக்ரோவேவ்",
    "oven": "அடுப்பு",
    "refrigerator": "குளிர்சாதன பெட்டி",
    "book": "புத்தகம்",
    "clock": "கடிகாரம்",
    "vase": "பூச்சாடி",
    "scissors": "கத்தரிக்கோல்",
    "toothbrush": "பல் துலக்கி",
}

_lock = threading.Lock()
_detector = None
_load_error: str | None = None


def _ensure_model_file() -> Path:
    model_path = Path(Config.OBJECT_MODEL_PATH)
    if model_path.exists() and model_path.stat().st_size > 500_000:
        return model_path

    model_path.parent.mkdir(parents=True, exist_ok=True)
    urllib.request.urlretrieve(Config.OBJECT_MODEL_URL, str(model_path))
    return model_path


def _get_detector():
    """Lazy-load MediaPipe ObjectDetector (EfficientDet-Lite0) once."""
    global _detector, _load_error
    if _detector is not None:
        return _detector
    if _load_error is not None:
        return None

    with _lock:
        if _detector is not None:
            return _detector
        try:
            from mediapipe.tasks import python as mp_python
            from mediapipe.tasks.python import vision

            model_path = _ensure_model_file()
            base_options = mp_python.BaseOptions(model_asset_path=str(model_path))
            options = vision.ObjectDetectorOptions(
                base_options=base_options,
                running_mode=vision.RunningMode.IMAGE,
                score_threshold=0.2,
                max_results=12,
            )
            _detector = vision.ObjectDetector.create_from_options(options)
            return _detector
        except Exception as exc:
            _load_error = f"Could not load MediaPipe EfficientDet-Lite0 model: {exc}"
            return None


def get_status() -> dict[str, Any]:
    return {
        "model_exists": Path(Config.OBJECT_MODEL_PATH).exists(),
        "loaded": _detector is not None,
        "error": _load_error,
    }


def _decode_data_url(data_url: str) -> np.ndarray:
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


def detect_objects_from_data_url(data_url: str, threshold: float = 0.4) -> dict[str, Any]:
    """Run pretrained EfficientDet-Lite0 object detection on a base64 image."""
    detector = _get_detector()
    if detector is None:
        return {
            "model_ready": False,
            "detections": [],
            "message": _load_error or "Pretrained object detection model is unavailable.",
        }

    import mediapipe as mp

    threshold = max(0.2, min(0.95, float(threshold)))
    bgr = _decode_data_url(data_url)
    h, w = bgr.shape[:2]
    rgb = cv2.cvtColor(bgr, cv2.COLOR_BGR2RGB)
    mp_image = mp.Image(image_format=mp.ImageFormat.SRGB, data=rgb)

    with _lock:
        result = detector.detect(mp_image)

    detections: list[dict[str, Any]] = []
    for det in result.detections:
        if not det.categories:
            continue
        top = det.categories[0]
        score = float(top.score or 0.0)
        if score < threshold:
            continue

        label = (top.category_name or "object").strip()
        box = det.bounding_box
        cx = box.origin_x + box.width / 2.0
        if cx < w * 0.35:
            position = "left"
        elif cx > w * 0.65:
            position = "right"
        else:
            position = "center"

        detections.append(
            {
                "label": label,
                "tamil_label": TAMIL_LABELS.get(label.lower(), ""),
                "confidence": round(score, 3),
                "position": position,
                "box": {
                    "x": int(box.origin_x),
                    "y": int(box.origin_y),
                    "w": int(box.width),
                    "h": int(box.height),
                },
            }
        )

    detections.sort(key=lambda d: d["confidence"], reverse=True)
    return {
        "model_ready": True,
        "image_width": w,
        "image_height": h,
        "detections": detections,
    }
