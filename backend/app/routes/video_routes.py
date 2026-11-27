from __future__ import annotations

import json
import math
import tempfile
import time
import zipfile
from pathlib import Path
from typing import Any

from flask import Blueprint, abort, current_app, jsonify, request, send_file

from ..auth import resolve_identity, resolve_media_owner
from ..db import get_connection
from ..services.generation_service import get_runtime_settings
from ..services.job_status_service import get_job_by_id, serialize_generation_row
from ..services.storage_service import delete_gcs_object
from ..services.streaming import stream_gcs_media_response, stream_local_media_response
from ..validation import (
    ensure_path_within,
    parse_bounded_int,
    require_json_object,
    validate_safe_id,
)

video_bp = Blueprint("videos", __name__, url_prefix="/api/videos")


@video_bp.get("")
def list_videos():
    identity = resolve_identity(request)
    status_filter = request.args.get("status", "").strip()
    mode_filter = request.args.get("mode", "").strip()
    project_filter = request.args.get("project_id", "").strip()
    query = request.args.get("q", "").strip().lower()

    has_explicit_page = "page" in request.args or "per_page" in request.args
    page, _ = parse_bounded_int(request.args.get("page"), default=1, minimum=1, maximum=10000)
    raw_per_page = request.args.get("per_page") or request.args.get("limit")
    per_page_default = 24 if has_explicit_page else 60
    per_page, _ = parse_bounded_int(raw_per_page, default=per_page_default, minimum=1, maximum=100)
    offset = (page - 1) * per_page

    where_sql = "WHERE owner_key = ?"
    params: list[Any] = [identity.owner_key]

    if status_filter and status_filter != "all":
        if status_filter == "active":
            where_sql += " AND status IN ('queued', 'processing', 'downloading')"
        else:
            where_sql += " AND status = ?"
            params.append(status_filter)
    if mode_filter and mode_filter != "all":
        where_sql += " AND mode = ?"
        params.append(mode_filter)
    if project_filter and project_filter != "all":
        if project_filter == "unassigned":
            where_sql += " AND project_id IS NULL"
        else:
            where_sql += " AND project_id = ?"
            params.append(project_filter)
    if query:
        where_sql += " AND (LOWER(prompt) LIKE ? OR LOWER(COALESCE(original_prompt, '')) LIKE ?)"
        params.extend([f"%{query}%", f"%{query}%"])

    conn = get_connection(current_app.config["DB_PATH"])
    try:
        total_row = conn.execute(
            f"SELECT COUNT(*) AS cnt FROM generations {where_sql}",
            params,
        ).fetchone()
        total = int(total_row["cnt"] or 0) if total_row else 0
        total_pages = max(1, math.ceil(total / per_page)) if total > 0 else 1

        rows = conn.execute(
            f"SELECT * FROM generations {where_sql} ORDER BY created_at DESC LIMIT ? OFFSET ?",
            [*params, per_page, offset],
        ).fetchall()
        items = [serialize_generation_row(r) for r in rows]
        return jsonify(
            {
                "videos": items,
                "pagination": {
                    "page": page,
                    "per_page": per_page,
                    "total": total,
                    "total_pages": total_pages,
                    "has_next": page < total_pages,
                    "has_prev": page > 1,
                },
            }
        )
    finally:
        conn.close()


@video_bp.get("/<job_id>")
def get_video(job_id: str):
    if not validate_safe_id(job_id):
        return jsonify({"error": "Invalid generation ID."}), 400
    identity = resolve_identity(request)
    settings = get_runtime_settings(current_app.config)
    job = get_job_by_id(
        current_app.config["DB_PATH"],
        job_id,
        identity.owner_key,
        settings=settings,
        refresh_signed_urls=True,
    )
    if not job:
        return jsonify({"error": "Generation not found."}), 404
    return jsonify({"video": job})


