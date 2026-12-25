"""
EMPATHIX — Main Flask Application
AI-Powered Inclusive Assistance System for People with Disabilities.
"""

from __future__ import annotations

import hmac
import re
import secrets
import smtplib
from email.message import EmailMessage
from functools import wraps
from urllib.parse import quote

from flask import (
    Flask,
    Response,
    flash,
    jsonify,
    redirect,
    render_template,
    request,
    session,
    url_for,
)
from werkzeug.security import check_password_hash, generate_password_hash

from ai_modules import object_detection as obj_ai
from ai_modules import sign_language as sign_ai
from ai_modules import tts_engine
from config import Config
from database import (
    execute_sql,
    get_dashboard_stats,
    get_user_settings,
    init_db,
    query_all,
    query_one,
    save_user_settings,
)

app = Flask(__name__)
app.config.from_object(Config)

# Ensure SQLite schema exists on startup
init_db()

EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")


# ---------------------------------------------------------------------------
# Security Helpers (CSRF + Authentication + Template Context)
# ---------------------------------------------------------------------------

def get_csrf_token() -> str:
    token = session.get("csrf_token")
    if not token:
        token = secrets.token_urlsafe(32)
        session["csrf_token"] = token
    return token


def verify_csrf() -> bool:
    expected = session.get("csrf_token", "")
    supplied = request.headers.get("X-CSRF-Token") or request.form.get("csrf_token", "")
    return bool(expected and supplied and hmac.compare_digest(expected, supplied))


def get_current_user():
    user_id = session.get("user_id")
    if not user_id:
        return None
    return query_one(
        "SELECT id, full_name, email, assistance_focus, created_at FROM users WHERE id = ?",
        (user_id,),
    )


def login_required(view):
    @wraps(view)
    def wrapped(*args, **kwargs):
        if not session.get("user_id"):
            flash("Please sign in to access that page.", "info")
            return redirect(url_for("login", next=request.path))
        return view(*args, **kwargs)
    return wrapped


@app.context_processor
def inject_globals():
    user = get_current_user()
    settings = get_user_settings(user["id"]) if user else None
    return {
        "csrf_token": get_csrf_token(),
        "current_user": user,
        "user_settings": settings,
    }


@app.before_request
def protect_state_changing_requests():
    if request.method in ("POST", "PUT", "PATCH", "DELETE"):
        if not verify_csrf():
            if request.path.startswith("/api/"):
                return jsonify({"error": "Invalid or missing CSRF token. Please refresh the page."}), 403
            flash("Security check failed. Please try submitting the form again.", "error")
            return redirect(request.referrer or url_for("welcome"))


@app.after_request
def add_security_headers(response: Response) -> Response:
    response.headers.setdefault("X-Content-Type-Options", "nosniff")
    response.headers.setdefault("X-Frame-Options", "SAMEORIGIN")
    response.headers.setdefault("Referrer-Policy", "strict-origin-when-cross-origin")
    return response


# ---------------------------------------------------------------------------
# Error Handlers
# ---------------------------------------------------------------------------

@app.errorhandler(404)
def not_found(_err):
    if request.path.startswith("/api/"):
        return jsonify({"error": "Endpoint not found."}), 404
    return render_template(
        "errors.html",
        code=404,
        title="Page Not Found",
        message="The page you requested could not be found.",
    ), 404


@app.errorhandler(500)
def internal_error(_err):
    if request.path.startswith("/api/"):
        return jsonify({"error": "An internal server error occurred."}), 500
    return render_template(
        "errors.html",
        code=500,
        title="Something Went Wrong",
        message="An unexpected error occurred. Please try again shortly.",
    ), 500


# ---------------------------------------------------------------------------
# Page Routes (All 10 Required Pages)
# ---------------------------------------------------------------------------

@app.route("/")
def welcome():
    return render_template("welcome.html")


@app.route("/login", methods=["GET", "POST"])
def login():
    if request.method == "POST":
        email = (request.form.get("email") or "").strip().lower()
        password = request.form.get("password") or ""

        if not email or not password:
            flash("Please enter both your email address and password.", "error")
            return render_template("login.html", email=email), 400

        user = query_one("SELECT * FROM users WHERE email = ?", (email,))
        if not user or not check_password_hash(user["password_hash"], password):
            flash("Invalid email or password. Please try again.", "error")
            return render_template("login.html", email=email), 401

        session.clear()
        session["user_id"] = user["id"]
        session["csrf_token"] = secrets.token_urlsafe(32)
        flash(f"Welcome back, {user['full_name']}!", "success")

        next_url = request.args.get("next", "")
        if next_url.startswith("/") and not next_url.startswith("//"):
            return redirect(next_url)
        return redirect(url_for("dashboard"))

    return render_template("login.html", email="")


