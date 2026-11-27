from __future__ import annotations

import sqlite3
import time
from pathlib import Path


def get_connection(db_path: Path | str, autocommit: bool = False) -> sqlite3.Connection:
    isolation = None if autocommit else ""
    conn = sqlite3.connect(str(db_path), timeout=30.0, isolation_level=isolation, check_same_thread=False)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON;")
    conn.execute("PRAGMA busy_timeout = 10000;")
    return conn


def init_db(
    db_path: Path | str,
    recover_in_progress: bool = True,
    active_job_ttl_seconds: int = 1800,
) -> None:
    conn = get_connection(db_path)
    try:
        conn.execute("PRAGMA journal_mode = WAL;")
        conn.executescript(
            """
            CREATE TABLE IF NOT EXISTS users (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                email TEXT NOT NULL UNIQUE,
                name TEXT NOT NULL,
                password_hash TEXT NOT NULL,
                created_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS user_sessions (
                id TEXT PRIMARY KEY,
                user_id INTEGER NOT NULL,
                created_at TEXT NOT NULL,
                expires_at INTEGER NOT NULL,
                revoked_at TEXT,
                FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
            );
            CREATE INDEX IF NOT EXISTS idx_user_sessions_user ON user_sessions(user_id, revoked_at);

            CREATE TABLE IF NOT EXISTS projects (
                id TEXT PRIMARY KEY,
                owner_key TEXT NOT NULL,
                name TEXT NOT NULL,
                description TEXT NOT NULL DEFAULT '',
                color TEXT NOT NULL DEFAULT '#7c3aed',
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL
            );
            CREATE INDEX IF NOT EXISTS idx_projects_owner ON projects(owner_key);

            CREATE TABLE IF NOT EXISTS assets (
                id TEXT PRIMARY KEY,
                owner_key TEXT NOT NULL,
                kind TEXT NOT NULL,
                original_name TEXT NOT NULL,
                stored_filename TEXT NOT NULL,
                mime_type TEXT NOT NULL,
                size_bytes INTEGER NOT NULL,
                width INTEGER,
                height INTEGER,
                duration_seconds REAL,
                thumbnail_filename TEXT,
                gcs_uri TEXT,
                created_at TEXT NOT NULL
            );
            CREATE INDEX IF NOT EXISTS idx_assets_owner ON assets(owner_key, created_at DESC);

            CREATE TABLE IF NOT EXISTS characters (
                id TEXT PRIMARY KEY,
                owner_key TEXT NOT NULL,
                name TEXT NOT NULL,
                description TEXT NOT NULL DEFAULT '',
                style_notes TEXT NOT NULL DEFAULT '',
                reference_asset_ids_json TEXT NOT NULL DEFAULT '[]',
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL
            );
            CREATE INDEX IF NOT EXISTS idx_characters_owner ON characters(owner_key, updated_at DESC);

            CREATE TABLE IF NOT EXISTS generations (
                id TEXT PRIMARY KEY,
                owner_key TEXT NOT NULL,
                user_id INTEGER,
                project_id TEXT,
                mode TEXT NOT NULL,
                model_key TEXT NOT NULL,
                model_id TEXT NOT NULL,
                prompt TEXT NOT NULL,
                original_prompt TEXT,
                enhanced_prompt TEXT,
                negative_prompt TEXT NOT NULL DEFAULT '',
                aspect_ratio TEXT,
                resolution TEXT,
                duration_seconds INTEGER,
                generate_audio INTEGER,
                audio_dialogue TEXT NOT NULL DEFAULT '',
                audio_sfx TEXT NOT NULL DEFAULT '',
                audio_ambience TEXT NOT NULL DEFAULT '',
                number_of_outputs INTEGER NOT NULL DEFAULT 1,
                seed INTEGER,
                edit_operation TEXT,
                status TEXT NOT NULL,
                progress INTEGER NOT NULL DEFAULT 0,
                status_message TEXT NOT NULL DEFAULT '',
                error_code TEXT,
                error_message TEXT,
                operation_name TEXT,
                input_assets_json TEXT NOT NULL DEFAULT '{}',
                outputs_json TEXT NOT NULL DEFAULT '[]',
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL,
                completed_at TEXT,
                FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE SET NULL
            );
            CREATE INDEX IF NOT EXISTS idx_generations_owner ON generations(owner_key, created_at DESC);
            CREATE INDEX IF NOT EXISTS idx_generations_status ON generations(status);

            CREATE TABLE IF NOT EXISTS user_preferences (
                owner_key TEXT PRIMARY KEY,
                theme TEXT NOT NULL DEFAULT 'obsidian',
                accent TEXT NOT NULL DEFAULT 'violet-blue',
                reduced_motion INTEGER NOT NULL DEFAULT 0,
                default_model_key TEXT NOT NULL DEFAULT 'veo-3.1-quality',
                default_duration_seconds INTEGER NOT NULL DEFAULT 8,
                default_aspect_ratio TEXT NOT NULL DEFAULT '16:9',
                default_resolution TEXT NOT NULL DEFAULT '720p',
                default_generate_audio INTEGER NOT NULL DEFAULT 1,
                updated_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS scenes (
                id TEXT PRIMARY KEY,
                project_id TEXT NOT NULL,
                owner_key TEXT NOT NULL,
                order_index INTEGER NOT NULL DEFAULT 0,
                title TEXT NOT NULL,
                prompt TEXT NOT NULL DEFAULT '',
                negative_prompt TEXT NOT NULL DEFAULT '',
                mode TEXT NOT NULL DEFAULT 'text_to_video',
                model_key TEXT NOT NULL DEFAULT 'veo-3.1-quality',
                aspect_ratio TEXT DEFAULT '16:9',
                resolution TEXT DEFAULT '720p',
                duration_seconds INTEGER DEFAULT 8,
                generate_audio INTEGER NOT NULL DEFAULT 1,
                camera_preset TEXT DEFAULT '',
                character_ids_json TEXT NOT NULL DEFAULT '[]',
                reference_asset_ids_json TEXT NOT NULL DEFAULT '[]',
                generation_id TEXT,
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL,
                FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE,
                FOREIGN KEY (generation_id) REFERENCES generations(id) ON DELETE SET NULL
            );
            CREATE INDEX IF NOT EXISTS idx_scenes_project ON scenes(project_id, order_index ASC);

            CREATE TABLE IF NOT EXISTS editor_exports (
                id TEXT PRIMARY KEY,
                owner_key TEXT NOT NULL,
                project_id TEXT,
                title TEXT NOT NULL,
                filename TEXT NOT NULL,
                thumbnail_filename TEXT,
                size_bytes INTEGER NOT NULL,
                duration_seconds REAL,
                width INTEGER,
                height INTEGER,
                clip_count INTEGER NOT NULL DEFAULT 1,
                has_custom_audio INTEGER NOT NULL DEFAULT 0,
                timeline_json TEXT NOT NULL DEFAULT '{}',
                created_at TEXT NOT NULL,
                FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE SET NULL
            );
            CREATE INDEX IF NOT EXISTS idx_exports_owner ON editor_exports(owner_key, created_at DESC);

            CREATE TABLE IF NOT EXISTS prompt_templates (
                id TEXT PRIMARY KEY,
                owner_key TEXT NOT NULL,
                title TEXT NOT NULL,
                category TEXT NOT NULL,
                mode TEXT NOT NULL DEFAULT 'text_to_video',
                aspect_ratio TEXT NOT NULL DEFAULT '16:9',
                camera_preset TEXT NOT NULL DEFAULT '',
                prompt TEXT NOT NULL,
                negative_prompt TEXT NOT NULL DEFAULT '',
                created_at TEXT NOT NULL
            );
            CREATE INDEX IF NOT EXISTS idx_prompt_templates_owner ON prompt_templates(owner_key, created_at DESC);

            CREATE TABLE IF NOT EXISTS prompt_history (
                id TEXT PRIMARY KEY,
                owner_key TEXT NOT NULL,
                prompt TEXT NOT NULL,
                enhanced_prompt TEXT,
                mode TEXT NOT NULL,
                model_key TEXT NOT NULL,
                created_at TEXT NOT NULL
            );
            CREATE INDEX IF NOT EXISTS idx_prompt_history_owner ON prompt_history(owner_key, created_at DESC);

            CREATE TABLE IF NOT EXISTS app_settings (
                key TEXT PRIMARY KEY,
                value TEXT NOT NULL,
                updated_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS rate_limit_cooldowns (
                subject_key TEXT PRIMARY KEY,
                cooldown_until REAL NOT NULL,
                updated_at REAL NOT NULL
            );

            CREATE TABLE IF NOT EXISTS rate_limit_active_jobs (
                subject_key TEXT NOT NULL,
                job_id TEXT NOT NULL,
                created_at REAL NOT NULL,
                expires_at REAL NOT NULL,
                PRIMARY KEY (subject_key, job_id)
            );
            CREATE INDEX IF NOT EXISTS idx_rl_active_expires ON rate_limit_active_jobs(expires_at);

            CREATE TABLE IF NOT EXISTS rate_limit_daily_usage (
                subject_key TEXT NOT NULL,
                day_utc TEXT NOT NULL,
                request_count INTEGER NOT NULL DEFAULT 0,
                video_count INTEGER NOT NULL DEFAULT 0,
                PRIMARY KEY (subject_key, day_utc)
            );

            CREATE TABLE IF NOT EXISTS endpoint_rate_limits (
                bucket_key TEXT PRIMARY KEY,
                window_start REAL NOT NULL,
                request_count INTEGER NOT NULL DEFAULT 0
            );
            """
        )

        # Safe forward migrations for existing local SQLite databases
        gen_cols = {r["name"] for r in conn.execute("PRAGMA table_info(generations)").fetchall()}
        for col_name, col_def in (
            ("error_code", "TEXT"),
            ("original_prompt", "TEXT"),
            ("enhanced_prompt", "TEXT"),
            ("audio_dialogue", "TEXT NOT NULL DEFAULT ''"),
            ("audio_sfx", "TEXT NOT NULL DEFAULT ''"),
            ("audio_ambience", "TEXT NOT NULL DEFAULT ''"),
        ):
            if col_name not in gen_cols:
                conn.execute(f"ALTER TABLE generations ADD COLUMN {col_name} {col_def}")

        asset_cols = {r["name"] for r in conn.execute("PRAGMA table_info(assets)").fetchall()}
        if "gcs_uri" not in asset_cols:
            conn.execute("ALTER TABLE assets ADD COLUMN gcs_uri TEXT")

        now_epoch = time.time()
        conn.execute("DELETE FROM rate_limit_active_jobs WHERE expires_at <= ?", (now_epoch,))
        conn.execute("DELETE FROM user_sessions WHERE expires_at <= ?", (int(now_epoch),))

        if recover_in_progress:
            # Recover cleanly when a single-process local backend restarts mid-generation.
            now_iso = time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())
            conn.execute(
                """
                UPDATE generations
                SET status = 'failed',
                    progress = 0,
                    status_message = 'Generation interrupted',
                    error_code = COALESCE(error_code, 'INTERRUPTED'),
                    error_message = COALESCE(error_message, 'Generation was interrupted when the backend server restarted.'),
                    updated_at = ?
                WHERE status IN ('queued', 'processing', 'downloading')
                """,
                (now_iso,),
            )
            conn.execute("DELETE FROM rate_limit_active_jobs")
        else:
            # In distributed Redis/multi-worker mode, only recover expired orphaned jobs
            stale_cutoff_iso = time.strftime(
                "%Y-%m-%dT%H:%M:%SZ", time.gmtime(now_epoch - max(60, active_job_ttl_seconds))
            )
            now_iso = time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())
            conn.execute(
                """
                UPDATE generations
                SET status = 'failed',
                    progress = 0,
                    status_message = 'Generation timed out',
                    error_code = COALESCE(error_code, 'TIMED_OUT'),
                    error_message = COALESCE(error_message, 'Generation exceeded worker lease timeout.'),
                    updated_at = ?
                WHERE status IN ('queued', 'processing', 'downloading') AND updated_at < ?
                """,
                (now_iso, stale_cutoff_iso),
            )
        conn.commit()
    finally:
        conn.close()