@video_bp.patch("/<job_id>")
def update_video(job_id: str):
    if not validate_safe_id(job_id):
        return jsonify({"error": "Invalid generation ID."}), 400
    identity = resolve_identity(request)
    data, err_resp = require_json_object(request)
    if err_resp:
        return err_resp
    assert data is not None

    project_id = data.get("project_id")
    if project_id is not None:
        project_id = str(project_id).strip() or None
        if project_id and not validate_safe_id(project_id):
            return jsonify({"error": "Invalid project ID."}), 400

    conn = get_connection(current_app.config["DB_PATH"])
    try:
        row = conn.execute(
            "SELECT id FROM generations WHERE id = ? AND owner_key = ?",
            (job_id, identity.owner_key),
        ).fetchone()
        if not row:
            return jsonify({"error": "Generation not found."}), 404

        if project_id:
            proj = conn.execute(
                "SELECT id FROM projects WHERE id = ? AND owner_key = ?",
                (project_id, identity.owner_key),
            ).fetchone()
            if not proj:
                return jsonify({"error": "Selected project does not exist."}), 400

        now_iso = time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())
        conn.execute(
            "UPDATE generations SET project_id = ?, updated_at = ? WHERE id = ?",
            (project_id, now_iso, job_id),
        )
        conn.commit()
        updated = conn.execute("SELECT * FROM generations WHERE id = ?", (job_id,)).fetchone()
        return jsonify({"video": serialize_generation_row(updated)})
    finally:
        conn.close()


@video_bp.delete("/<job_id>")
def delete_video(job_id: str):
    if not validate_safe_id(job_id):
        return jsonify({"error": "Invalid generation ID."}), 400
    identity = resolve_identity(request)
    conn = get_connection(current_app.config["DB_PATH"])
    try:
        row = conn.execute(
            "SELECT * FROM generations WHERE id = ? AND owner_key = ?",
            (job_id, identity.owner_key),
        ).fetchone()
        if not row:
            return jsonify({"error": "Generation not found."}), 404
        if row["status"] in ("queued", "processing", "downloading"):
            return jsonify({"error": "Cannot delete a job while it is actively generating."}), 409

        outputs = json.loads(row["outputs_json"] or "[]")
        conn.execute("DELETE FROM generations WHERE id = ? AND owner_key = ?", (job_id, identity.owner_key))
        conn.commit()
    finally:
        conn.close()

    videos_dir = Path(current_app.config["VIDEOS_DIR"])
    thumbs_dir = Path(current_app.config["THUMBNAILS_DIR"])
    settings = get_runtime_settings(current_app.config)
    for out in outputs:
        if out.get("filename"):
            p = ensure_path_within(videos_dir, str(out["filename"]))
            if p:
                p.unlink(missing_ok=True)
        if out.get("thumbnail_filename"):
            tp = ensure_path_within(thumbs_dir, str(out["thumbnail_filename"]))
            if tp:
                tp.unlink(missing_ok=True)
        if out.get("gcs_uri"):
            delete_gcs_object(settings, out["gcs_uri"])

    return jsonify({"deleted": True, "id": job_id})


def _resolve_output_file(job_id: str, index: int, owner_key: str) -> tuple[dict[str, Any], dict[str, Any]]:
    if not validate_safe_id(job_id) or index < 0:
        abort(404)
    conn = get_connection(current_app.config["DB_PATH"])
    try:
        row = conn.execute(
            "SELECT * FROM generations WHERE id = ? AND owner_key = ?",
            (job_id, owner_key),
        ).fetchone()
        if not row:
            abort(404)
        outputs = json.loads(row["outputs_json"] or "[]")
        if index < 0 or index >= len(outputs):
            abort(404)
        return dict(row), outputs[index]
    finally:
        conn.close()


def _serve_video_output(job_id: str, index: int, as_attachment: bool):
    owner_key, auth_status = resolve_media_owner(request, "video", job_id, index)
    if auth_status != 200 or not owner_key:
        abort(auth_status)

    _, out = _resolve_output_file(job_id, index, owner_key)
    filename = str(out.get("filename") or "")
    local_path = ensure_path_within(current_app.config["VIDEOS_DIR"], filename)
    dl_name = f"veostudio_{job_id[:8]}_clip{index + 1}.mp4" if as_attachment else None

    if local_path and local_path.is_file():
        return stream_local_media_response(
            request,
            local_path,
            mimetype="video/mp4",
            as_attachment=as_attachment,
            download_name=dl_name,
        )

    gcs_uri = out.get("gcs_uri")
    if gcs_uri and str(gcs_uri).startswith("gs://"):
        settings = get_runtime_settings(current_app.config)
        try:
            return stream_gcs_media_response(
                request,
                settings,
                str(gcs_uri),
                mimetype="video/mp4",
                as_attachment=as_attachment,
                download_name=dl_name,
            )
        except Exception:
            abort(404)

    abort(404)


