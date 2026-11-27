from __future__ import annotations

import json
import time
import uuid
from typing import Any

from flask import Blueprint, current_app, jsonify, request

from ..auth import resolve_identity
from ..db import get_connection
from ..services.capabilities import MODES
from ..services.job_status_service import serialize_generation_row
from ..validation import require_json_object, validate_safe_id
from .generate_routes import _submit_generation

scene_bp = Blueprint("scenes", __name__, url_prefix="/api/projects")
VALID_SCENE_MODES = {m["key"] for m in MODES} - {"video_editing"}


def _utc_now() -> str:
    return time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())


def _serialize_scene(row: Any, conn: Any) -> dict[str, Any]:
    item = dict(row)
    item["generate_audio"] = bool(item["generate_audio"])
    item["character_ids"] = json.loads(item.pop("character_ids_json", "[]") or "[]")
    item["reference_asset_ids"] = json.loads(item.pop("reference_asset_ids_json", "[]") or "[]")

    generation = None
    if item.get("generation_id"):
        gen_row = conn.execute(
            "SELECT * FROM generations WHERE id = ? AND owner_key = ?",
            (item["generation_id"], item["owner_key"]),
        ).fetchone()
        if gen_row:
            generation = serialize_generation_row(gen_row)
    item["generation"] = generation
    return item


def _verify_project(conn: Any, project_id: str, owner_key: str):
    if not validate_safe_id(project_id):
        return None
    return conn.execute(
        "SELECT * FROM projects WHERE id = ? AND owner_key = ?",
        (project_id, owner_key),
    ).fetchone()


def _parse_duration(raw_val: Any, default: int = 8) -> tuple[int, str | None]:
    if raw_val in (None, ""):
        return default, None
    try:
        dur = int(raw_val)
    except (TypeError, ValueError):
        return default, "Duration must be an integer (4, 6, or 8)."
    if dur not in {4, 6, 8}:
        return default, "Duration must be 4, 6, or 8 seconds."
    return dur, None


def _filter_owned_ids(
    conn: Any,
    table: str,
    owner_key: str,
    raw_ids: Any,
    limit: int | None = None,
) -> tuple[list[str], str | None]:
    if raw_ids is None:
        return [], None
    if not isinstance(raw_ids, list):
        return [], f"Invalid list provided for {table}."
    clean = [str(x).strip() for x in raw_ids if str(x).strip()]
    if limit is not None:
        clean = clean[:limit]
    if not clean:
        return [], None
    for item_id in clean:
        if not validate_safe_id(item_id):
            return [], f"Invalid identifier in {table}."
    placeholders = ",".join("?" for _ in clean)
    rows = conn.execute(
        f"SELECT id FROM {table} WHERE id IN ({placeholders}) AND owner_key = ?",
        [*clean, owner_key],
    ).fetchall()
    found = {r["id"] for r in rows}
    if any(x not in found for x in clean):
        return [], f"One or more referenced {table} were not found."
    return clean, None


@scene_bp.get("/<project_id>/scenes")
def list_scenes(project_id: str):
    identity = resolve_identity(request)
    conn = get_connection(current_app.config["DB_PATH"])
    try:
        if not _verify_project(conn, project_id, identity.owner_key):
            return jsonify({"error": "Project not found."}), 404
        rows = conn.execute(
            "SELECT * FROM scenes WHERE project_id = ? AND owner_key = ? ORDER BY order_index ASC, created_at ASC",
            (project_id, identity.owner_key),
        ).fetchall()
        return jsonify({"scenes": [_serialize_scene(r, conn) for r in rows]})
    finally:
        conn.close()