@app.route("/register", methods=["GET", "POST"])
def register():
    if request.method == "POST":
        full_name = (request.form.get("full_name") or "").strip()
        email = (request.form.get("email") or "").strip().lower()
        password = request.form.get("password") or ""
        confirm = request.form.get("confirm_password") or ""
        focus = (request.form.get("assistance_focus") or "general").strip()

        form_data = {"full_name": full_name, "email": email}

        if len(full_name) < 2:
            flash("Please enter your full name (at least 2 characters).", "error")
            return render_template("register.html", form=form_data), 400
        if not EMAIL_RE.match(email):
            flash("Please enter a valid email address.", "error")
            return render_template("register.html", form=form_data), 400
        if len(password) < 8:
            flash("Password must be at least 8 characters long.", "error")
            return render_template("register.html", form=form_data), 400
        if password != confirm:
            flash("Passwords do not match.", "error")
            return render_template("register.html", form=form_data), 400
        if focus not in ("general", "hearing", "speech", "visual"):
            focus = "general"

        existing = query_one("SELECT id FROM users WHERE email = ?", (email,))
        if existing:
            flash("An account with that email already exists. Please log in.", "warning")
            return render_template("register.html", form=form_data), 409

        password_hash = generate_password_hash(password)
        user_id = execute_sql(
            "INSERT INTO users (full_name, email, password_hash, assistance_focus) VALUES (?, ?, ?, ?)",
            (full_name, email, password_hash, focus),
        )
        save_user_settings(user_id, {})

        session.clear()
        session["user_id"] = user_id
        session["csrf_token"] = secrets.token_urlsafe(32)
        flash("Account created successfully! Welcome to EMPATHIX.", "success")
        return redirect(url_for("dashboard"))

    return render_template("register.html", form=None)


@app.route("/logout", methods=["POST"])
def logout():
    session.clear()
    flash("You have been signed out.", "info")
    return redirect(url_for("welcome"))


@app.route("/dashboard")
@login_required
def dashboard():
    stats = get_dashboard_stats(session["user_id"])
    return render_template("dashboard.html", stats=stats)


@app.route("/sign-language")
def sign_language():
    user_id = session.get("user_id")
    history = []
    if user_id:
        history = query_all(
            "SELECT recognized_text, created_at FROM sign_history WHERE user_id = ? ORDER BY id DESC LIMIT 6",
            (user_id,),
        )
    return render_template(
        "sign_language.html",
        vocabulary=sign_ai.GESTURE_VOCABULARY,
        history=history,
    )


@app.route("/text-to-speech")
def text_to_speech():
    user_id = session.get("user_id")
    history = []
    if user_id:
        history = query_all(
            "SELECT text_content, language, created_at FROM tts_history WHERE user_id = ? ORDER BY id DESC LIMIT 8",
            (user_id,),
        )
    return render_template("text_to_speech.html", history=history)


@app.route("/object-detection")
def object_detection():
    user_id = session.get("user_id")
    history = []
    if user_id:
        history = query_all(
            "SELECT objects_summary, source_type, created_at FROM detection_history WHERE user_id = ? ORDER BY id DESC LIMIT 6",
            (user_id,),
        )
    return render_template("object_detection.html", history=history)


@app.route("/emergency")
@login_required
def emergency():
    user_id = session["user_id"]
    contacts = query_all(
        "SELECT id, name, relationship, phone, email, is_primary FROM trusted_contacts WHERE user_id = ? ORDER BY is_primary DESC, id DESC",
        (user_id,),
    )
    alerts = query_all(
        "SELECT id, contact_name, message, status, created_at FROM emergency_alerts WHERE user_id = ? ORDER BY id DESC LIMIT 10",
        (user_id,),
    )
    return render_template(
        "emergency.html",
        contacts=contacts,
        alerts=alerts,
        smtp_configured=Config.smtp_configured(),
    )


@app.route("/settings")
def settings_page():
    return render_template("settings.html")


@app.route("/about")
def about():
    return render_template("about.html")


# ---------------------------------------------------------------------------
# Contacts CRUD (Emergency Help)
# ---------------------------------------------------------------------------

