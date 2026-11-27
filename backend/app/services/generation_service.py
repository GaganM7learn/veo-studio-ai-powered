from __future__ import annotations

import inspect
import json
from pathlib import Path
from typing import Any, Callable

from ..db import get_connection
from .job_status_service import (
    GenerationFailedError,
    poll_operation_and_finalize,
)
from .storage_service import (
    StorageConfigurationError,
    build_output_gcs_prefix,
    has_fast_adc_or_gce,
    load_gcp_credentials,
    upload_file_to_gcs,
    verify_gcs_bucket,
)


class ProviderConfigurationError(RuntimeError):
    pass


class ProviderRequestError(RuntimeError):
    pass


SETTING_KEYS = (
    "use_vertexai",
    "google_cloud_project",
    "google_cloud_location",
    "google_application_credentials",
    "gcs_bucket_name",
    "gcs_prefix",
    "gemini_api_key",
    "veo_quality_model",
    "veo_fast_model",
    "gemini_text_model",
    "default_model_key",
    "default_aspect_ratio",
    "default_resolution",
)


def get_runtime_settings(app_config: dict[str, Any]) -> dict[str, Any]:
    stored: dict[str, str] = {}
    conn = get_connection(app_config["DB_PATH"])
    try:
        rows = conn.execute("SELECT key, value FROM app_settings").fetchall()
        for row in rows:
            stored[row["key"]] = row["value"]
    finally:
        conn.close()

    def _pick(key: str, env_default: Any) -> Any:
        if key in stored and stored[key] != "":
            return stored[key]
        return env_default

    use_vertex_raw = _pick("use_vertexai", str(app_config.get("USE_VERTEXAI", True)).lower())
    use_vertex = str(use_vertex_raw).strip().lower() in {"1", "true", "yes", "on"}

    return {
        "use_vertexai": use_vertex,
        "google_cloud_project": str(_pick("google_cloud_project", app_config.get("GOOGLE_CLOUD_PROJECT", ""))).strip(),
        "google_cloud_location": str(_pick("google_cloud_location", app_config.get("GOOGLE_CLOUD_LOCATION", "us-central1"))).strip()
        or "us-central1",
        "google_application_credentials": str(
            _pick("google_application_credentials", app_config.get("GOOGLE_APPLICATION_CREDENTIALS", ""))
        ).strip(),
        "gcs_bucket_name": str(_pick("gcs_bucket_name", app_config.get("GCS_BUCKET_NAME", ""))).strip(),
        "gcs_prefix": str(_pick("gcs_prefix", app_config.get("GCS_PREFIX", "veostudio"))).strip().strip("/")
        or "veostudio",
        "gemini_api_key": str(_pick("gemini_api_key", app_config.get("GEMINI_API_KEY", ""))).strip(),
        "veo_quality_model": str(_pick("veo_quality_model", app_config.get("VEO_QUALITY_MODEL", "veo-3.1-generate-001"))).strip(),
        "veo_fast_model": str(_pick("veo_fast_model", app_config.get("VEO_FAST_MODEL", "veo-3.1-fast-generate-001"))).strip(),
        "gemini_text_model": str(_pick("gemini_text_model", app_config.get("GEMINI_TEXT_MODEL", "gemini-2.5-flash"))).strip(),
        "default_model_key": str(_pick("default_model_key", "veo-3.1-quality")).strip(),
        "default_aspect_ratio": str(_pick("default_aspect_ratio", "16:9")).strip(),
        "default_resolution": str(_pick("default_resolution", "720p")).strip(),
    }


def mask_secret(value: str) -> str:
    if not value:
        return ""
    if len(value) <= 8:
        return "•" * len(value)
    return f"{value[:4]}{'•' * (len(value) - 8)}{value[-4:]}"


def _detect_credentials_status(settings: dict[str, Any]) -> tuple[bool, str, str]:
    cred_path = settings.get("google_application_credentials", "")
    if cred_path:
        p = Path(cred_path)
        if p.is_file():
            # Expose only the basename (never raw paths or JSON contents) to frontend
            return True, "service_account_file", p.name
        return False, "missing", ""
    try:
        import google.auth

        is_mocked = getattr(google.auth.default, "__module__", "") != "google.auth._default"
        if not is_mocked and not has_fast_adc_or_gce():
            return False, "missing", ""

        creds, _ = google.auth.default()
        if creds is not None:
            return True, "application_default", "ADC"
    except Exception:
        pass
    return False, "missing", ""


