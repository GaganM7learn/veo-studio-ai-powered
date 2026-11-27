from __future__ import annotations

import json
import time
import urllib.request
from pathlib import Path
from typing import Any, Callable

from flask import has_app_context

from ..auth import sign_media_token
from ..db import get_connection
from .media import extract_video_metadata_and_thumbnail
from .storage_service import (
    download_gcs_to_path,
    generate_signed_url,
    upload_bytes_to_gcs,
)


class GenerationTimeoutError(TimeoutError):
    pass


class GenerationRejectedError(RuntimeError):
    pass


class GenerationFailedError(RuntimeError):
    pass


def _utc_now() -> str:
    return time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())


def update_job_status(
    db_path: Any,
    job_id: str,
    *,
    status: str | None = None,
    progress: int | None = None,
    status_message: str | None = None,
    error_code: str | None = None,
    error_message: str | None = None,
    operation_name: str | None = None,
    outputs: list[dict[str, Any]] | None = None,
    completed: bool = False,
) -> None:
    now_iso = _utc_now()
    fields = ["updated_at = ?"]
    values: list[Any] = [now_iso]

    if status is not None:
        fields.append("status = ?")
        values.append(status)
    if progress is not None:
        fields.append("progress = ?")
        values.append(progress)
    if status_message is not None:
        fields.append("status_message = ?")
        values.append(status_message)
    if error_code is not None:
        fields.append("error_code = ?")
        values.append(error_code)
    if error_message is not None:
        fields.append("error_message = ?")
        values.append(error_message)
    if operation_name is not None:
        fields.append("operation_name = ?")
        values.append(operation_name)
    if outputs is not None:
        fields.append("outputs_json = ?")
        values.append(json.dumps(outputs))
    if completed:
        fields.append("completed_at = ?")
        values.append(now_iso)

    values.append(job_id)
    conn = get_connection(db_path)
    try:
        conn.execute(f"UPDATE generations SET {', '.join(fields)} WHERE id = ?", values)
        conn.commit()
    finally:
        conn.close()


def serialize_generation_row(
    row: Any,
    settings: dict[str, Any] | None = None,
    refresh_signed_urls: bool = False,
) -> dict[str, Any]:
    item = dict(row)
    item["generate_audio"] = None if item["generate_audio"] is None else bool(item["generate_audio"])
    item["input_assets"] = json.loads(item.pop("input_assets_json", "{}") or "{}")
    outputs = json.loads(item.pop("outputs_json", "[]") or "[]")
    can_sign_media = has_app_context()
    owner_key = item["owner_key"]
    for out in outputs:
        idx = int(out.get("index", 0))
        out["video_url"] = f"/api/videos/{item['id']}/file/{idx}"
        out["download_url"] = f"/api/videos/{item['id']}/download/{idx}"
        out["thumbnail_url"] = (
            f"/api/videos/{item['id']}/thumbnail/{idx}" if out.get("thumbnail_filename") else None
        )
        if can_sign_media:
            out["media_token"] = sign_media_token(owner_key, "video", item["id"], idx)
        gcs_uri = out.get("gcs_uri")
        if gcs_uri and refresh_signed_urls and settings and not out.get("signed_url"):
            signed = generate_signed_url(settings, gcs_uri)
            if signed:
                out["signed_url"] = signed
    item["outputs"] = outputs
    return item


def get_job_by_id(
    db_path: Path | str,
    job_id: str,
    owner_key: str,
    settings: dict[str, Any] | None = None,
    refresh_signed_urls: bool = False,
) -> dict[str, Any] | None:
    conn = get_connection(db_path)
    try:
        row = conn.execute(
            "SELECT * FROM generations WHERE id = ? AND owner_key = ?",
            (job_id, owner_key),
        ).fetchone()
        if not row:
            return None
        return serialize_generation_row(row, settings=settings, refresh_signed_urls=refresh_signed_urls)
    finally:
        conn.close()


def _materialize_output_video(
    client: Any,
    settings: dict[str, Any],
    job: dict[str, Any],
    idx: int,
    gen_video: Any,
    dest_path: Path,
) -> tuple[str | None, str | None]:
    """Ensure the generated video is stored in Google Cloud Storage and cached locally for thumbnails/streaming."""
    video_obj = getattr(gen_video, "video", None)
    if video_obj is None:
        raise GenerationFailedError("Vertex AI returned an empty video reference.")

    provider_uri: str | None = getattr(video_obj, "uri", None)
    video_bytes: bytes | None = getattr(video_obj, "video_bytes", None)
    gcs_uri: str | None = provider_uri if (provider_uri and provider_uri.startswith("gs://")) else None
    prefix = str(settings.get("gcs_prefix") or "veostudio").strip().strip("/") or "veostudio"
    target_blob = f"{prefix}/generations/{job['id']}/clip_{idx}.mp4"

    if gcs_uri:
        download_gcs_to_path(settings, gcs_uri, dest_path)
        signed_url = generate_signed_url(settings, gcs_uri)
        return gcs_uri, signed_url

    if video_bytes:
        dest_path.write_bytes(video_bytes)
        if settings.get("gcs_bucket_name"):
            gcs_uri = upload_bytes_to_gcs(settings, target_blob, video_bytes, content_type="video/mp4")
            signed_url = generate_signed_url(settings, gcs_uri)
            return gcs_uri, signed_url
        return None, None

    try:
        downloaded = client.files.download(file=video_obj)
        if hasattr(video_obj, "save"):
            video_obj.save(str(dest_path))
        elif isinstance(downloaded, (bytes, bytearray)) and len(downloaded) > 0:
            dest_path.write_bytes(bytes(downloaded))
        elif hasattr(downloaded, "save"):
            downloaded.save(str(dest_path))
    except Exception as sdk_exc:
        if provider_uri and str(provider_uri).startswith("http") and settings.get("gemini_api_key"):
            req = urllib.request.Request(
                provider_uri,
                headers={"x-goog-api-key": settings["gemini_api_key"]},
            )
            with urllib.request.urlopen(req, timeout=120) as resp:
                dest_path.write_bytes(resp.read())
        else:
            raise GenerationFailedError(f"Failed to download generated video: {sdk_exc}") from sdk_exc

    if not dest_path.exists() or dest_path.stat().st_size == 0:
        raise GenerationFailedError("Video download succeeded, but output file was empty.")

    if settings.get("gcs_bucket_name"):
        gcs_uri = upload_bytes_to_gcs(
            settings,
            target_blob,
            dest_path.read_bytes(),
            content_type="video/mp4",
        )
        signed_url = generate_signed_url(settings, gcs_uri)
        return gcs_uri, signed_url

    return provider_uri, None