@app.route("/emergency/contacts/add", methods=["POST"])
@login_required
def add_contact():
    name = (request.form.get("name") or "").strip()
    relationship = (request.form.get("relationship") or "Trusted Contact").strip()
    phone = (request.form.get("phone") or "").strip()
    email = (request.form.get("email") or "").strip()

    if len(name) < 2:
        flash("Contact name must be at least 2 characters.", "error")
        return redirect(url_for("emergency"))
    if not phone and not email:
        flash("Please provide at least a phone number or an email address.", "error")
        return redirect(url_for("emergency"))
    if email and not EMAIL_RE.match(email):
        flash("Please enter a valid contact email address.", "error")
        return redirect(url_for("emergency"))
    if phone and not re.match(r"^[0-9+\-\s()]{7,20}$", phone):
        flash("Please enter a valid phone number.", "error")
        return redirect(url_for("emergency"))

    execute_sql(
        "INSERT INTO trusted_contacts (user_id, name, relationship, phone, email) VALUES (?, ?, ?, ?, ?)",
        (session["user_id"], name[:80], relationship[:40], phone[:25], email[:120]),
    )
    flash(f"Added trusted contact: {name}.", "success")
    return redirect(url_for("emergency"))


@app.route("/api/contacts/<int:contact_id>", methods=["DELETE"])
@login_required
def delete_contact(contact_id: int):
    row = query_one(
        "SELECT id FROM trusted_contacts WHERE id = ? AND user_id = ?",
        (contact_id, session["user_id"]),
    )
    if not row:
        return jsonify({"error": "Contact not found."}), 404
    execute_sql("DELETE FROM trusted_contacts WHERE id = ? AND user_id = ?", (contact_id, session["user_id"]))
    return jsonify({"ok": True})


# ---------------------------------------------------------------------------
# JSON APIs: Health, Settings, AI Modules, Emergency Alert
# ---------------------------------------------------------------------------

@app.route("/api/health")
def api_health():
    return jsonify(
        {
            "status": "ok",
            "app": Config.APP_NAME,
            "smtp_configured": Config.smtp_configured(),
            "models": {
                "hand_landmarker": sign_ai.get_status(),
                "object_detector": obj_ai.get_status(),
            },
        }
    )


@app.route("/api/settings", methods=["POST"])
@login_required
def api_save_settings():
    data = request.get_json(silent=True) or {}
    save_user_settings(session["user_id"], data)
    return jsonify({"ok": True, "settings": get_user_settings(session["user_id"])})


@app.route("/api/sign/detect", methods=["POST"])
def api_sign_detect():
    data = request.get_json(silent=True) or {}
    image_data = data.get("image") or ""
    if not isinstance(image_data, str) or not image_data:
        return jsonify({"error": "Missing image frame."}), 400
    try:
        result = sign_ai.detect_gesture_from_data_url(image_data)
        return jsonify(result)
    except Exception as exc:
        return jsonify({"error": f"Sign detection failed: {exc}"}), 400


@app.route("/api/sign/save", methods=["POST"])
@login_required
def api_sign_save():
    data = request.get_json(silent=True) or {}
    text = (data.get("text") or "").strip()[:500]
    count = int(data.get("gesture_count") or 1)
    if not text:
        return jsonify({"error": "Text cannot be empty."}), 400
    execute_sql(
        "INSERT INTO sign_history (user_id, recognized_text, gesture_count) VALUES (?, ?, ?)",
        (session["user_id"], text, max(1, count)),
    )
    return jsonify({"ok": True})


@app.route("/api/tts/speak", methods=["POST"])
def api_tts_speak():
    data = request.get_json(silent=True) or {}
    text = (data.get("text") or "").strip()
    language = (data.get("language") or "en-IN").strip()
    if not text:
        return jsonify({"error": "Please enter text to synthesize."}), 400
    try:
        audio_bytes = tts_engine.synthesize_mp3(text, language)
        return Response(audio_bytes, mimetype="audio/mpeg")
    except ValueError as exc:
        return jsonify({"error": str(exc)}), 400
    except Exception as exc:
        return jsonify({"error": f"Backend TTS audio error (check internet connection): {exc}"}), 502


@app.route("/api/tts/history", methods=["POST"])
@login_required
def api_tts_history():
    data = request.get_json(silent=True) or {}
    text = (data.get("text") or "").strip()[:500]
    language = (data.get("language") or "en-IN").strip()[:16]
    if not text:
        return jsonify({"error": "Text is required."}), 400
    new_id = execute_sql(
        "INSERT INTO tts_history (user_id, text_content, language) VALUES (?, ?, ?)",
        (session["user_id"], text, language),
    )
    item = query_one(
        "SELECT id, text_content, language, created_at FROM tts_history WHERE id = ?",
        (new_id,),
    )
    return jsonify({"ok": True, "item": dict(item) if item else None})