def get_public_settings(app_config: dict[str, Any]) -> dict[str, Any]:
    """Return frontend-safe settings metadata; NEVER expose API keys or GCP credentials to JavaScript."""
    s = get_runtime_settings(app_config)
    has_creds, cred_source, cred_label = _detect_credentials_status(s)
    has_vertex = bool(s["use_vertexai"] and s["google_cloud_project"] and s["gcs_bucket_name"] and has_creds)
    has_gemini_key = bool(s["gemini_api_key"])

    return {
        "provider_configured": has_vertex if s["use_vertexai"] else has_gemini_key,
        "provider_mode": "vertex_ai" if s["use_vertexai"] else "gemini_api",
        "use_vertexai": s["use_vertexai"],
        "google_cloud_project": s["google_cloud_project"],
        "google_cloud_location": s["google_cloud_location"],
        "gcs_bucket_name": s["gcs_bucket_name"],
        "gcs_prefix": s["gcs_prefix"],
        "has_credentials": has_creds,
        "credentials_source": cred_source,
        "credentials_label": cred_label,
        "has_gemini_api_key": has_gemini_key,
        "gemini_api_key_masked": mask_secret(s["gemini_api_key"]) if has_gemini_key else "",
        "veo_quality_model": s["veo_quality_model"],
        "veo_fast_model": s["veo_fast_model"],
        "gemini_text_model": s["gemini_text_model"],
        "default_model_key": s["default_model_key"],
        "default_aspect_ratio": s["default_aspect_ratio"],
        "default_resolution": s["default_resolution"],
    }


def check_provider_ready(app_config: dict[str, Any]) -> tuple[bool, str, dict[str, Any]]:
    settings = get_runtime_settings(app_config)
    if settings["use_vertexai"]:
        missing: list[str] = []
        if not settings["google_cloud_project"]:
            missing.append("GOOGLE_CLOUD_PROJECT")
        if not settings["gcs_bucket_name"]:
            missing.append("GCS_BUCKET_NAME")

        try:
            creds, detected_project = load_gcp_credentials(settings)
            if not settings["google_cloud_project"] and detected_project:
                settings["google_cloud_project"] = detected_project
                if "GOOGLE_CLOUD_PROJECT" in missing:
                    missing.remove("GOOGLE_CLOUD_PROJECT")
            _ = creds
        except StorageConfigurationError as exc:
            if missing:
                return (
                    False,
                    f"Google Cloud Vertex AI configuration incomplete. Missing: {', '.join(missing)}. {exc}",
                    settings,
                )
            return False, str(exc), settings

        if missing:
            return (
                False,
                f"Google Cloud Vertex AI is missing required settings: {', '.join(missing)}. "
                "Configure them in backend/.env or the Settings page before generating videos.",
                settings,
            )
        return True, "vertex_ai", settings

    if settings["gemini_api_key"]:
        return True, "gemini_api", settings

    return (
        False,
        "Google Cloud Vertex AI credentials (GOOGLE_CLOUD_PROJECT, GCS_BUCKET_NAME, and GCP credentials) "
        "or GEMINI_API_KEY are not configured. Open Settings or backend/.env to configure.",
        settings,
    )


def build_genai_client(settings: dict[str, Any]):
    try:
        from google import genai
    except ImportError as exc:
        raise ProviderConfigurationError(
            "google-genai SDK is not installed on the backend. Run: pip install -r requirements.txt"
        ) from exc

    if settings["use_vertexai"]:
        creds, resolved_project = load_gcp_credentials(settings)
        if not resolved_project:
            raise ProviderConfigurationError("GOOGLE_CLOUD_PROJECT is missing for Vertex AI.")
        return genai.Client(
            vertexai=True,
            project=resolved_project,
            location=settings["google_cloud_location"] or "us-central1",
            credentials=creds,
        )

    api_key = settings["gemini_api_key"]
    if not api_key:
        raise ProviderConfigurationError("GEMINI_API_KEY is not configured.")
    return genai.Client(api_key=api_key)


