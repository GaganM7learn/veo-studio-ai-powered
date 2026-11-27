from __future__ import annotations

import time
from pathlib import Path
from typing import Any

from flask import Blueprint, abort, current_app, has_app_context, jsonify, request

from ..auth import resolve_identity, resolve_media_owner, sign_media_token
from ..db import get_connection
from ..services.media import (
    MediaValidationError,
    save_base64_mask,
    save_uploaded_audio,
    save_uploaded_image,
    save_uploaded_video,
)
from ..services.streaming import stream_local_media_response
from ..validation import ensure_path_within, require_json_object, validate_safe_id

asset_bp = Blueprint("assets", __name__, url_prefix="/api/assets")
VALID_ASSET_KINDS = {"", "all", "image", "video", "audio", "mask"}


def _utc_now() -> str:
    return time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())


def _serialize_asset(row: Any) -> dict[str, Any]:
    item = dict(row)
    item["file_url"] = f"/api/assets/{item['id']}/file"
    item["thumbnail_url"] = (
        f"/api/assets/{item['id']}/thumbnail" if item.get("thumbnail_filename") else None
    )
    if has_app_context():
        item["media_token"] = sign_media_token(item["owner_key"], "asset", item["id"], 0)
    return item


def _insert_asset(owner_key: str, kind: str, meta: dict[str, Any]) -> dict[str, Any]:
    now_iso = _utc_now()
    conn = get_connection(current_app.config["DB_PATH"])
    try:
        conn.execute(
            """
            INSERT INTO assets (
                id, owner_key, kind, original_name, stored_filename, mime_type,
                size_bytes, width, height, duration_seconds, thumbnail_filename, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                meta["id"],
                owner_key,
                kind,
                meta["original_name"],
                meta["stored_filename"],
                meta["mime_type"],
                meta["size_bytes"],
                meta["width"],
                meta["height"],
                meta["duration_seconds"],
                meta["thumbnail_filename"],
                now_iso,
            ),
        )
        conn.commit()
        row = conn.execute("SELECT * FROM assets WHERE id = ?", (meta["id"],)).fetchone()
        return _serialize_asset(row)
    finally:
        conn.close()


@asset_bp.get("")
def list_assets():
    identity = resolve_identity(request)
    kind = request.args.get("kind", "").strip().lower()
    if kind not in VALID_ASSET_KINDS:
        return jsonify({"error": "Invalid asset kind filter."}), 400

    sql = "SELECT * FROM assets WHERE owner_key = ?"
    params: list[Any] = [identity.owner_key]
    if kind and kind != "all":
        sql += " AND kind = ?"
        params.append(kind)
    sql += " ORDER BY created_at DESC"

    conn = get_connection(current_app.config["DB_PATH"])
    try:
        rows = conn.execute(sql, params).fetchall()
        return jsonify({"assets": [_serialize_asset(r) for r in rows]})
    finally:
        conn.close()


@asset_bp.post("/upload-image")
def upload_image():
    identity = resolve_identity(request)
    file = request.files.get("file")
    if file is None or not file.filename:
        return jsonify({"error": "No image file provided."}), 400

    try:
        meta = save_uploaded_image(
            file,
            upload_dir=Path(current_app.config["UPLOAD_DIR"]),
            thumbnail_dir=Path(current_app.config["THUMBNAILS_DIR"]),
            max_bytes=current_app.config["MAX_IMAGE_UPLOAD_BYTES"],
            max_pixels=current_app.config.get("MAX_IMAGE_PIXELS", 25_000_000),
            max_dimension=current_app.config.get("MAX_IMAGE_DIMENSION", 8192),
        )
    except MediaValidationError as exc:
        return jsonify({"error": str(exc)}), 400

    asset = _insert_asset(identity.owner_key, "image", meta)
    return jsonify({"asset": asset}), 201


@asset_bp.post("/upload-video")
def upload_video():
    identity = resolve_identity(request)
    file = request.files.get("file")
    if file is None or not file.filename:
        return jsonify({"error": "No video file provided."}), 400

    try:
        meta = save_uploaded_video(
            file,
            upload_dir=Path(current_app.config["UPLOAD_DIR"]),
            thumbnail_dir=Path(current_app.config["THUMBNAILS_DIR"]),
            max_bytes=current_app.config["MAX_VIDEO_UPLOAD_BYTES"],
        )
    except MediaValidationError as exc:
        return jsonify({"error": str(exc)}), 400

    asset = _insert_asset(identity.owner_key, "video", meta)
    return jsonify({"asset": asset}), 201


@asset_bp.post("/upload-audio")
def upload_audio():
    identity = resolve_identity(request)
    file = request.files.get("file")
    if file is None or not file.filename:
        return jsonify({"error": "No audio file provided."}), 400

    try:
        meta = save_uploaded_audio(
            file,
            upload_dir=Path(current_app.config["UPLOAD_DIR"]),
            max_bytes=current_app.config.get("MAX_AUDIO_UPLOAD_BYTES", 50 * 1024 * 1024),
        )
    except MediaValidationError as exc:
        return jsonify({"error": str(exc)}), 400

    asset = _insert_asset(identity.owner_key, "audio", meta)
    return jsonify({"asset": asset}), 201


@asset_bp.post("/upload-mask")
def upload_mask():
    identity = resolve_identity(request)
    if request.files.get("file"):
        try:
            meta = save_uploaded_image(
                request.files["file"],
                upload_dir=Path(current_app.config["UPLOAD_DIR"]),
                thumbnail_dir=Path(current_app.config["THUMBNAILS_DIR"]),
                max_bytes=current_app.config["MAX_IMAGE_UPLOAD_BYTES"],
                max_pixels=current_app.config.get("MAX_IMAGE_PIXELS", 25_000_000),
                max_dimension=current_app.config.get("MAX_IMAGE_DIMENSION", 8192),
            )
        except MediaValidationError as exc:
            return jsonify({"error": str(exc)}), 400
    else:
        data, err_resp = require_json_object(request)
        if err_resp:
            return err_resp
        assert data is not None
        data_url = str(data.get("data_url", "")).strip()
        filename = str(data.get("filename", "mask.png")).strip() or "mask.png"
        if not data_url:
            return jsonify({"error": "No mask file or canvas data provided."}), 400
        try:
            meta = save_base64_mask(
                data_url,
                upload_dir=Path(current_app.config["UPLOAD_DIR"]),
                thumbnail_dir=Path(current_app.config["THUMBNAILS_DIR"]),
                max_bytes=current_app.config["MAX_IMAGE_UPLOAD_BYTES"],
                filename=filename,
                max_pixels=current_app.config.get("MAX_IMAGE_PIXELS", 25_000_000),
                max_dimension=current_app.config.get("MAX_IMAGE_DIMENSION", 8192),
            )
        except MediaValidationError as exc:
            return jsonify({"error": str(exc)}), 400

    asset = _insert_asset(identity.owner_key, "mask", meta)
    return jsonify({"asset": asset}), 201


@asset_bp.get("/<asset_id>/file")
def get_asset_file(asset_id: str):
    if not validate_safe_id(asset_id):
        abort(404)
    owner_key, auth_status = resolve_media_owner(request, "asset", asset_id, 0)
    if auth_status != 200 or not owner_key:
        abort(auth_status)

    conn = get_connection(current_app.config["DB_PATH"])
    try:
        row = conn.execute(
            "SELECT * FROM assets WHERE id = ? AND owner_key = ?",
            (asset_id, owner_key),
        ).fetchone()
        if not row:
            abort(404)
    finally:
        conn.close()

    file_path = ensure_path_within(current_app.config["UPLOAD_DIR"], row["stored_filename"])
    if not file_path or not file_path.is_file():
        abort(404)
    return stream_local_media_response(
        request,
        file_path,
        mimetype=row["mime_type"],
        is_upload_asset=True,
    )


@asset_bp.get("/<asset_id>/thumbnail")
def get_asset_thumbnail(asset_id: str):
    if not validate_safe_id(asset_id):
        abort(404)
    owner_key, auth_status = resolve_media_owner(request, "asset", asset_id, 0)
    if auth_status != 200 or not owner_key:
        abort(auth_status)

    conn = get_connection(current_app.config["DB_PATH"])
    try:
        row = conn.execute(
            "SELECT * FROM assets WHERE id = ? AND owner_key = ?",
            (asset_id, owner_key),
        ).fetchone()
        if not row or not row["thumbnail_filename"]:
            abort(404)
    finally:
        conn.close()

    thumb_path = ensure_path_within(current_app.config["THUMBNAILS_DIR"], row["thumbnail_filename"])
    if not thumb_path or not thumb_path.is_file():
        abort(404)
    return stream_local_media_response(
        request,
        thumb_path,
        mimetype="image/jpeg",
        is_upload_asset=True,
    )


@asset_bp.delete("/<asset_id>")
def delete_asset(asset_id: str):
    if not validate_safe_id(asset_id):
        return jsonify({"error": "Invalid asset ID."}), 400
    identity = resolve_identity(request)
    conn = get_connection(current_app.config["DB_PATH"])
    try:
        row = conn.execute(
            "SELECT * FROM assets WHERE id = ? AND owner_key = ?",
            (asset_id, identity.owner_key),
        ).fetchone()
        if not row:
            return jsonify({"error": "Asset not found."}), 404
        conn.execute("DELETE FROM assets WHERE id = ? AND owner_key = ?", (asset_id, identity.owner_key))
        conn.commit()
    finally:
        conn.close()

    fp = ensure_path_within(current_app.config["UPLOAD_DIR"], row["stored_filename"])
    if fp:
        fp.unlink(missing_ok=True)
    if row["thumbnail_filename"]:
        tp = ensure_path_within(current_app.config["THUMBNAILS_DIR"], row["thumbnail_filename"])
        if tp:
            tp.unlink(missing_ok=True)

    return jsonify({"deleted": True, "id": asset_id})
