from __future__ import annotations

import json
import time
from pathlib import Path
from typing import Any

from flask import Blueprint, current_app, jsonify, request

from ..auth import RequestIdentity, resolve_identity
from ..db import get_connection
from ..services.generation_service import (
    SETTING_KEYS,
    get_public_settings,
    test_provider_connection,
)
from ..validation import require_json_object

settings_bp = Blueprint("settings", __name__, url_prefix="/api/settings")

VALID_THEMES = {"obsidian", "midnight", "carbon"}
VALID_ACCENTS = {"violet-blue", "indigo-cyan", "crimson-purple"}
VALID_MODELS = {"veo-3.1-quality", "veo-3.1-fast"}
VALID_RATIOS = {"16:9", "9:16"}
VALID_RES = {"720p", "1080p"}


def _dir_size_bytes(folder: Path) -> int:
    if not folder.exists():
        return 0
    return sum(p.stat().st_size for p in folder.rglob("*") if p.is_file())


def _can_manage_provider_settings(identity: RequestIdentity) -> tuple[bool, str | None]:
    allow_runtime = bool(current_app.config.get("ALLOW_RUNTIME_PROVIDER_SETTINGS", True))
    admin_emails: set[str] = current_app.config.get("ADMIN_EMAILS") or set()
    if allow_runtime:
        if admin_emails and (not identity.is_authenticated or not identity.is_admin):
            return False, "Administrator permissions are required to update provider configuration."
        return True, None

    if identity.is_authenticated and identity.is_admin:
        return True, None
    return (
        False,
        "Runtime provider credential updates are locked in production. Configure environment variables or Secret Manager instead.",
    )


def _get_user_preferences(db_path: Path | str, owner_key: str) -> dict[str, Any]:
    conn = get_connection(db_path)
    try:
        row = conn.execute(
            "SELECT * FROM user_preferences WHERE owner_key = ?",
            (owner_key,),
        ).fetchone()
        if not row:
            return {
                "theme": "obsidian",
                "accent": "violet-blue",
                "reduced_motion": False,
                "default_model_key": "veo-3.1-quality",
                "default_duration_seconds": 8,
                "default_aspect_ratio": "16:9",
                "default_resolution": "720p",
                "default_generate_audio": True,
            }
        return {
            "theme": row["theme"],
            "accent": row["accent"],
            "reduced_motion": bool(row["reduced_motion"]),
            "default_model_key": row["default_model_key"],
            "default_duration_seconds": int(row["default_duration_seconds"]),
            "default_aspect_ratio": row["default_aspect_ratio"],
            "default_resolution": row["default_resolution"],
            "default_generate_audio": bool(row["default_generate_audio"]),
        }
    finally:
        conn.close()


def _get_usage_statistics(db_path: Path | str, owner_key: str) -> dict[str, Any]:
    conn = get_connection(db_path)
    try:
        rows = conn.execute(
            "SELECT mode, model_key, status, duration_seconds, outputs_json FROM generations WHERE owner_key = ?",
            (owner_key,),
        ).fetchall()
        exports_count = conn.execute(
            "SELECT COUNT(*) AS cnt FROM editor_exports WHERE owner_key = ?",
            (owner_key,),
        ).fetchone()["cnt"]
        projects_count = conn.execute(
            "SELECT COUNT(*) AS cnt FROM projects WHERE owner_key = ?",
            (owner_key,),
        ).fetchone()["cnt"]
        characters_count = conn.execute(
            "SELECT COUNT(*) AS cnt FROM characters WHERE owner_key = ?",
            (owner_key,),
        ).fetchone()["cnt"]
    finally:
        conn.close()

    total = len(rows)
    completed = 0
    failed = 0
    active = 0
    total_videos_output = 0
    total_seconds = 0.0
    by_model: dict[str, int] = {"veo-3.1-quality": 0, "veo-3.1-fast": 0}
    by_mode: dict[str, int] = {}

    for r in rows:
        st = r["status"]
        if st == "completed":
            completed += 1
        elif st == "failed":
            failed += 1
        else:
            active += 1

        mk = r["model_key"]
        by_model[mk] = by_model.get(mk, 0) + 1
        md = r["mode"]
        by_mode[md] = by_mode.get(md, 0) + 1

        outs = json.loads(r["outputs_json"] or "[]")
        total_videos_output += len(outs)
        for out in outs:
            total_seconds += float(out.get("duration_seconds") or r["duration_seconds"] or 0)

    return {
        "total_generations": total,
        "completed_generations": completed,
        "failed_generations": failed,
        "active_generations": active,
        "success_rate_pct": round((completed / total) * 100, 1) if total > 0 else 0.0,
        "total_videos_output": total_videos_output,
        "total_seconds_generated": round(total_seconds, 1),
        "exports_count": int(exports_count or 0),
        "projects_count": int(projects_count or 0),
        "characters_count": int(characters_count or 0),
        "by_model": by_model,
        "by_mode": by_mode,
    }