@app.route("/api/objects/detect", methods=["POST"])
def api_objects_detect():
    data = request.get_json(silent=True) or {}
    image_data = data.get("image") or ""
    threshold = data.get("threshold", 0.4)
    source_type = data.get("source_type", "webcam")
    if source_type not in ("webcam", "upload"):
        source_type = "webcam"

    if not isinstance(image_data, str) or not image_data:
        return jsonify({"error": "Missing image data."}), 400

    try:
        result = obj_ai.detect_objects_from_data_url(image_data, float(threshold))
    except Exception as exc:
        return jsonify({"error": f"Object detection failed: {exc}"}), 400

    # Save uploaded photo scans to user history when logged in
    user_id = session.get("user_id")
    if user_id and source_type == "upload" and result.get("model_ready"):
        dets = result.get("detections", [])
        summary = ", ".join(sorted({d["label"] for d in dets})) if dets else "No objects detected"
        execute_sql(
            "INSERT INTO detection_history (user_id, objects_summary, object_count, source_type) VALUES (?, ?, ?, ?)",
            (user_id, summary[:300], len(dets), source_type),
        )

    return jsonify(result)


@app.route("/api/emergency/send", methods=["POST"])
@login_required
def api_emergency_send():
    user = get_current_user()
    data = request.get_json(silent=True) or {}
    contact_id = data.get("contact_id")
    message = (data.get("message") or "").strip()[:500]
    location = (data.get("location") or "").strip()[:240]

    if not contact_id or not message:
        return jsonify({"error": "Trusted contact and message are required."}), 400

    contact = query_one(
        "SELECT id, name, relationship, phone, email FROM trusted_contacts WHERE id = ? AND user_id = ?",
        (contact_id, user["id"]),
    )
    if not contact:
        return jsonify({"error": "Trusted contact not found."}), 404

    full_body = message
    if location:
        full_body = f"{message}\n\nLocation: {location}"

    email_sent = False
    delivery_note = ""
    status = "logged_local"
    title = "Alert Saved Locally — Not Automatically Sent"

    if Config.smtp_configured() and contact["email"]:
        try:
            msg = EmailMessage()
            msg["Subject"] = f"EMPATHIX Emergency Help Alert from {user['full_name']}"
            msg["From"] = Config.SMTP_FROM
            msg["To"] = contact["email"]
            msg.set_content(
                f"Emergency Help Request from {user['full_name']} ({user['email']})\n\n"
                f"{full_body}\n\n"
                "Sent via EMPATHIX after explicit user confirmation."
            )
            with smtplib.SMTP(Config.SMTP_HOST, Config.SMTP_PORT, timeout=12) as server:
                server.starttls()
                server.login(Config.SMTP_USER, Config.SMTP_PASSWORD)
                server.send_message(msg)
            email_sent = True
            status = "sent_email"
            title = "Emergency Email Sent Successfully"
            delivery_note = f"An email alert was successfully sent to {contact['name']} ({contact['email']})."
        except Exception as exc:
            status = "smtp_failed"
            title = "Email Sending Failed — Saved Locally"
            delivery_note = (
                f"Could not send email via SMTP ({exc}). The alert was saved to your history. "
                "Please use the direct Email, SMS, or Call buttons below."
            )
    elif not Config.smtp_configured():
        delivery_note = (
            "External SMTP/SMS delivery is not configured on this server, so no background message was sent. "
            "Use the buttons below to send immediately via your device's Email, SMS, or Phone app."
        )
    else:
        delivery_note = (
            f"{contact['name']} does not have an email address saved. "
            "Use the SMS or Call buttons below to contact them directly."
        )

    destination = contact["email"] or contact["phone"]
    alert_id = execute_sql(
        """
        INSERT INTO emergency_alerts (
            user_id, contact_id, contact_name, contact_destination,
            message, location_text, status, delivery_note
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        """,
        (user["id"], contact["id"], contact["name"], destination, message, location, status, delivery_note),
    )
    alert_row = query_one(
        "SELECT id, contact_name, message, status, created_at FROM emergency_alerts WHERE id = ?",
        (alert_id,),
    )

    mailto_url = (
        f"mailto:{quote(contact['email'])}?subject={quote('EMPATHIX Emergency Help')}&body={quote(full_body)}"
        if contact["email"]
        else ""
    )
    sms_url = (
        f"sms:{quote(contact['phone'])}?body={quote(full_body)}"
        if contact["phone"]
        else ""
    )
    tel_url = f"tel:{quote(contact['phone'])}" if contact["phone"] else ""

    return jsonify(
        {
            "ok": True,
            "email_sent": email_sent,
            "status": status,
            "title": title,
            "delivery_note": delivery_note,
            "mailto_url": mailto_url,
            "sms_url": sms_url,
            "tel_url": tel_url,
            "alert": dict(alert_row) if alert_row else None,
        }
    )


if __name__ == "__main__":
    app.run(host="127.0.0.1", port=5000, debug=False)