def test_provider_connection(
    app_config: dict[str, Any],
    override_settings: dict[str, Any] | None = None,
) -> dict[str, Any]:
    settings = get_runtime_settings(app_config)
    if override_settings:
        for k, v in override_settings.items():
            if k == "gemini_api_key" and (not v or "•" in str(v)):
                continue
            if k == "google_application_credentials" and not str(v or "").strip():
                continue
            settings[k] = v

    if settings["use_vertexai"] and not settings["google_cloud_project"]:
        raise ProviderConfigurationError("GOOGLE_CLOUD_PROJECT is required.")

    client = build_genai_client(settings)

    gcs_status = None
    if settings["use_vertexai"]:
        gcs_status = verify_gcs_bucket(settings)

    models_found: list[str] = []
    veo_models_found: list[str] = []
    # Check both model listing and explicit lookup of official Veo 3.1 models on Vertex AI
    try:
        pager = client.models.list(config={"page_size": 50})
        for idx, model in enumerate(pager):
            name = getattr(model, "name", "") or ""
            short = name.split("/")[-1]
            models_found.append(short)
            if "veo" in short.lower():
                veo_models_found.append(short)
            if idx >= 49:
                break
    except Exception:
        # On Vertex AI, models.list may omit publisher models; probe configured Veo models directly
        for model_id in (settings["veo_quality_model"], settings["veo_fast_model"]):
            if not model_id:
                continue
            try:
                m = client.models.get(model=model_id)
                if m:
                    veo_models_found.append(model_id)
            except Exception:
                pass

    return {
        "connected": True,
        "provider_mode": "vertex_ai" if settings["use_vertexai"] else "gemini_api",
        "project": settings["google_cloud_project"] if settings["use_vertexai"] else None,
        "location": settings["google_cloud_location"] if settings["use_vertexai"] else None,
        "gcs": gcs_status,
        "models_checked": len(models_found) or len(veo_models_found),
        "veo_models_discovered": veo_models_found[:10],
        "configured_quality_model": settings["veo_quality_model"],
        "configured_fast_model": settings["veo_fast_model"],
    }


def enhance_prompt_with_gemini(
    app_config: dict[str, Any],
    prompt: str,
    mode: str,
) -> str:
    clean_prompt = prompt.strip()
    if not clean_prompt:
        raise ProviderRequestError("Enter a prompt first before enhancing it.")

    settings = get_runtime_settings(app_config)
    if settings["use_vertexai"]:
        if not settings["google_cloud_project"]:
            raise ProviderConfigurationError("GOOGLE_CLOUD_PROJECT is missing for Vertex AI.")
        load_gcp_credentials(settings)
    elif not settings["gemini_api_key"]:
        raise ProviderConfigurationError("Vertex AI credentials or GEMINI_API_KEY must be configured.")

    client = build_genai_client(settings)
    system_instruction = (
        "You are an expert film director and Google Veo 3.1 prompt engineer. "
        "Convert the user's short or rough prompt into one cohesive, vivid, production-ready cinematic paragraph optimized for Veo 3.1. "
        "Preserve the user's core subject and intent while explicitly incorporating all six pillars: "
        "(1) Camera movement & lens (e.g., 35mm anamorphic dolly-in, tracking shot, handheld, crane reveal), "
        "(2) Lighting & color atmosphere (e.g., golden hour rim light, neon reflections, volumetric mist), "
        "(3) Subject movement & physics, "
        "(4) Environment & spatial depth, "
        "(5) Sound & acoustic cues (ambience, sound effects, or dialogue cadence), and "
        "(6) Visual style & texture. "
        "Output ONLY the enhanced prompt text with no quotes, bullet points, markdown, or preamble."
    )
    user_content = f"Generation mode: {mode}\nOriginal prompt: {clean_prompt}"
    response = client.models.generate_content(
        model=settings["gemini_text_model"] or "gemini-2.5-flash",
        contents=user_content,
        config={
            "system_instruction": system_instruction,
            "temperature": 0.7,
            "max_output_tokens": 350,
        },
    )
    text = (getattr(response, "text", None) or "").strip()
    if not text:
        raise ProviderRequestError("Gemini returned an empty response while enhancing prompt.")
    return text


def _filter_supported_kwargs(cls_or_fn: Any, raw_kwargs: dict[str, Any]) -> dict[str, Any]:
    fields = getattr(cls_or_fn, "model_fields", None)
    if isinstance(fields, dict):
        return {k: v for k, v in raw_kwargs.items() if k in fields and v is not None}
    try:
        sig = inspect.signature(cls_or_fn)
        return {k: v for k, v in raw_kwargs.items() if k in sig.parameters and v is not None}
    except (TypeError, ValueError):
        return {k: v for k, v in raw_kwargs.items() if v is not None}


