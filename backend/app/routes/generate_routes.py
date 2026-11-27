from __future__ import annotations

import json
import time
import uuid
from typing import Any

from flask import Blueprint, current_app, jsonify, make_response, request

from ..auth import check_endpoint_rate_limit, resolve_identity
from ..db import get_connection
from ..services.capabilities import MODES, get_full_capabilities_payload, validate_generation_payload
from ..services.generation_service import (
    ProviderConfigurationError,
    ProviderRequestError,
    check_provider_ready,
    enhance_prompt_with_gemini,
    get_runtime_settings,
)
from ..services.job_runner import launch_generation_job
from ..services.job_status_service import get_job_by_id, serialize_generation_row
from ..validation import require_json_object, validate_safe_id

generate_bp = Blueprint("generate", __name__, url_prefix="/api")

VALID_TEMPLATE_MODES = {m["key"] for m in MODES}
VALID_ASPECT_RATIOS = {"16:9", "9:16"}


def _utc_now() -> str:
    return time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())


def _serialize_generation(row: Any) -> dict[str, Any]:
    return serialize_generation_row(row)


def _verify_input_assets(db_path: Any, owner_key: str, cleaned: dict[str, Any]) -> dict[str, str]:
    errors: dict[str, str] = {}
    assets = cleaned["input_assets"]
    conn = get_connection(db_path)
    try:
        def _asset_exists(asset_id: str | None, expected_kind: str | None = None) -> bool:
            if not asset_id:
                return True
            if not validate_safe_id(asset_id):
                return False
            row = conn.execute(
                "SELECT id, kind FROM assets WHERE id = ? AND owner_key = ?",
                (asset_id, owner_key),
            ).fetchone()
            if not row:
                return False
            if expected_kind and row["kind"] != expected_kind:
                return False
            return True

        if assets["image_asset_id"] and not _asset_exists(assets["image_asset_id"], "image"):
            errors["image_asset_id"] = "Selected image asset could not be found."
        if assets["first_frame_asset_id"] and not _asset_exists(assets["first_frame_asset_id"], "image"):
            errors["first_frame_asset_id"] = "Selected first frame asset could not be found."
        if assets["last_frame_asset_id"] and not _asset_exists(assets["last_frame_asset_id"], "image"):
            errors["last_frame_asset_id"] = "Selected last frame asset could not be found."
        for ref in assets.get("reference_assets", []):
            if not _asset_exists(ref["asset_id"], "image"):
                errors["reference_asset_ids"] = f"Reference asset '{ref['asset_id']}' could not be found."
                break
        if assets["source_video_asset_id"] and not _asset_exists(assets["source_video_asset_id"], "video"):
            errors["source_video_asset_id"] = "Selected source video asset could not be found."
        if assets["mask_asset_id"] and not _asset_exists(assets["mask_asset_id"]):
            errors["mask_asset_id"] = "Selected mask asset could not be found."

        if assets["source_generation_id"]:
            if not validate_safe_id(assets["source_generation_id"]):
                errors["source_generation_id"] = "Invalid source generation ID."
            else:
                gen_row = conn.execute(
                    "SELECT id, status, outputs_json FROM generations WHERE id = ? AND owner_key = ?",
                    (assets["source_generation_id"], owner_key),
                ).fetchone()
                if not gen_row or gen_row["status"] != "completed":
                    errors["source_generation_id"] = "Selected source generation must be a completed video."
                else:
                    outs = json.loads(gen_row["outputs_json"] or "[]")
                    idx = assets.get("source_video_output_index", 0)
                    if idx < 0 or idx >= len(outs):
                        errors["source_generation_id"] = "Selected output clip index does not exist."

        if cleaned.get("project_id"):
            if not validate_safe_id(cleaned["project_id"]):
                errors["project_id"] = "Invalid project ID."
            else:
                proj = conn.execute(
                    "SELECT id FROM projects WHERE id = ? AND owner_key = ?",
                    (cleaned["project_id"], owner_key),
                ).fetchone()
                if not proj:
                    errors["project_id"] = "Selected project does not exist."
    finally:
        conn.close()
    return errors


