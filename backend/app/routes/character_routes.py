from __future__ import annotations

import json
import time
import uuid
from typing import Any

from flask import Blueprint, current_app, has_app_context, jsonify, request

from ..auth import resolve_identity, sign_media_token
from ..db import get_connection
from ..validation import require_json_object, validate_safe_id

character_bp = Blueprint("characters", __name__, url_prefix="/api/characters")


def _utc_now() -> str:
    return time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())


def _serialize_character(row: Any, conn: Any) -> dict[str, Any]:
    item = dict(row)
    asset_ids = json.loads(item.pop("reference_asset_ids_json", "[]") or "[]")
    item["reference_asset_ids"] = asset_ids
    assets: list[dict[str, Any]] = []
    if asset_ids:
        placeholders = ",".join("?" for _ in asset_ids)
        rows = conn.execute(
            f"SELECT * FROM assets WHERE id IN ({placeholders}) AND owner_key = ?",
            [*asset_ids, item["owner_key"]],
        ).fetchall()
        by_id = {r["id"]: dict(r) for r in rows}
        can_sign = has_app_context()
        for aid in asset_ids:
            if aid in by_id:
                a = by_id[aid]
                a["file_url"] = f"/api/assets/{a['id']}/file"
                a["thumbnail_url"] = (
                    f"/api/assets/{a['id']}/thumbnail" if a.get("thumbnail_filename") else None
                )
                if can_sign:
                    a["media_token"] = sign_media_token(item["owner_key"], "asset", a["id"], 0)
                assets.append(a)
    item["reference_assets"] = assets
    return item


def _validate_character_assets(conn: Any, owner_key: str, raw_ids: Any) -> tuple[list[str], str | None]:
    if not isinstance(raw_ids, list):
        return [], "reference_asset_ids must be a list of image asset IDs."
    clean_ids = [str(x).strip() for x in raw_ids if str(x).strip()]
    if len(clean_ids) < 1:
        return [], "Upload or select at least 1 reference image for a character profile."
    if len(clean_ids) > 3:
        return [], "Character profiles support up to 3 subject reference images."
    for aid in clean_ids:
        if not validate_safe_id(aid):
            return [], f"Invalid reference image asset ID '{aid}'."
    placeholders = ",".join("?" for _ in clean_ids)
    rows = conn.execute(
        f"SELECT id FROM assets WHERE id IN ({placeholders}) AND owner_key = ? AND kind = 'image'",
        [*clean_ids, owner_key],
    ).fetchall()
    found = {r["id"] for r in rows}
    for aid in clean_ids:
        if aid not in found:
            return [], f"Reference image asset '{aid}' was not found."
    return clean_ids, None


@character_bp.get("")
def list_characters():
    identity = resolve_identity(request)
    conn = get_connection(current_app.config["DB_PATH"])
    try:
        rows = conn.execute(
            "SELECT * FROM characters WHERE owner_key = ? ORDER BY updated_at DESC",
            (identity.owner_key,),
        ).fetchall()
        return jsonify({"characters": [_serialize_character(r, conn) for r in rows]})
    finally:
        conn.close()


@character_bp.post("")
def create_character():
    identity = resolve_identity(request)
    data, err_resp = require_json_object(request)
    if err_resp:
        return err_resp
    assert data is not None

    name = str(data.get("name", "")).strip()
    description = str(data.get("description", "")).strip()
    style_notes = str(data.get("style_notes", "")).strip()

    if len(name) < 2 or len(name) > 80:
        return jsonify({"error": "Character name must be between 2 and 80 characters."}), 400
    if len(description) > 500 or len(style_notes) > 300:
        return jsonify({"error": "Character description or style notes exceed character limit."}), 400

    conn = get_connection(current_app.config["DB_PATH"])
    try:
        asset_ids, err = _validate_character_assets(conn, identity.owner_key, data.get("reference_asset_ids"))
        if err:
            return jsonify({"error": err}), 400

        char_id = uuid.uuid4().hex
        now_iso = _utc_now()
        conn.execute(
            """
            INSERT INTO characters (
                id, owner_key, name, description, style_notes, reference_asset_ids_json, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                char_id,
                identity.owner_key,
                name,
                description,
                style_notes,
                json.dumps(asset_ids),
                now_iso,
                now_iso,
            ),
        )
        conn.commit()
        row = conn.execute("SELECT * FROM characters WHERE id = ?", (char_id,)).fetchone()
        return jsonify({"character": _serialize_character(row, conn)}), 201
    finally:
        conn.close()


@character_bp.patch("/<char_id>")
def update_character(char_id: str):
    if not validate_safe_id(char_id):
        return jsonify({"error": "Invalid character ID."}), 400
    identity = resolve_identity(request)
    data, err_resp = require_json_object(request)
    if err_resp:
        return err_resp
    assert data is not None

    conn = get_connection(current_app.config["DB_PATH"])
    try:
        existing = conn.execute(
            "SELECT * FROM characters WHERE id = ? AND owner_key = ?",
            (char_id, identity.owner_key),
        ).fetchone()
        if not existing:
            return jsonify({"error": "Character profile not found."}), 404

        name = str(data.get("name", existing["name"])).strip()
        description = str(data.get("description", existing["description"])).strip()
        style_notes = str(data.get("style_notes", existing["style_notes"])).strip()

        if len(name) < 2 or len(name) > 80:
            return jsonify({"error": "Character name must be between 2 and 80 characters."}), 400
        if len(description) > 500 or len(style_notes) > 300:
            return jsonify({"error": "Character description or style notes exceed character limit."}), 400

        if "reference_asset_ids" in data:
            asset_ids, err = _validate_character_assets(conn, identity.owner_key, data["reference_asset_ids"])
            if err:
                return jsonify({"error": err}), 400
        else:
            asset_ids = json.loads(existing["reference_asset_ids_json"] or "[]")

        now_iso = _utc_now()
        conn.execute(
            """
            UPDATE characters
            SET name = ?, description = ?, style_notes = ?, reference_asset_ids_json = ?, updated_at = ?
            WHERE id = ?
            """,
            (name, description, style_notes, json.dumps(asset_ids), now_iso, char_id),
        )
        conn.commit()
        row = conn.execute("SELECT * FROM characters WHERE id = ?", (char_id,)).fetchone()
        return jsonify({"character": _serialize_character(row, conn)})
    finally:
        conn.close()


@character_bp.delete("/<char_id>")
def delete_character(char_id: str):
    if not validate_safe_id(char_id):
        return jsonify({"error": "Invalid character ID."}), 400
    identity = resolve_identity(request)
    conn = get_connection(current_app.config["DB_PATH"])
    try:
        cur = conn.execute(
            "DELETE FROM characters WHERE id = ? AND owner_key = ?",
            (char_id, identity.owner_key),
        )
        conn.commit()
        if cur.rowcount == 0:
            return jsonify({"error": "Character profile not found."}), 404
        return jsonify({"deleted": True, "id": char_id})
    finally:
        conn.close()
