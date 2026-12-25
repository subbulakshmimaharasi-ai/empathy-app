"""
EMPATHIX SQLite Database Layer
Uses parameterized queries everywhere to prevent SQL injection.
"""

import sqlite3
from typing import Any, Optional
from config import Config


def get_db() -> sqlite3.Connection:
    """Open a SQLite connection with Row access and foreign keys enabled."""
    conn = sqlite3.connect(Config.DATABASE_PATH)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON;")
    return conn


def init_db() -> None:
    """Create all required database tables if they do not exist."""
    conn = get_db()
    try:
        conn.executescript(
            """
            CREATE TABLE IF NOT EXISTS users (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                full_name TEXT NOT NULL,
                email TEXT NOT NULL UNIQUE COLLATE NOCASE,
                password_hash TEXT NOT NULL,
                assistance_focus TEXT DEFAULT 'general',
                created_at TEXT NOT NULL DEFAULT (datetime('now'))
            );

            CREATE TABLE IF NOT EXISTS user_settings (
                user_id INTEGER PRIMARY KEY,
                large_text INTEGER NOT NULL DEFAULT 0,
                high_contrast INTEGER NOT NULL DEFAULT 0,
                reduced_motion INTEGER NOT NULL DEFAULT 0,
                readable_font INTEGER NOT NULL DEFAULT 0,
                preferred_language TEXT NOT NULL DEFAULT 'en-IN',
                tts_rate REAL NOT NULL DEFAULT 1.0,
                updated_at TEXT NOT NULL DEFAULT (datetime('now')),
                FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
            );

            CREATE TABLE IF NOT EXISTS trusted_contacts (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                user_id INTEGER NOT NULL,
                name TEXT NOT NULL,
                relationship TEXT NOT NULL DEFAULT 'Family',
                phone TEXT DEFAULT '',
                email TEXT DEFAULT '',
                is_primary INTEGER NOT NULL DEFAULT 0,
                created_at TEXT NOT NULL DEFAULT (datetime('now')),
                FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
            );

            CREATE TABLE IF NOT EXISTS emergency_alerts (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                user_id INTEGER NOT NULL,
                contact_id INTEGER,
                contact_name TEXT NOT NULL,
                contact_destination TEXT DEFAULT '',
                message TEXT NOT NULL,
                location_text TEXT DEFAULT '',
                status TEXT NOT NULL,
                delivery_note TEXT DEFAULT '',
                created_at TEXT NOT NULL DEFAULT (datetime('now')),
                FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
                FOREIGN KEY (contact_id) REFERENCES trusted_contacts(id) ON DELETE SET NULL
            );

            CREATE TABLE IF NOT EXISTS tts_history (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                user_id INTEGER NOT NULL,
                text_content TEXT NOT NULL,
                language TEXT NOT NULL DEFAULT 'en-IN',
                created_at TEXT NOT NULL DEFAULT (datetime('now')),
                FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
            );

            CREATE TABLE IF NOT EXISTS sign_history (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                user_id INTEGER NOT NULL,
                recognized_text TEXT NOT NULL,
                gesture_count INTEGER NOT NULL DEFAULT 1,
                created_at TEXT NOT NULL DEFAULT (datetime('now')),
                FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
            );

            CREATE TABLE IF NOT EXISTS detection_history (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                user_id INTEGER NOT NULL,
                objects_summary TEXT NOT NULL,
                object_count INTEGER NOT NULL DEFAULT 0,
                source_type TEXT NOT NULL DEFAULT 'webcam',
                created_at TEXT NOT NULL DEFAULT (datetime('now')),
                FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
            );
            """
        )
        conn.commit()
    finally:
        conn.close()


def query_one(sql: str, params: tuple[Any, ...] = ()) -> Optional[sqlite3.Row]:
    conn = get_db()
    try:
        return conn.execute(sql, params).fetchone()
    finally:
        conn.close()


def query_all(sql: str, params: tuple[Any, ...] = ()) -> list[sqlite3.Row]:
    conn = get_db()
    try:
        return conn.execute(sql, params).fetchall()
    finally:
        conn.close()


def execute_sql(sql: str, params: tuple[Any, ...] = ()) -> int:
    """Execute INSERT/UPDATE/DELETE and return lastrowid."""
    conn = get_db()
    try:
        cursor = conn.execute(sql, params)
        conn.commit()
        return cursor.lastrowid
    finally:
        conn.close()


def get_user_settings(user_id: int) -> dict[str, Any]:
    """Return user accessibility settings with sensible defaults."""
    row = query_one("SELECT * FROM user_settings WHERE user_id = ?", (user_id,))
    if not row:
        return {
            "large_text": False,
            "high_contrast": False,
            "reduced_motion": False,
            "readable_font": False,
            "preferred_language": "en-IN",
            "tts_rate": 1.0,
        }
    return {
        "large_text": bool(row["large_text"]),
        "high_contrast": bool(row["high_contrast"]),
        "reduced_motion": bool(row["reduced_motion"]),
        "readable_font": bool(row["readable_font"]),
        "preferred_language": row["preferred_language"],
        "tts_rate": float(row["tts_rate"]),
    }


def save_user_settings(user_id: int, settings: dict[str, Any]) -> None:
    execute_sql(
        """
        INSERT INTO user_settings (
            user_id, large_text, high_contrast, reduced_motion,
            readable_font, preferred_language, tts_rate, updated_at
        )
        VALUES (?, ?, ?, ?, ?, ?, ?, datetime('now'))
        ON CONFLICT(user_id) DO UPDATE SET
            large_text = excluded.large_text,
            high_contrast = excluded.high_contrast,
            reduced_motion = excluded.reduced_motion,
            readable_font = excluded.readable_font,
            preferred_language = excluded.preferred_language,
            tts_rate = excluded.tts_rate,
            updated_at = datetime('now')
        """,
        (
            user_id,
            int(bool(settings.get("large_text", False))),
            int(bool(settings.get("high_contrast", False))),
            int(bool(settings.get("reduced_motion", False))),
            int(bool(settings.get("readable_font", False))),
            str(settings.get("preferred_language", "en-IN"))[:16],
            max(0.5, min(2.0, float(settings.get("tts_rate", 1.0)))),
        ),
    )


def get_dashboard_stats(user_id: int) -> dict[str, int]:
    """Return real usage counts from SQLite for the logged-in user."""
    def count(table: str) -> int:
        row = query_one(f"SELECT COUNT(*) AS cnt FROM {table} WHERE user_id = ?", (user_id,))
        return int(row["cnt"]) if row else 0

    return {
        "sign_sessions": count("sign_history"),
        "tts_phrases": count("tts_history"),
        "detections": count("detection_history"),
        "contacts": count("trusted_contacts"),
        "alerts": count("emergency_alerts"),
    }