@settings_bp.get("")
def get_settings():
    identity = resolve_identity(request)
    public = get_public_settings(current_app.config)
    can_manage, _ = _can_manage_provider_settings(identity)
    public["allow_runtime_provider_settings"] = can_manage
    if current_app.config.get("IS_PRODUCTION", False):
        public["gemini_api_key_masked"] = ""

    prefs = _get_user_preferences(current_app.config["DB_PATH"], identity.owner_key)
    stats = _get_usage_statistics(current_app.config["DB_PATH"], identity.owner_key)

    rate_limiter = current_app.extensions["rate_limiter"]
    rl_status = rate_limiter.get_status(identity.rate_limit_keys).to_status_dict(
        current_app.config["MAX_OUTPUTS_PER_REQUEST"]
    )

    uploads_bytes = _dir_size_bytes(Path(current_app.config["UPLOAD_DIR"]))
    videos_bytes = _dir_size_bytes(Path(current_app.config["VIDEOS_DIR"]))
    thumbs_bytes = _dir_size_bytes(Path(current_app.config["THUMBNAILS_DIR"]))

    return jsonify(
        {
            "settings": public,
            "preferences": prefs,
            "usage_stats": stats,
            "rate_limits": rl_status,
            "storage": {
                "uploads_bytes": uploads_bytes,
                "videos_bytes": videos_bytes,
                "thumbnails_bytes": thumbs_bytes,
                "total_bytes": uploads_bytes + videos_bytes + thumbs_bytes,
            },
        }
    )


@settings_bp.put("/preferences")
def update_preferences():
    identity = resolve_identity(request)
    data, err_resp = require_json_object(request)
    if err_resp:
        return err_resp
    assert data is not None
    current = _get_user_preferences(current_app.config["DB_PATH"], identity.owner_key)

    theme = str(data.get("theme", current["theme"])).strip()
    accent = str(data.get("accent", current["accent"])).strip()
    reduced_motion = bool(
        data["reduced_motion"] if "reduced_motion" in data else current["reduced_motion"]
    )
    default_model_key = str(data.get("default_model_key", current["default_model_key"])).strip()
    try:
        default_duration_seconds = int(
            data.get("default_duration_seconds", current["default_duration_seconds"]) or 8
        )
    except (TypeError, ValueError):
        return jsonify({"error": "Default duration must be 4, 6, or 8 seconds."}), 400
    default_aspect_ratio = str(
        data.get("default_aspect_ratio", current["default_aspect_ratio"])
    ).strip()
    default_resolution = str(
        data.get("default_resolution", current["default_resolution"])
    ).strip()
    default_generate_audio = bool(
        data["default_generate_audio"]
        if "default_generate_audio" in data
        else current["default_generate_audio"]
    )

    if theme not in VALID_THEMES:
        return jsonify({"error": f"Invalid theme '{theme}'."}), 400
    if accent not in VALID_ACCENTS:
        return jsonify({"error": f"Invalid accent '{accent}'."}), 400
    if default_model_key not in VALID_MODELS:
        return jsonify({"error": "Invalid default model."}), 400
    if default_duration_seconds not in {4, 6, 8}:
        return jsonify({"error": "Default duration must be 4, 6, or 8 seconds."}), 400
    if default_aspect_ratio not in VALID_RATIOS:
        return jsonify({"error": "Default aspect ratio must be 16:9 or 9:16."}), 400
    if default_resolution not in VALID_RES:
        return jsonify({"error": "Default resolution must be 720p or 1080p."}), 400

    now_iso = time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())
    conn = get_connection(current_app.config["DB_PATH"])
    try:
        conn.execute(
            """
            INSERT INTO user_preferences (
                owner_key, theme, accent, reduced_motion,
                default_model_key, default_duration_seconds, default_aspect_ratio,
                default_resolution, default_generate_audio, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(owner_key) DO UPDATE SET
                theme = excluded.theme,
                accent = excluded.accent,
                reduced_motion = excluded.reduced_motion,
                default_model_key = excluded.default_model_key,
                default_duration_seconds = excluded.default_duration_seconds,
                default_aspect_ratio = excluded.default_aspect_ratio,
                default_resolution = excluded.default_resolution,
                default_generate_audio = excluded.default_generate_audio,
                updated_at = excluded.updated_at
            """,
            (
                identity.owner_key,
                theme,
                accent,
                int(reduced_motion),
                default_model_key,
                default_duration_seconds,
                default_aspect_ratio,
                default_resolution,
                int(default_generate_audio),
                now_iso,
            ),
        )
        conn.commit()
    finally:
        conn.close()

    return jsonify(
        {
            "preferences": _get_user_preferences(current_app.config["DB_PATH"], identity.owner_key),
            "saved": True,
        }
    )