@scene_bp.post("/<project_id>/scenes")
def create_scene(project_id: str):
    identity = resolve_identity(request)
    data, err_resp = require_json_object(request)
    if err_resp:
        return err_resp
    assert data is not None

    title = str(data.get("title", "")).strip() or "Untitled Scene"
    prompt = str(data.get("prompt", ""))
    negative_prompt = str(data.get("negative_prompt", ""))
    mode = str(data.get("mode", "text_to_video")).strip()
    model_key = str(data.get("model_key", "veo-3.1-quality")).strip()
    aspect_ratio = str(data.get("aspect_ratio", "16:9")).strip()
    resolution = str(data.get("resolution", "720p")).strip()
    duration_seconds, dur_err = _parse_duration(data.get("duration_seconds"), 8)
    generate_audio = bool(data.get("generate_audio", True))
    camera_preset = str(data.get("camera_preset", "")).strip()[:120]

    if dur_err:
        return jsonify({"error": dur_err}), 400
    if mode not in VALID_SCENE_MODES:
        return jsonify({"error": "Invalid scene generation mode."}), 400
    if model_key not in {"veo-3.1-quality", "veo-3.1-fast"}:
        return jsonify({"error": "Invalid model selection."}), 400
    if aspect_ratio not in {"16:9", "9:16"}:
        return jsonify({"error": "Aspect ratio must be 16:9 or 9:16."}), 400
    if resolution not in {"720p", "1080p"}:
        return jsonify({"error": "Resolution must be 720p or 1080p."}), 400
    if len(title) > 100:
        return jsonify({"error": "Scene title must not exceed 100 characters."}), 400
    if len(prompt) > 2000:
        return jsonify({"error": "Scene prompt must not exceed 2,000 characters."}), 400
    if len(negative_prompt) > 1000:
        return jsonify({"error": "Negative prompt must not exceed 1,000 characters."}), 400

    conn = get_connection(current_app.config["DB_PATH"])
    try:
        if not _verify_project(conn, project_id, identity.owner_key):
            return jsonify({"error": "Project not found."}), 404

        character_ids, c_err = _filter_owned_ids(
            conn, "characters", identity.owner_key, data.get("character_ids")
        )
        if c_err:
            return jsonify({"error": c_err}), 400
        ref_ids, r_err = _filter_owned_ids(
            conn, "assets", identity.owner_key, data.get("reference_asset_ids"), limit=3
        )
        if r_err:
            return jsonify({"error": r_err}), 400

        max_row = conn.execute(
            "SELECT COALESCE(MAX(order_index), -1) AS max_idx FROM scenes WHERE project_id = ?",
            (project_id,),
        ).fetchone()
        next_idx = int(max_row["max_idx"]) + 1

        scene_id = uuid.uuid4().hex
        now_iso = _utc_now()
        conn.execute(
            """
            INSERT INTO scenes (
                id, project_id, owner_key, order_index, title, prompt, negative_prompt,
                mode, model_key, aspect_ratio, resolution, duration_seconds, generate_audio,
                camera_preset, character_ids_json, reference_asset_ids_json, generation_id,
                created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?)
            """,
            (
                scene_id,
                project_id,
                identity.owner_key,
                next_idx,
                title,
                prompt,
                negative_prompt,
                mode,
                model_key,
                aspect_ratio,
                resolution,
                duration_seconds,
                int(generate_audio),
                camera_preset,
                json.dumps(character_ids),
                json.dumps(ref_ids),
                now_iso,
                now_iso,
            ),
        )
        conn.commit()
        row = conn.execute("SELECT * FROM scenes WHERE id = ?", (scene_id,)).fetchone()
        return jsonify({"scene": _serialize_scene(row, conn)}), 201
    finally:
        conn.close()


