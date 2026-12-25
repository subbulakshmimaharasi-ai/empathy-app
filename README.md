# EMPATHIX – AI-Powered Inclusive Assistance System

EMPATHIX is a full-stack, accessible web application built with **HTML5, CSS3, JavaScript, Python Flask, SQLite, OpenCV, MediaPipe, and Web Speech / gTTS APIs** to help people with hearing, speech, and visual disabilities communicate and interact more easily with their surroundings.

---

## Features & Honest Scope

| Feature | How It Actually Works | Honest Limitations |
|---|---|---|
| **Sign Language Recognition** | Uses webcam (with user permission) + **MediaPipe Hand Landmarker** (21 real landmarks) + geometric finger-state rules to classify 10 predefined static gestures into text. | Not full sign language translation. Continuous sentences, grammar, and facial cues require large labeled video datasets and sequence models. |
| **Text to Speech (EN / TA)** | Uses Browser **Web Speech API** (Play, Pause, Resume, Stop) plus a **Flask gTTS MP3 fallback** (`/api/tts/speak`) so Tamil speech works even if Windows lacks a local Tamil voice pack. | gTTS backend fallback requires an internet connection. |
| **AI Object Detection** | Uses webcam OR uploaded image + pretrained **MediaPipe EfficientDet-Lite0** (80 everyday COCO objects), displays bounding boxes + confidence scores, and speaks object descriptions. | Does **not** guarantee safe navigation and must never replace mobility aids (white cane, guide dog). |
| **Emergency Help** | Trusted contact CRUD stored in SQLite, optional location attach, **mandatory confirmation modal** before sending, optional real SMTP email, plus direct Email/SMS/Call buttons. | Never sends automatically. Without SMTP credentials in `.env`, alerts are saved locally only (not sent via SMS/email in the background). |
| **Voice Navigation** | Uses Browser **Web Speech Recognition API** after clicking the microphone button to navigate pages by voice (`"Open Text to Speech"`, `"Open Object Detection"`, `"Go to Dashboard"`), plus manual navigation everywhere. | Supported best in Google Chrome and Microsoft Edge. |
| **Accessibility Settings** | Large text, high contrast, reduced motion, extra readable spacing, preferred speech language, keyboard navigation, skip link, and ARIA labels. Synced to SQLite when logged in (and `localStorage` for guests). | — |

---

## Folder Structure & File Explanations

```text
Sign Language/
├── app.py                     # Main Flask app: page routes, auth, CSRF, REST APIs, SMTP email
├── config.py                  # Configuration, auto-generated local secret key, .env loader, model URLs
├── database.py                # SQLite schema initialization & parameterized query helpers
├── requirements.txt           # Python dependencies (Flask, OpenCV, MediaPipe, NumPy, gTTS)
├── .env.example               # Template for optional SMTP credentials (never commit real .env!)
├── .gitignore                 # Excludes venv, .env, SQLite DB, and downloaded model binaries
├── ai_modules/
│   ├── __init__.py
│   ├── sign_language.py       # Real MediaPipe HandLandmarker + 10-gesture geometric classifier
│   ├── object_detection.py    # Real MediaPipe EfficientDet-Lite0 detector + Tamil label map
│   └── tts_engine.py          # Optional gTTS backend synthesizer (English & Tamil MP3 bytes)
├── models/                    # Stores hand_landmarker.task & efficientdet_lite0.tflite
├── instance/                  # Auto-created SQLite database (empathix.db) & local secret key
├── static/
│   ├── css/style.css          # White & light-blue accessible design system + High Contrast mode
│   ├── images/logo.svg        # EMPATHIX brand mark
│   └── js/
│       ├── main.js            # Accessibility toggles, CSRF helper, modals, mobile menu, toasts
│       ├── voice_nav.js       # Web Speech Recognition voice commands controller
│       ├── sign_language.js   # Webcam capture + skeleton overlay + sentence builder
│       ├── tts.js             # Web Speech API + gTTS audio fallback + Play/Pause/Stop
│       ├── object_detection.js# Webcam & image upload + bounding boxes + voice output
│       └── emergency.js       # Geolocation, confirmation modal, honest delivery banner
└── templates/                 # All 10 accessible HTML pages + base layout + error page
    ├── base.html
    ├── welcome.html           # 1. Welcome Page
    ├── login.html             # 2. Login Page
    ├── register.html          # 3. Registration Page
    ├── dashboard.html         # 4. Main Dashboard (5 feature cards + real SQLite stats)
    ├── sign_language.html     # 5. Sign Language Recognition Page
    ├── text_to_speech.html    # 6. Text to Speech Page
    ├── object_detection.html  # 7. Object Detection Page
    ├── emergency.html         # 8. Emergency Help Page
    ├── settings.html          # 9. Accessibility Settings Page
    ├── about.html             # 10. About Project Page
    └── errors.html            # Clean 404 / 500 error page
```

---

## How to Run Locally (Windows PowerShell)

1. Open PowerShell inside the project folder:
   ```powershell
   cd "c:\Users\Admin\Desktop\Sign Language"
   ```

2. Activate the virtual environment (or create it if needed):
   ```powershell
   # If .venv does not exist yet:
   # python -m venv .venv
   .\.venv\Scripts\Activate.ps1
   ```

3. Install dependencies (if not already installed):
   ```powershell
   pip install -r requirements.txt
   ```

4. *(Optional)* Enable real SMTP emergency email sending:
   - Copy `.env.example` to `.env`
   - Fill in `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD` (e.g., a Gmail App Password), and `SMTP_FROM`.
   - Never commit `.env` or share passwords!

5. Start the Flask server:
   ```powershell
   python app.py
   ```

6. Open your browser at:
   ```
   http://127.0.0.1:5000
   ```
   *(Use Google Chrome or Microsoft Edge for best webcam, TTS, and Voice Navigation support.)*

---

## Notes for College Project Demo

- **Camera & Microphone Permissions:** Browser prompts appear only after you click *Start Camera* or *Voice Nav*.
- **No Webcam? No Problem:** On the **Object Detection** page, switch to the **Upload Image** tab to run real EfficientDet-Lite0 inference on any JPG/PNG photo.
- **Pretrained Models:** `models/hand_landmarker.task` and `models/efficientdet_lite0.tflite` are downloaded automatically on first use if not already present.