def poll_operation_and_finalize(
    client: Any,
    operation: Any,
    app_config: dict[str, Any],
    settings: dict[str, Any],
    job: dict[str, Any],
    on_progress: Callable[[str, int, str, str | None], None],
) -> list[dict[str, Any]]:
    op_name = getattr(operation, "name", None)
    on_progress("processing", 25, "Queued on Google Cloud Vertex AI Veo 3.1...", op_name)

    poll_interval = max(1, int(app_config.get("POLL_INTERVAL_SECONDS", 8)))
    timeout_seconds = max(1, int(app_config.get("GENERATION_TIMEOUT_SECONDS", 900)))
    started = time.monotonic()
    poll_step = 0

    while not getattr(operation, "done", False):
        elapsed = time.monotonic() - started
        if elapsed >= timeout_seconds:
            raise GenerationTimeoutError(
                f"Video generation timed out after {int(elapsed)} seconds waiting for Vertex AI operation '{op_name or 'unknown'}'."
            )
        time.sleep(poll_interval)
        poll_step += 1
        pct = min(84, 25 + poll_step * 5)
        on_progress(
            "processing",
            pct,
            f"Rendering video frames & audio on Vertex AI ({int(time.monotonic() - started)}s elapsed)...",
            op_name,
        )
        try:
            operation = client.operations.get(operation)
        except Exception as poll_exc:
            raise GenerationFailedError(f"Failed polling Vertex AI operation status: {poll_exc}") from poll_exc

    op_error = getattr(operation, "error", None)
    if op_error:
        if isinstance(op_error, dict):
            code = op_error.get("code")
            msg = op_error.get("message") or str(op_error)
            detail = f"Vertex AI Veo 3.1 error ({code}): {msg}" if code else f"Vertex AI Veo 3.1 error: {msg}"
        else:
            detail = f"Vertex AI Veo 3.1 error: {op_error}"
        raise GenerationFailedError(detail)

    response = getattr(operation, "response", None) or getattr(operation, "result", None)
    if response is None:
        raise GenerationFailedError("Vertex AI operation completed without returning a response payload.")

    rai_reasons = getattr(response, "rai_media_filtered_reasons", None)
    rai_count = getattr(response, "rai_media_filtered_count", None)
    generated_videos = getattr(response, "generated_videos", None)

    if not generated_videos:
        if rai_reasons:
            reasons_text = ", ".join(str(r) for r in rai_reasons)
            raise GenerationRejectedError(
                f"Generation rejected by Google Veo Responsible AI filters: {reasons_text}"
            )
        if rai_count:
            raise GenerationRejectedError(
                f"Generation rejected: {rai_count} video(s) filtered by Vertex AI safety policies."
            )
        raise GenerationFailedError(
            "Vertex AI operation completed successfully, but returned zero generated videos."
        )

    on_progress(
        "downloading",
        88,
        f"Syncing {len(generated_videos)} generated video(s) from Google Cloud Storage...",
        op_name,
    )

    videos_dir = Path(app_config["VIDEOS_DIR"])
    thumbs_dir = Path(app_config["THUMBNAILS_DIR"])
    outputs: list[dict[str, Any]] = []

    for idx, gen_video in enumerate(generated_videos):
        filename = f"{job['id']}_{idx}.mp4"
        dest_path = videos_dir / filename
        gcs_uri, signed_url = _materialize_output_video(
            client=client,
            settings=settings,
            job=job,
            idx=idx,
            gen_video=gen_video,
            dest_path=dest_path,
        )

        thumb_name = f"vid_{job['id']}_{idx}.jpg"
        thumb_path = thumbs_dir / thumb_name
        w, h, dur, thumb_ok = extract_video_metadata_and_thumbnail(dest_path, thumb_path)

        outputs.append(
            {
                "index": idx,
                "filename": filename,
                "thumbnail_filename": thumb_name if thumb_ok else None,
                "size_bytes": dest_path.stat().st_size,
                "width": w,
                "height": h,
                "duration_seconds": dur or job.get("duration_seconds"),
                "gcs_uri": gcs_uri,
                "signed_url": signed_url,
                "provider_uri": gcs_uri or getattr(getattr(gen_video, "video", None), "uri", None),
            }
        )

    return outputs