@video_bp.get("/<job_id>/file/<int:index>")
def stream_video(job_id: str, index: int):
    return _serve_video_output(job_id, index, as_attachment=False)


@video_bp.get("/<job_id>/download/<int:index>")
def download_video(job_id: str, index: int):
    return _serve_video_output(job_id, index, as_attachment=True)


@video_bp.get("/<job_id>/thumbnail/<int:index>")
def video_thumbnail(job_id: str, index: int):
    owner_key, auth_status = resolve_media_owner(request, "video", job_id, index)
    if auth_status != 200 or not owner_key:
        abort(auth_status)
    _, out = _resolve_output_file(job_id, index, owner_key)
    thumb = out.get("thumbnail_filename")
    if not thumb:
        abort(404)
    thumb_path = ensure_path_within(current_app.config["THUMBNAILS_DIR"], str(thumb))
    if not thumb_path or not thumb_path.is_file():
        abort(404)
    return stream_local_media_response(request, thumb_path, mimetype="image/jpeg", is_upload_asset=True)


@video_bp.post("/download-batch")
def download_batch():
    """Bundle multiple selected video clips into a downloadable ZIP archive without unbounded RAM growth."""
    identity = resolve_identity(request)
    data, err_resp = require_json_object(request)
    if err_resp:
        return err_resp
    assert data is not None

    items = data.get("items") or []
    if not isinstance(items, list) or len(items) == 0:
        return jsonify({"error": "Select at least one completed video to download."}), 400
    if len(items) > 25:
        return jsonify({"error": "Batch download supports up to 25 clips at a time."}), 400

    settings = get_runtime_settings(current_app.config)
    videos_dir = Path(current_app.config["VIDEOS_DIR"])

    tmp_buf = tempfile.SpooledTemporaryFile(max_size=10 * 1024 * 1024, mode="w+b")
    added = 0
    with zipfile.ZipFile(tmp_buf, "w", compression=zipfile.ZIP_STORED) as zf:
        for seq, item in enumerate(items, start=1):
            if not isinstance(item, dict):
                continue
            job_id = str(item.get("job_id", "")).strip()
            if not validate_safe_id(job_id):
                continue
            try:
                index = int(item.get("output_index", 0) or 0)
            except (TypeError, ValueError):
                continue
            if index < 0:
                continue

            conn = get_connection(current_app.config["DB_PATH"])
            try:
                row = conn.execute(
                    "SELECT * FROM generations WHERE id = ? AND owner_key = ?",
                    (job_id, identity.owner_key),
                ).fetchone()
                if not row or row["status"] != "completed":
                    continue
                outputs = json.loads(row["outputs_json"] or "[]")
                if index >= len(outputs):
                    continue
                out = outputs[index]
            finally:
                conn.close()

            local_path = ensure_path_within(videos_dir, str(out.get("filename") or ""))
            arc_name = f"clip_{seq:02d}_{job_id[:8]}_out{index + 1}.mp4"
            if local_path and local_path.is_file():
                zf.write(local_path, arcname=arc_name)
                added += 1
            elif out.get("gcs_uri") and str(out["gcs_uri"]).startswith("gs://"):
                from ..services.storage_service import download_gcs_to_path

                if local_path is not None:
                    try:
                        download_gcs_to_path(settings, str(out["gcs_uri"]), local_path)
                        zf.write(local_path, arcname=arc_name)
                        added += 1
                    except Exception:
                        continue

    if added == 0:
        tmp_buf.close()
        return jsonify({"error": "None of the selected videos were available for download."}), 404

    tmp_buf.seek(0)
    stamp = time.strftime("%Y%m%d_%H%M%S", time.gmtime())
    return send_file(
        tmp_buf,
        mimetype="application/zip",
        as_attachment=True,
        download_name=f"veostudio_export_{stamp}.zip",
    )