def _load_asset_record(db_path: Path, asset_id: str, owner_key: str) -> dict[str, Any]:
    conn = get_connection(db_path)
    try:
        row = conn.execute(
            "SELECT * FROM assets WHERE id = ? AND owner_key = ?",
            (asset_id, owner_key),
        ).fetchone()
        if not row:
            raise ProviderRequestError(f"Referenced media asset '{asset_id}' was not found.")
        return dict(row)
    finally:
        conn.close()


def _types_image_from_asset(types_mod: Any, upload_dir: Path, asset: dict[str, Any]):
    file_path = upload_dir / asset["stored_filename"]
    if not file_path.exists():
        raise ProviderRequestError(f"Asset file '{asset['original_name']}' is missing from storage.")
    image_bytes = file_path.read_bytes()
    return types_mod.Image(image_bytes=image_bytes, mime_type=asset["mime_type"])


def _types_video_from_source(
    types_mod: Any,
    app_config: dict[str, Any],
    settings: dict[str, Any],
    owner_key: str,
    input_assets: dict[str, Any],
):
    gen_id = input_assets.get("source_generation_id")
    if gen_id:
        conn = get_connection(app_config["DB_PATH"])
        try:
            row = conn.execute(
                "SELECT * FROM generations WHERE id = ? AND owner_key = ?",
                (gen_id, owner_key),
            ).fetchone()
            if not row:
                raise ProviderRequestError("Selected source generation was not found.")
            outputs = json.loads(row["outputs_json"] or "[]")
            idx = int(input_assets.get("source_video_output_index") or 0)
            if idx < 0 or idx >= len(outputs):
                raise ProviderRequestError("Selected video clip output index is invalid.")
            out = outputs[idx]
            gcs_uri = out.get("gcs_uri") or out.get("provider_uri")
            if gcs_uri and str(gcs_uri).startswith("gs://"):
                return types_mod.Video(uri=gcs_uri, mime_type="video/mp4")
            video_path = Path(app_config["VIDEOS_DIR"]) / out["filename"]
            if not video_path.exists():
                raise ProviderRequestError("Source video file is missing from storage.")
            return types_mod.Video(video_bytes=video_path.read_bytes(), mime_type="video/mp4")
        finally:
            conn.close()

    asset_id = input_assets.get("source_video_asset_id")
    if asset_id:
        asset = _load_asset_record(app_config["DB_PATH"], asset_id, owner_key)
        file_path = Path(app_config["UPLOAD_DIR"]) / asset["stored_filename"]
        if not file_path.exists():
            raise ProviderRequestError("Uploaded source video file is missing from storage.")
        if settings.get("use_vertexai") and settings.get("gcs_bucket_name"):
            # Stage uploaded source video to GCS so Vertex AI extension/editing can reference gs:// URI
            gcs_uri = asset.get("gcs_uri")
            if not gcs_uri:
                blob_path = f"{settings['gcs_prefix']}/uploads/{asset['stored_filename']}"
                gcs_uri = upload_file_to_gcs(settings, file_path, blob_path, asset["mime_type"])
                conn = get_connection(app_config["DB_PATH"])
                try:
                    conn.execute("UPDATE assets SET gcs_uri = ? WHERE id = ?", (gcs_uri, asset_id))
                    conn.commit()
                finally:
                    conn.close()
            return types_mod.Video(uri=gcs_uri, mime_type=asset["mime_type"])
        return types_mod.Video(video_bytes=file_path.read_bytes(), mime_type=asset["mime_type"])

    raise ProviderRequestError("No source video was provided.")