@scene_bp.patch("/<project_id>/scenes/<scene_id>")
def update_scene(project_id: str, scene_id: str):
    if not validate_safe_id(project_id) or not validate_safe_id(scene_id):
        return jsonify({"error": "Invalid project or scene ID."}), 400
    identity = resolve_identity(request)
    data, err_resp = require_json_object(request)
    if err_resp:
        return err_resp
    assert data is not None

    conn = get_connection(current_app.config["DB_PATH"])
    try:
        row = conn.execute(
            "SELECT * FROM scenes WHERE id = ? AND project_id = ? AND owner_key = ?",
            (scene_id, project_id, identity.owner_key),
        ).fetchone()
        if not row:
            return jsonify({"error": "Scene not found."}), 404

        title = str(data.get("title", row["title"])).strip() or row["title"]
        prompt = str(data.get("prompt", row["prompt"]))
        negative_prompt = str(data.get("negative_prompt", row["negative_prompt"]))
        mode = str(data.get("mode", row["mode"])).strip()
        model_key = str(data.get("model_key", row["model_key"])).strip()
        aspect_ratio = str(data.get("aspect_ratio", row["aspect_ratio"])).strip()
        resolution = str(data.get("resolution", row["resolution"])).strip()
        duration_seconds, dur_err = _parse_duration(
            data.get("duration_seconds", row["duration_seconds"]),
            int(row["duration_seconds"] or 8),
        )
        if dur_err:
            return jsonify({"error": dur_err}), 400
        if len(title) > 100:
            return jsonify({"error": "Scene title must not exceed 100 characters."}), 400
        if len(prompt) > 2000:
            return jsonify({"error": "Scene prompt must not exceed 2,000 characters."}), 400
        if len(negative_prompt) > 1000:
            return jsonify({"error": "Negative prompt must not exceed 1,000 characters."}), 400
        if mode not in VALID_SCENE_MODES:
            return jsonify({"error": "Invalid scene generation mode."}), 400
        if model_key not in {"veo-3.1-quality", "veo-3.1-fast"}:
            return jsonify({"error": "Invalid model selection."}), 400
        if aspect_ratio not in {"16:9", "9:16"}:
            return jsonify({"error": "Aspect ratio must be 16:9 or 9:16."}), 400
        if resolution not in {"720p", "1080p"}:
            return jsonify({"error": "Resolution must be 720p or 1080p."}), 400

        generate_audio = bool(
            data["generate_audio"] if "generate_audio" in data else row["generate_audio"]
        )
        camera_preset = str(data.get("camera_preset", row["camera_preset"] or "")).strip()[:120]

        if "character_ids" in data:
            character_ids, c_err = _filter_owned_ids(
                conn, "characters", identity.owner_key, data["character_ids"]
            )
            if c_err:
                return jsonify({"error": c_err}), 400
        else:
            character_ids = json.loads(row["character_ids_json"] or "[]")

        if "reference_asset_ids" in data:
            ref_ids, r_err = _filter_owned_ids(
                conn, "assets", identity.owner_key, data["reference_asset_ids"], limit=3
            )
            if r_err:
                return jsonify({"error": r_err}), 400
        else:
            ref_ids = json.loads(row["reference_asset_ids_json"] or "[]")

        now_iso = _utc_now()
        conn.execute(
            """
            UPDATE scenes
            SET title = ?, prompt = ?, negative_prompt = ?, mode = ?, model_key = ?,
                aspect_ratio = ?, resolution = ?, duration_seconds = ?, generate_audio = ?,
                camera_preset = ?, character_ids_json = ?, reference_asset_ids_json = ?, updated_at = ?
            WHERE id = ?
            """,
            (
                title,
                prompt,
                negative_prompt,
                mode,
                model_key,
                aspect_ratio,
                resolution,
                duration_seconds,
                int(generate_audio),
                camera_preset,
                json.dumps(character_ids),
                json.dumps(ref_ids),
                now_iso,
                scene_id,
            ),
        )
        conn.commit()
        updated = conn.execute("SELECT * FROM scenes WHERE id = ?", (scene_id,)).fetchone()
        return jsonify({"scene": _serialize_scene(updated, conn)})
    finally:
        conn.close()


@scene_bp.post("/<project_id>/scenes/reorder")
def reorder_scenes(project_id: str):
    if not validate_safe_id(project_id):
        return jsonify({"error": "Invalid project ID."}), 400
    identity = resolve_identity(request)
    data, err_resp = require_json_object(request)
    if err_resp:
        return err_resp
    assert data is not None

    scene_ids = data.get("scene_ids")
    if not isinstance(scene_ids, list) or not scene_ids:
        return jsonify({"error": "scene_ids must be a non-empty list."}), 400

    conn = get_connection(current_app.config["DB_PATH"])
    try:
        if not _verify_project(conn, project_id, identity.owner_key):
            return jsonify({"error": "Project not found."}), 404

        now_iso = _utc_now()
        for idx, sid in enumerate(scene_ids):
            if not validate_safe_id(str(sid)):
                continue
            conn.execute(
                "UPDATE scenes SET order_index = ?, updated_at = ? WHERE id = ? AND project_id = ? AND owner_key = ?",
                (idx, now_iso, str(sid), project_id, identity.owner_key),
            )
        conn.commit()
        rows = conn.execute(
            "SELECT * FROM scenes WHERE project_id = ? AND owner_key = ? ORDER BY order_index ASC",
            (project_id, identity.owner_key),
        ).fetchall()
        return jsonify({"scenes": [_serialize_scene(r, conn) for r in rows]})
    finally:
        conn.close()


@scene_bp.delete("/<project_id>/scenes/<scene_id>")
def delete_scene(project_id: str, scene_id: str):
    if not validate_safe_id(project_id) or not validate_safe_id(scene_id):
        return jsonify({"error": "Invalid project or scene ID."}), 400
    identity = resolve_identity(request)
    conn = get_connection(current_app.config["DB_PATH"])
    try:
        cur = conn.execute(
            "DELETE FROM scenes WHERE id = ? AND project_id = ? AND owner_key = ?",
            (scene_id, project_id, identity.owner_key),
        )
        conn.commit()
        if cur.rowcount == 0:
            return jsonify({"error": "Scene not found."}), 404
        return jsonify({"deleted": True, "id": scene_id})
    finally:
        conn.close()