@settings_bp.put("")
def update_settings():
    identity = resolve_identity(request)
    can_manage, deny_reason = _can_manage_provider_settings(identity)
    if not can_manage:
        return jsonify({"error": deny_reason, "code": "FORBIDDEN"}), 403

    data, err_resp = require_json_object(request)
    if err_resp:
        return err_resp
    assert data is not None
    now_iso = time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())

    use_vertexai = bool(data.get("use_vertexai", True))
    project = str(data.get("google_cloud_project", "")).strip()
    bucket = str(data.get("gcs_bucket_name", "")).strip()
    cred_path = str(data.get("google_application_credentials", "")).strip()

    if use_vertexai and not project:
        return jsonify({"error": "Google Cloud Project ID is required for Vertex AI."}), 400
    if use_vertexai and not bucket:
        return jsonify({"error": "Google Cloud Storage Bucket Name is required to store generated videos."}), 400
    if cred_path:
        if ".." in Path(cred_path).parts or not Path(cred_path).is_file():
            return jsonify({"error": "Service account JSON credentials file was not found on server."}), 400

    for model_field in ("veo_quality_model", "veo_fast_model", "gemini_text_model"):
        if model_field in data and str(data[model_field] or "").strip() == "":
            return jsonify({"error": "Model IDs cannot be empty."}), 400

    conn = get_connection(current_app.config["DB_PATH"])
    try:
        for key in SETTING_KEYS:
            if key not in data:
                continue
            val = data[key]
            if key == "gemini_api_key":
                val_str = str(val or "").strip()
                if "•" in val_str:
                    continue
                if val_str == "" and data.get("clear_gemini_api_key") is not True:
                    continue
                conn.execute(
                    """
                    INSERT INTO app_settings (key, value, updated_at)
                    VALUES (?, ?, ?)
                    ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at
                    """,
                    (key, val_str, now_iso),
                )
            elif key == "google_application_credentials":
                val_str = str(val or "").strip()
                if val_str == "" and data.get("clear_credentials") is not True:
                    continue
                conn.execute(
                    """
                    INSERT INTO app_settings (key, value, updated_at)
                    VALUES (?, ?, ?)
                    ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at
                    """,
                    (key, val_str, now_iso),
                )
            elif key == "use_vertexai":
                conn.execute(
                    """
                    INSERT INTO app_settings (key, value, updated_at)
                    VALUES (?, ?, ?)
                    ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at
                    """,
                    (key, "true" if bool(val) else "false", now_iso),
                )
            else:
                conn.execute(
                    """
                    INSERT INTO app_settings (key, value, updated_at)
                    VALUES (?, ?, ?)
                    ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at
                    """,
                    (key, str(val or "").strip(), now_iso),
                )
        conn.commit()
    finally:
        conn.close()

    public = get_public_settings(current_app.config)
    public["allow_runtime_provider_settings"] = can_manage
    return jsonify({"settings": public, "saved": True})


@settings_bp.post("/test-connection")
def test_connection():
    identity = resolve_identity(request)
    can_manage, deny_reason = _can_manage_provider_settings(identity)

    data, err_resp = require_json_object(request)
    if err_resp:
        return err_resp
    assert data is not None

    overrides: dict[str, Any] = {}
    if can_manage:
        for key in SETTING_KEYS:
            if key in data:
                if key == "google_application_credentials" and data[key]:
                    if ".." in Path(str(data[key])).parts:
                        return jsonify({"connected": False, "error": "Invalid credentials path."}), 400
                overrides[key] = data[key]
    elif data:
        return jsonify({"connected": False, "error": deny_reason or "Cannot override provider config in production."}), 403

    try:
        result = test_provider_connection(current_app.config, override_settings=overrides or None)
        return jsonify(result)
    except Exception as exc:
        return jsonify({"connected": False, "error": str(exc)}), 400


@settings_bp.post("/clear-cache")
def clear_cache():
    identity = resolve_identity(request)
    can_manage, deny_reason = _can_manage_provider_settings(identity)
    if not can_manage:
        return jsonify({"error": deny_reason, "code": "FORBIDDEN"}), 403

    thumbs_dir = Path(current_app.config["THUMBNAILS_DIR"])
    conn = get_connection(current_app.config["DB_PATH"])
    referenced: set[str] = set()
    try:
        for row in conn.execute("SELECT thumbnail_filename FROM assets WHERE thumbnail_filename IS NOT NULL"):
            referenced.add(row["thumbnail_filename"])
        for row in conn.execute("SELECT outputs_json FROM generations"):
            for out in json.loads(row["outputs_json"] or "[]"):
                if out.get("thumbnail_filename"):
                    referenced.add(out["thumbnail_filename"])
        for row in conn.execute("SELECT thumbnail_filename FROM editor_exports WHERE thumbnail_filename IS NOT NULL"):
            referenced.add(row["thumbnail_filename"])
    finally:
        conn.close()

    removed = 0
    if thumbs_dir.exists():
        for file in thumbs_dir.iterdir():
            if file.is_file() and file.name not in referenced:
                file.unlink(missing_ok=True)
                removed += 1

    return jsonify({"cleared_files": removed})