def submit_and_poll_veo_generation(
    app_config: dict[str, Any],
    job: dict[str, Any],
    on_progress: Callable[[str, int, str, str | None], None],
) -> list[dict[str, Any]]:
    from google.genai import types

    ok, err_or_mode, settings = check_provider_ready(app_config)
    if not ok:
        raise ProviderConfigurationError(err_or_mode)

    client = build_genai_client(settings)
    model_id = (
        settings["veo_quality_model"]
        if job["model_key"] == "veo-3.1-quality"
        else settings["veo_fast_model"]
    )

    mode = job["mode"]
    owner_key = job["owner_key"]
    upload_dir = Path(app_config["UPLOAD_DIR"])
    db_path = Path(app_config["DB_PATH"])
    input_assets = job["input_assets"]

    on_progress("processing", 15, f"Submitting {mode.replace('_', ' ')} request to {model_id}...", None)

    raw_config: dict[str, Any] = {
        "number_of_videos": job["number_of_outputs"],
        "aspect_ratio": job.get("aspect_ratio"),
        "resolution": job.get("resolution"),
        "duration_seconds": job.get("duration_seconds"),
        "negative_prompt": job.get("negative_prompt") or None,
        "seed": job.get("seed"),
    }
    if settings["use_vertexai"] and settings.get("gcs_bucket_name"):
        raw_config["output_gcs_uri"] = build_output_gcs_prefix(settings, job["id"])

    if job.get("generate_audio") is not None:
        raw_config["generate_audio"] = bool(job["generate_audio"])

    image_arg = None
    video_arg = None

    if mode == "image_to_video":
        asset = _load_asset_record(db_path, input_assets["image_asset_id"], owner_key)
        image_arg = _types_image_from_asset(types, upload_dir, asset)
    elif mode == "first_frame_to_video":
        asset = _load_asset_record(db_path, input_assets["first_frame_asset_id"], owner_key)
        image_arg = _types_image_from_asset(types, upload_dir, asset)
    elif mode == "first_and_last_frame_to_video":
        first_asset = _load_asset_record(db_path, input_assets["first_frame_asset_id"], owner_key)
        last_asset = _load_asset_record(db_path, input_assets["last_frame_asset_id"], owner_key)
        image_arg = _types_image_from_asset(types, upload_dir, first_asset)
        raw_config["last_frame"] = _types_image_from_asset(types, upload_dir, last_asset)
    elif mode == "ingredients_to_video":
        ref_list = []
        ref_enum = getattr(types, "VideoGenerationReferenceType", None)
        for item in input_assets.get("reference_assets", []):
            asset = _load_asset_record(db_path, item["asset_id"], owner_key)
            ref_img = _types_image_from_asset(types, upload_dir, asset)
            raw_rtype = str(item.get("reference_type", "asset")).upper()
            rtype_val = getattr(ref_enum, raw_rtype, raw_rtype) if ref_enum else raw_rtype
            ref_list.append(
                types.VideoGenerationReferenceImage(
                    image=ref_img,
                    reference_type=rtype_val,
                )
            )
        raw_config["reference_images"] = ref_list
    elif mode == "video_extension":
        video_arg = _types_video_from_source(types, app_config, settings, owner_key, input_assets)
    elif mode == "video_editing":
        video_arg = _types_video_from_source(types, app_config, settings, owner_key, input_assets)
        edit_op = (job.get("edit_operation") or "REMOVE").upper()
        mask_asset_id = input_assets.get("mask_asset_id")
        if mask_asset_id and hasattr(types, "VideoGenerationMask"):
            mask_asset = _load_asset_record(db_path, mask_asset_id, owner_key)
            mask_img = _types_image_from_asset(types, upload_dir, mask_asset)
            mask_mode_val = edit_op
            if hasattr(types, "VideoGenerationMaskMode"):
                mask_mode_val = getattr(types.VideoGenerationMaskMode, edit_op, edit_op)
            raw_config["mask"] = types.VideoGenerationMask(image=mask_img, mask_mode=mask_mode_val)

    filtered_config = _filter_supported_kwargs(types.GenerateVideosConfig, raw_config)
    config_obj = types.GenerateVideosConfig(**filtered_config)

    effective_prompt = job["prompt"]
    if job.get("generate_audio"):
        audio_cues: list[str] = []
        if job.get("audio_dialogue"):
            audio_cues.append(f"Dialogue: {job['audio_dialogue']}")
        if job.get("audio_sfx"):
            audio_cues.append(f"Sound effects: {job['audio_sfx']}")
        if job.get("audio_ambience"):
            audio_cues.append(f"Background ambience: {job['audio_ambience']}")
        if audio_cues:
            effective_prompt = f"{effective_prompt}\nAudio direction — {'; '.join(audio_cues)}."

    gen_kwargs: dict[str, Any] = {
        "model": model_id,
        "prompt": effective_prompt,
        "config": config_obj,
    }
    if image_arg is not None:
        gen_kwargs["image"] = image_arg
    if video_arg is not None:
        gen_kwargs["video"] = video_arg

    try:
        operation = client.models.generate_videos(**gen_kwargs)
    except Exception as exc:
        raise GenerationFailedError(f"Vertex AI Veo 3.1 rejected generation request: {exc}") from exc

    return poll_operation_and_finalize(
        client=client,
        operation=operation,
        app_config=app_config,
        settings=settings,
        job=job,
        on_progress=on_progress,
    )