def _submit_generation(payload: dict[str, Any]):
    identity = resolve_identity(request)
    max_outputs = current_app.config["MAX_OUTPUTS_PER_REQUEST"]

    cleaned, validation_errors = validate_generation_payload(payload, max_outputs_cap=max_outputs)
    if validation_errors:
        first_msg = next(iter(validation_errors.values()))
        return jsonify({"error": first_msg, "fields": validation_errors, "code": "VALIDATION_ERROR"}), 400

    asset_errors = _verify_input_assets(current_app.config["DB_PATH"], identity.owner_key, cleaned)
    if asset_errors:
        first_msg = next(iter(asset_errors.values()))
        return jsonify({"error": first_msg, "fields": asset_errors, "code": "ASSET_NOT_FOUND"}), 400

    custom_executor = current_app.extensions.get("veo_executor")
    if custom_executor is None:
        provider_ok, provider_info, runtime_settings = check_provider_ready(current_app.config)
        if not provider_ok:
            return (
                jsonify(
                    {
                        "error": provider_info,
                        "code": "PROVIDER_NOT_CONFIGURED",
                    }
                ),
                400,
            )
    else:
        runtime_settings = get_runtime_settings(current_app.config)

    model_id = (
        runtime_settings["veo_quality_model"]
        if cleaned["model_key"] == "veo-3.1-quality"
        else runtime_settings["veo_fast_model"]
    )

    job_id = uuid.uuid4().hex
    rate_limiter = current_app.extensions["rate_limiter"]
    decision = rate_limiter.acquire_slot(
        identity.rate_limit_keys,
        job_id=job_id,
        output_count=cleaned["number_of_outputs"],
    )

    if not decision.allowed:
        rl_payload = decision.to_status_dict(max_outputs)
        resp_body = {
            "error": decision.message,
            "code": decision.code,
            "remaining_seconds": decision.remaining_seconds,
            "cooldown_seconds": decision.cooldown_seconds,
            "cooldown_expires_at": decision.cooldown_expires_at,
            "active_jobs": decision.active_jobs,
            "max_simultaneous_jobs": decision.max_simultaneous_jobs,
            "daily_used": decision.daily_used,
            "daily_limit": decision.daily_limit,
            "daily_videos_used": decision.daily_videos_used,
            "daily_videos_limit": decision.daily_videos_limit,
            "rate_limit": rl_payload,
        }
        resp = make_response(jsonify(resp_body), 429)
        if decision.remaining_seconds > 0:
            resp.headers["Retry-After"] = str(decision.remaining_seconds)
        return resp

    now_iso = _utc_now()
    job_record = {
        "id": job_id,
        "owner_key": identity.owner_key,
        "user_id": identity.user["id"] if identity.user else None,
        "project_id": cleaned["project_id"],
        "mode": cleaned["mode"],
        "model_key": cleaned["model_key"],
        "model_id": model_id,
        "prompt": cleaned["prompt"],
        "original_prompt": cleaned["original_prompt"],
        "enhanced_prompt": cleaned["enhanced_prompt"],
        "negative_prompt": cleaned["negative_prompt"],
        "aspect_ratio": cleaned["aspect_ratio"],
        "resolution": cleaned["resolution"],
        "duration_seconds": cleaned["duration_seconds"],
        "generate_audio": cleaned["generate_audio"],
        "audio_dialogue": cleaned["audio_dialogue"],
        "audio_sfx": cleaned["audio_sfx"],
        "audio_ambience": cleaned["audio_ambience"],
        "number_of_outputs": cleaned["number_of_outputs"],
        "seed": cleaned["seed"],
        "edit_operation": cleaned["edit_operation"],
        "status": "queued",
        "progress": 5,
        "status_message": "Accepted. Submitting asynchronous Veo 3.1 job...",
        "error_code": None,
        "error_message": None,
        "operation_name": None,
        "input_assets": cleaned["input_assets"],
        "outputs": [],
        "created_at": now_iso,
        "updated_at": now_iso,
        "completed_at": None,
    }

    conn = get_connection(current_app.config["DB_PATH"])
    try:
        conn.execute(
            """
            INSERT INTO generations (
                id, owner_key, user_id, project_id, mode, model_key, model_id,
                prompt, original_prompt, enhanced_prompt, negative_prompt, aspect_ratio, resolution, duration_seconds,
                generate_audio, audio_dialogue, audio_sfx, audio_ambience,
                number_of_outputs, seed, edit_operation, status,
                progress, status_message, error_code, error_message, operation_name,
                input_assets_json, outputs_json, created_at, updated_at, completed_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                job_record["id"],
                job_record["owner_key"],
                job_record["user_id"],
                job_record["project_id"],
                job_record["mode"],
                job_record["model_key"],
                job_record["model_id"],
                job_record["prompt"],
                job_record["original_prompt"],
                job_record["enhanced_prompt"],
                job_record["negative_prompt"],
                job_record["aspect_ratio"],
                job_record["resolution"],
                job_record["duration_seconds"],
                None if job_record["generate_audio"] is None else int(bool(job_record["generate_audio"])),
                job_record["audio_dialogue"],
                job_record["audio_sfx"],
                job_record["audio_ambience"],
                job_record["number_of_outputs"],
                job_record["seed"],
                job_record["edit_operation"],
                job_record["status"],
                job_record["progress"],
                job_record["status_message"],
                None,
                None,
                None,
                json.dumps(job_record["input_assets"]),
                "[]",
                now_iso,
                now_iso,
                None,
            ),
        )
        conn.execute(
            """
            INSERT INTO prompt_history (id, owner_key, prompt, enhanced_prompt, mode, model_key, created_at)
            VALUES (?, ?, ?, NULL, ?, ?, ?)
            """,
            (
                uuid.uuid4().hex,
                identity.owner_key,
                cleaned["prompt"],
                cleaned["mode"],
                cleaned["model_key"],
                now_iso,
            ),
        )
        conn.commit()
    except Exception:
        rate_limiter.rollback_acceptance(
            identity.rate_limit_keys,
            job_id=job_id,
            output_count=cleaned["number_of_outputs"],
        )
        raise
    finally:
        conn.close()

    launch_generation_job(
        app_config=current_app.config,
        rate_limiter=rate_limiter,
        rate_limit_keys=identity.rate_limit_keys,
        job=job_record,
        custom_executor=custom_executor,
    )

    rl_status = decision.to_status_dict(max_outputs)
    return (
        jsonify(
            {
                "job_id": job_id,
                "status": "queued",
                "job": job_record,
                "cooldown_seconds": decision.cooldown_seconds,
                "remaining_seconds": decision.remaining_seconds,
                "cooldown_expires_at": decision.cooldown_expires_at,
                "rate_limit": rl_status,
            }
        ),
        202,
    )


@generate_bp.get("/capabilities")
def capabilities():
    payload = get_full_capabilities_payload(current_app.config["MAX_OUTPUTS_PER_REQUEST"])
    payload["rate_limits"] = {
        "cooldown_seconds": current_app.config["GENERATION_COOLDOWN_SECONDS"],
        "max_simultaneous_jobs": current_app.config["MAX_SIMULTANEOUS_JOBS"],
        "max_outputs_per_request": current_app.config["MAX_OUTPUTS_PER_REQUEST"],
        "daily_generation_limit": current_app.config["DAILY_GENERATION_LIMIT"],
        "daily_video_limit": current_app.config["DAILY_VIDEO_LIMIT"],
    }
    return jsonify(payload)


@generate_bp.get("/rate-limit/status")
def rate_limit_status():
    identity = resolve_identity(request)
    rate_limiter = current_app.extensions["rate_limiter"]
    status = rate_limiter.get_status(identity.rate_limit_keys).to_status_dict(
        current_app.config["MAX_OUTPUTS_PER_REQUEST"]
    )
    return jsonify(status)


@generate_bp.post("/generate")
def generate_video():
    payload, err_resp = require_json_object(request)
    if err_resp:
        return err_resp
    assert payload is not None
    return _submit_generation(payload)


@generate_bp.get("/jobs/<job_id>")
def get_job_status(job_id: str):
    """Asynchronous job status endpoint (exempt from cooldown)."""
    if not validate_safe_id(job_id):
        return jsonify({"error": "Invalid job ID."}), 400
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
        return jsonify({"error": "Job not found."}), 404

    # Merge any freshest progress snapshot cached in Redis coordinator
    coordinator = current_app.extensions.get("job_coordinator")
    if coordinator and job["status"] in ("queued", "processing", "downloading"):
        cached = coordinator.read_cached_state(job_id)
        if cached and cached.get("progress", 0) >= job.get("progress", 0):
            job["progress"] = cached.get("progress", job["progress"])
            if cached.get("status_message"):
                job["status_message"] = cached["status_message"]

    return jsonify({"job_id": job["id"], "status": job["status"], "job": job})


@generate_bp.post("/videos/<job_id>/regenerate")
def regenerate_video(job_id: str):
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
        existing = _serialize_generation(row)
    finally:
        conn.close()

    overrides, err_resp = require_json_object(request)
    if err_resp:
        return err_resp
    assert overrides is not None

    assets = existing["input_assets"]
    payload = {
        "mode": existing["mode"],
        "model_key": overrides.get("model_key", existing["model_key"]),
        "prompt": overrides.get("prompt", existing["prompt"]),
        "original_prompt": existing.get("original_prompt") or existing["prompt"],
        "enhanced_prompt": existing.get("enhanced_prompt"),
        "negative_prompt": overrides.get("negative_prompt", existing["negative_prompt"]),
        "duration_seconds": overrides.get("duration_seconds", existing["duration_seconds"]),
        "aspect_ratio": overrides.get("aspect_ratio", existing["aspect_ratio"]),
        "resolution": overrides.get("resolution", existing["resolution"]),
        "generate_audio": overrides.get("generate_audio", existing["generate_audio"]),
        "audio_dialogue": overrides.get("audio_dialogue", existing.get("audio_dialogue", "")),
        "audio_sfx": overrides.get("audio_sfx", existing.get("audio_sfx", "")),
        "audio_ambience": overrides.get("audio_ambience", existing.get("audio_ambience", "")),
        "number_of_outputs": overrides.get("number_of_outputs", existing["number_of_outputs"]),
        "seed": overrides.get("seed", existing["seed"]),
        "edit_operation": overrides.get("edit_operation", existing["edit_operation"]),
        "project_id": overrides.get("project_id", existing["project_id"]),
        "image_asset_id": assets.get("image_asset_id"),
        "first_frame_asset_id": assets.get("first_frame_asset_id"),
        "last_frame_asset_id": assets.get("last_frame_asset_id"),
        "reference_asset_ids": assets.get("reference_assets", []),
        "source_video_asset_id": assets.get("source_video_asset_id"),
        "source_generation_id": assets.get("source_generation_id"),
        "source_video_output_index": assets.get("source_video_output_index", 0),
        "mask_asset_id": assets.get("mask_asset_id"),
    }
    return _submit_generation(payload)


@generate_bp.post("/prompts/enhance")
def enhance_prompt():
    identity = resolve_identity(request)
    limit = int(current_app.config.get("ENHANCE_RATE_LIMIT_PER_MINUTE", 20))
    allowed, retry_after = check_endpoint_rate_limit("prompt_enhance", identity.owner_key, limit)
    if not allowed:
        resp = make_response(
            jsonify({"error": f"Too many prompt enhancement requests. Wait {retry_after}s."}),
            429,
        )
        resp.headers["Retry-After"] = str(retry_after)
        return resp

    data, err_resp = require_json_object(request)
    if err_resp:
        return err_resp
    assert data is not None

    prompt = str(data.get("prompt", "")).strip()
    mode = str(data.get("mode", "text_to_video")).strip()
    model_key = str(data.get("model_key", "veo-3.1-quality")).strip()

    if not prompt:
        return jsonify({"error": "Enter a prompt to enhance."}), 400
    if len(prompt) > 2000:
        return jsonify({"error": "Prompt exceeds 2,000 characters."}), 400
    if mode not in VALID_TEMPLATE_MODES:
        return jsonify({"error": "Invalid mode."}), 400

    try:
        enhanced = enhance_prompt_with_gemini(current_app.config, prompt, mode)
    except ProviderConfigurationError as exc:
        return jsonify({"error": str(exc), "code": "PROVIDER_NOT_CONFIGURED"}), 400
    except ProviderRequestError as exc:
        return jsonify({"error": str(exc), "code": "ENHANCE_FAILED"}), 502
    except Exception as exc:
        return jsonify({"error": f"Prompt enhancement failed: {exc}", "code": "ENHANCE_FAILED"}), 502

    conn = get_connection(current_app.config["DB_PATH"])
    try:
        conn.execute(
            """
            INSERT INTO prompt_history (id, owner_key, prompt, enhanced_prompt, mode, model_key, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?)
            """,
            (uuid.uuid4().hex, identity.owner_key, prompt, enhanced, mode, model_key, _utc_now()),
        )
        conn.commit()
    finally:
        conn.close()

    return jsonify({"original_prompt": prompt, "enhanced_prompt": enhanced})


@generate_bp.get("/prompts/history")
def list_prompt_history():
    identity = resolve_identity(request)
    conn = get_connection(current_app.config["DB_PATH"])
    try:
        rows = conn.execute(
            """
            SELECT id, prompt, enhanced_prompt, mode, model_key, created_at
            FROM prompt_history
            WHERE owner_key = ?
            ORDER BY created_at DESC
            LIMIT 40
            """,
            (identity.owner_key,),
        ).fetchall()
        return jsonify({"items": [dict(r) for r in rows]})
    finally:
        conn.close()


@generate_bp.delete("/prompts/history/<item_id>")
def delete_prompt_history_item(item_id: str):
    if not validate_safe_id(item_id):
        return jsonify({"error": "Invalid history item ID."}), 400
    identity = resolve_identity(request)
    conn = get_connection(current_app.config["DB_PATH"])
    try:
        conn.execute(
            "DELETE FROM prompt_history WHERE id = ? AND owner_key = ?",
            (item_id, identity.owner_key),
        )
        conn.commit()
        return jsonify({"deleted": True})
    finally:
        conn.close()


@generate_bp.delete("/prompts/history")
def clear_prompt_history():
    identity = resolve_identity(request)
    conn = get_connection(current_app.config["DB_PATH"])
    try:
        conn.execute("DELETE FROM prompt_history WHERE owner_key = ?", (identity.owner_key,))
        conn.commit()
        return jsonify({"cleared": True})
    finally:
        conn.close()


@generate_bp.get("/prompt-templates")
def list_prompt_templates():
    identity = resolve_identity(request)
    conn = get_connection(current_app.config["DB_PATH"])
    try:
        rows = conn.execute(
            "SELECT * FROM prompt_templates WHERE owner_key = ? ORDER BY created_at DESC",
            (identity.owner_key,),
        ).fetchall()
        return jsonify({"templates": [dict(r) for r in rows]})
    finally:
        conn.close()


@generate_bp.post("/prompt-templates")
def create_prompt_template():
    identity = resolve_identity(request)
    data, err_resp = require_json_object(request)
    if err_resp:
        return err_resp
    assert data is not None

    title = str(data.get("title", "")).strip()
    category = str(data.get("category", "Cinematic films")).strip()
    mode = str(data.get("mode", "text_to_video")).strip()
    aspect_ratio = str(data.get("aspect_ratio", "16:9")).strip()
    camera_preset = str(data.get("camera_preset", "")).strip()
    prompt = str(data.get("prompt", "")).strip()
    negative_prompt = str(data.get("negative_prompt", "")).strip()

    if len(title) < 2 or len(title) > 80:
        return jsonify({"error": "Template title must be between 2 and 80 characters."}), 400
    if len(prompt) < 3 or len(prompt) > 2000:
        return jsonify({"error": "Template prompt must be between 3 and 2,000 characters."}), 400
    if len(negative_prompt) > 1000:
        return jsonify({"error": "Negative prompt must not exceed 1,000 characters."}), 400
    if mode not in VALID_TEMPLATE_MODES:
        return jsonify({"error": "Invalid template mode."}), 400
    if aspect_ratio not in VALID_ASPECT_RATIOS:
        return jsonify({"error": "Aspect ratio must be 16:9 or 9:16."}), 400

    tpl_id = uuid.uuid4().hex
    now_iso = _utc_now()
    conn = get_connection(current_app.config["DB_PATH"])
    try:
        conn.execute(
            """
            INSERT INTO prompt_templates (
                id, owner_key, title, category, mode, aspect_ratio, camera_preset, prompt, negative_prompt, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (tpl_id, identity.owner_key, title, category, mode, aspect_ratio, camera_preset, prompt, negative_prompt, now_iso),
        )
        conn.commit()
        row = conn.execute("SELECT * FROM prompt_templates WHERE id = ?", (tpl_id,)).fetchone()
        return jsonify({"template": dict(row)}), 201
    finally:
        conn.close()


@generate_bp.delete("/prompt-templates/<tpl_id>")
def delete_prompt_template(tpl_id: str):
    if not validate_safe_id(tpl_id):
        return jsonify({"error": "Invalid template ID."}), 400
    identity = resolve_identity(request)
    conn = get_connection(current_app.config["DB_PATH"])
    try:
        cur = conn.execute(
            "DELETE FROM prompt_templates WHERE id = ? AND owner_key = ?",
            (tpl_id, identity.owner_key),
        )
        conn.commit()
        if cur.rowcount == 0:
            return jsonify({"error": "Template not found."}), 404
        return jsonify({"deleted": True, "id": tpl_id})
    finally:
        conn.close()