@scene_bp.post("/<project_id>/scenes/<scene_id>/generate")
def generate_scene(project_id: str, scene_id: str):
    """Generate a single scene through the strict 30s cooldown & Vertex AI pipeline."""
    if not validate_safe_id(project_id) or not validate_safe_id(scene_id):
        return jsonify({"error": "Invalid project or scene ID."}), 400
    identity = resolve_identity(request)
    conn = get_connection(current_app.config["DB_PATH"])
    try:
        row = conn.execute(
            "SELECT * FROM scenes WHERE id = ? AND project_id = ? AND owner_key = ?",
            (scene_id, project_id, identity.owner_key),
        ).fetchone()
        if not row:
            return jsonify({"error": "Scene not found."}), 404
        scene = dict(row)
        char_ids = json.loads(scene["character_ids_json"] or "[]")
        extra_ref_ids = json.loads(scene["reference_asset_ids_json"] or "[]")

        collected_refs: list[dict[str, str]] = []
        seen_assets: set[str] = set()
        char_notes: list[str] = []

        if char_ids:
            placeholders = ",".join("?" for _ in char_ids)
            char_rows = conn.execute(
                f"SELECT * FROM characters WHERE id IN ({placeholders}) AND owner_key = ?",
                [*char_ids, identity.owner_key],
            ).fetchall()
            for crow in char_rows:
                if crow["description"]:
                    char_notes.append(f"{crow['name']}: {crow['description']}")
                for aid in json.loads(crow["reference_asset_ids_json"] or "[]"):
                    if aid not in seen_assets and len(collected_refs) < 3:
                        seen_assets.add(aid)
                        collected_refs.append({"asset_id": aid, "reference_type": "asset"})

        for aid in extra_ref_ids:
            if aid not in seen_assets and len(collected_refs) < 3:
                seen_assets.add(aid)
                collected_refs.append({"asset_id": aid, "reference_type": "asset"})
    finally:
        conn.close()

    base_prompt = str(scene["prompt"] or "").strip()
    if not base_prompt:
        return jsonify({"error": "Scene prompt cannot be empty before generating."}), 400

    prompt_parts = [base_prompt]
    if scene.get("camera_preset") and scene["camera_preset"].lower() not in base_prompt.lower():
        prompt_parts.append(f"Camera motion: {scene['camera_preset']}.")
    if char_notes:
        prompt_parts.append("Character consistency: " + "; ".join(char_notes) + ".")
    final_prompt = " ".join(prompt_parts)[:2000]

    use_ingredients = len(collected_refs) > 0
    target_mode = "ingredients_to_video" if use_ingredients else (scene["mode"] or "text_to_video")
    target_duration = 8 if use_ingredients else (scene["duration_seconds"] or 8)
    target_res = scene["resolution"] or "720p"
    if target_res == "1080p":
        target_duration = 8
    if scene["model_key"] == "veo-3.1-fast" and target_mode == "ingredients_to_video":
        target_res = "720p"

    gen_payload: dict[str, Any] = {
        "mode": target_mode,
        "model_key": scene["model_key"] or "veo-3.1-quality",
        "prompt": final_prompt,
        "negative_prompt": scene["negative_prompt"] or "",
        "aspect_ratio": scene["aspect_ratio"] or "16:9",
        "resolution": target_res,
        "duration_seconds": target_duration,
        "generate_audio": bool(scene["generate_audio"]),
        "number_of_outputs": 1,
        "project_id": project_id,
    }
    if use_ingredients:
        gen_payload["reference_asset_ids"] = collected_refs

    response = _submit_generation(gen_payload)
    if isinstance(response, tuple):
        resp_obj, status_code = response
    else:
        resp_obj, status_code = response, response.status_code

    if status_code == 202:
        body = resp_obj.get_json()
        job_id = body["job_id"]
        conn2 = get_connection(current_app.config["DB_PATH"])
        try:
            conn2.execute(
                "UPDATE scenes SET generation_id = ?, updated_at = ? WHERE id = ?",
                (job_id, _utc_now(), scene_id),
            )
            conn2.commit()
            updated = conn2.execute("SELECT * FROM scenes WHERE id = ?", (scene_id,)).fetchone()
            body["scene"] = _serialize_scene(updated, conn2)
        finally:
            conn2.close()
        return jsonify(body), 202

    return response
