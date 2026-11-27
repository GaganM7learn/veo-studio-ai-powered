from __future__ import annotations

import json
import time
from typing import Any

from flask import Blueprint, abort, current_app, has_app_context, jsonify, request

from ..auth import resolve_identity, resolve_media_owner, sign_media_token
from ..db import get_connection
from ..services.ffmpeg_editor_service import (
    EditorProcessingError,
    get_editor_capabilities,
    render_timeline_with_ffmpeg,
)
from ..services.streaming import stream_local_media_response
from ..validation import ensure_path_within, require_json_object, validate_safe_id

editor_bp = Blueprint("editor", __name__, url_prefix="/api/editor")


def _utc_now() -> str:
    return time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())


def _serialize_export(row: Any) -> dict[str, Any]:
    item = dict(row)
    item["has_custom_audio"] = bool(item["has_custom_audio"])
    item["timeline"] = json.loads(item.pop("timeline_json", "{}") or "{}")
    item["video_url"] = f"/api/editor/exports/{item['id']}/file"
    item["download_url"] = f"/api/editor/exports/{item['id']}/download"
    item["thumbnail_url"] = (
        f"/api/editor/exports/{item['id']}/thumbnail" if item.get("thumbnail_filename") else None
    )
    if has_app_context():
        item["media_token"] = sign_media_token(item["owner_key"], "export", item["id"], 0)
    return item


@editor_bp.get("/capabilities")
def editor_capabilities():
    return jsonify(get_editor_capabilities())


@editor_bp.get("/exports")
def list_exports():
    identity = resolve_identity(request)
    conn = get_connection(current_app.config["DB_PATH"])
    try:
        rows = conn.execute(
            "SELECT * FROM editor_exports WHERE owner_key = ? ORDER BY created_at DESC LIMIT 30",
            (identity.owner_key,),
        ).fetchall()
        return jsonify({"exports": [_serialize_export(r) for r in rows]})
    finally:
        conn.close()


@editor_bp.post("/export")
def export_timeline():
    identity = resolve_identity(request)
    payload, err_resp = require_json_object(request)
    if err_resp:
        return err_resp
    assert payload is not None

    try:
        result = render_timeline_with_ffmpeg(current_app.config, identity.owner_key, payload)
    except EditorProcessingError as exc:
        return jsonify({"error": str(exc)}), 400
    except Exception as exc:
        return jsonify({"error": f"Timeline export failed: {exc}"}), 500

    project_id = str(payload.get("project_id") or "").strip() or None
    if project_id and not validate_safe_id(project_id):
        project_id = None

    now_iso = _utc_now()
    conn = get_connection(current_app.config["DB_PATH"])
    try:
        if project_id:
            proj = conn.execute(
                "SELECT id FROM projects WHERE id = ? AND owner_key = ?",
                (project_id, identity.owner_key),
            ).fetchone()
            if not proj:
                project_id = None

        conn.execute(
            """
            INSERT INTO editor_exports (
                id, owner_key, project_id, title, filename, thumbnail_filename,
                size_bytes, duration_seconds, width, height, clip_count,
                has_custom_audio, timeline_json, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                result["id"],
                identity.owner_key,
                project_id,
                result["title"],
                result["filename"],
                result["thumbnail_filename"],
                result["size_bytes"],
                result["duration_seconds"],
                result["width"],
                result["height"],
                result["clip_count"],
                int(bool(result["has_custom_audio"])),
                json.dumps(payload),
                now_iso,
            ),
        )
        conn.commit()
        row = conn.execute("SELECT * FROM editor_exports WHERE id = ?", (result["id"],)).fetchone()
        return jsonify({"export": _serialize_export(row)}), 201
    finally:
        conn.close()


def _serve_export_video(export_id: str, as_attachment: bool):
    if not validate_safe_id(export_id):
        abort(404)
    owner_key, auth_status = resolve_media_owner(request, "export", export_id, 0)
    if auth_status != 200 or not owner_key:
        abort(auth_status)

    conn = get_connection(current_app.config["DB_PATH"])
    try:
        row = conn.execute(
            "SELECT * FROM editor_exports WHERE id = ? AND owner_key = ?",
            (export_id, owner_key),
        ).fetchone()
        if not row:
            abort(404)
    finally:
        conn.close()

    file_path = ensure_path_within(current_app.config["VIDEOS_DIR"], row["filename"])
    if not file_path or not file_path.is_file():
        abort(404)

    safe_title = (
        "".join(c if c.isalnum() or c in "-_" else "_" for c in row["title"]).strip("_")
        or "veostudio_cut"
    )
    return stream_local_media_response(
        request,
        file_path,
        mimetype="video/mp4",
        as_attachment=as_attachment,
        download_name=f"{safe_title}.mp4" if as_attachment else None,
    )


@editor_bp.get("/exports/<export_id>/file")
def stream_export(export_id: str):
    return _serve_export_video(export_id, as_attachment=False)


@editor_bp.get("/exports/<export_id>/download")
def download_export(export_id: str):
    return _serve_export_video(export_id, as_attachment=True)


@editor_bp.get("/exports/<export_id>/thumbnail")
def export_thumbnail(export_id: str):
    if not validate_safe_id(export_id):
        abort(404)
    owner_key, auth_status = resolve_media_owner(request, "export", export_id, 0)
    if auth_status != 200 or not owner_key:
        abort(auth_status)

    conn = get_connection(current_app.config["DB_PATH"])
    try:
        row = conn.execute(
            "SELECT * FROM editor_exports WHERE id = ? AND owner_key = ?",
            (export_id, owner_key),
        ).fetchone()
        if not row or not row["thumbnail_filename"]:
            abort(404)
    finally:
        conn.close()

    thumb_path = ensure_path_within(current_app.config["THUMBNAILS_DIR"], row["thumbnail_filename"])
    if not thumb_path or not thumb_path.is_file():
        abort(404)
    return stream_local_media_response(request, thumb_path, mimetype="image/jpeg", is_upload_asset=True)


@editor_bp.delete("/exports/<export_id>")
def delete_export(export_id: str):
    if not validate_safe_id(export_id):
        return jsonify({"error": "Invalid export ID."}), 400
    identity = resolve_identity(request)
    conn = get_connection(current_app.config["DB_PATH"])
    try:
        row = conn.execute(
            "SELECT * FROM editor_exports WHERE id = ? AND owner_key = ?",
            (export_id, identity.owner_key),
        ).fetchone()
        if not row:
            return jsonify({"error": "Export not found."}), 404
        conn.execute("DELETE FROM editor_exports WHERE id = ? AND owner_key = ?", (export_id, identity.owner_key))
        conn.commit()
    finally:
        conn.close()

    fp = ensure_path_within(current_app.config["VIDEOS_DIR"], row["filename"])
    if fp:
        fp.unlink(missing_ok=True)
    if row["thumbnail_filename"]:
        tp = ensure_path_within(current_app.config["THUMBNAILS_DIR"], row["thumbnail_filename"])
        if tp:
            tp.unlink(missing_ok=True)
    return jsonify({"deleted": True, "id": export_id})
