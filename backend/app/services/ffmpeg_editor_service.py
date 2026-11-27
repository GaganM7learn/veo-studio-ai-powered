from __future__ import annotations

import json
import subprocess
import uuid
from pathlib import Path
from typing import Any

from ..db import get_connection
from .generation_service import get_runtime_settings
from .media import (
    extract_video_metadata_and_thumbnail,
    get_ffmpeg_executable,
    probe_media_info,
)
from .storage_service import download_gcs_to_path


class EditorProcessingError(RuntimeError):
    pass


EXPORT_RESOLUTIONS = {
    "720p_landscape": (1280, 720),
    "1080p_landscape": (1920, 1080),
    "720p_portrait": (720, 1280),
    "1080p_portrait": (1080, 1920),
}


def get_editor_capabilities() -> dict[str, Any]:
    ffmpeg_exe = get_ffmpeg_executable()
    version_line = None
    if ffmpeg_exe:
        try:
            proc = subprocess.run(
                [ffmpeg_exe, "-version"],
                capture_output=True,
                text=True,
                timeout=8,
                check=False,
            )
            first = (proc.stdout or "").splitlines()
            version_line = first[0] if first else "FFmpeg available"
        except Exception:
            version_line = "FFmpeg available"

    return {
        "ffmpeg_available": bool(ffmpeg_exe),
        "ffmpeg_version": version_line,
        "supported_features": [
            "video_preview",
            "multi_clip_timeline",
            "scene_reordering",
            "trim_controls",
            "audio_track_mixing",
            "audio_track_replacement",
            "clip_volume_and_mute",
            "mp4_stitch_and_export",
        ],
        "unsupported_features": [
            "ai_object_removal",
            "ai_outpainting",
            "ai_inpainting",
        ],
        "export_resolutions": [
            {"key": "720p_landscape", "label": "720p (16:9 Landscape)", "width": 1280, "height": 720},
            {"key": "1080p_landscape", "label": "1080p (16:9 Landscape)", "width": 1920, "height": 1080},
            {"key": "720p_portrait", "label": "720p (9:16 Portrait)", "width": 720, "height": 1280},
            {"key": "1080p_portrait", "label": "1080p (9:16 Portrait)", "width": 1080, "height": 1920},
        ],
    }


def _resolve_clip_path(
    app_config: dict[str, Any],
    owner_key: str,
    clip: dict[str, Any],
) -> Path:
    if not isinstance(clip, dict):
        raise EditorProcessingError("Each timeline clip entry must be an object.")
    source_type = str(clip.get("source_type", "")).strip()
    source_id = str(clip.get("source_id", "")).strip()
    conn = get_connection(app_config["DB_PATH"])
    try:
        if source_type == "generation":
            row = conn.execute(
                "SELECT * FROM generations WHERE id = ? AND owner_key = ?",
                (source_id, owner_key),
            ).fetchone()
            if not row or row["status"] != "completed":
                raise EditorProcessingError(f"Generation '{source_id}' is not completed or not found.")
            outputs = json.loads(row["outputs_json"] or "[]")
            try:
                idx = int(clip.get("output_index", 0) or 0)
            except (TypeError, ValueError) as exc:
                raise EditorProcessingError("Clip output_index must be an integer.") from exc
            if idx < 0 or idx >= len(outputs):
                raise EditorProcessingError("Selected clip index does not exist.")
            out = outputs[idx]
            local_path = Path(app_config["VIDEOS_DIR"]) / out["filename"]
            if local_path.exists():
                return local_path
            if out.get("gcs_uri"):
                settings = get_runtime_settings(app_config)
                download_gcs_to_path(settings, out["gcs_uri"], local_path)
                return local_path
            raise EditorProcessingError("Source video file is missing from storage.")

        if source_type == "asset":
            row = conn.execute(
                "SELECT * FROM assets WHERE id = ? AND owner_key = ? AND kind = 'video'",
                (source_id, owner_key),
            ).fetchone()
            if not row:
                raise EditorProcessingError(f"Video asset '{source_id}' was not found.")
            local_path = Path(app_config["UPLOAD_DIR"]) / row["stored_filename"]
            if not local_path.exists():
                raise EditorProcessingError("Uploaded video file is missing from storage.")
            return local_path

        raise EditorProcessingError(f"Unsupported clip source_type '{source_type}'.")
    finally:
        conn.close()


def _resolve_audio_path(
    app_config: dict[str, Any],
    owner_key: str,
    asset_id: str,
) -> Path:
    conn = get_connection(app_config["DB_PATH"])
    try:
        row = conn.execute(
            "SELECT * FROM assets WHERE id = ? AND owner_key = ? AND kind = 'audio'",
            (asset_id, owner_key),
        ).fetchone()
        if not row:
            raise EditorProcessingError(f"Audio track asset '{asset_id}' was not found.")
        local_path = Path(app_config["UPLOAD_DIR"]) / row["stored_filename"]
        if not local_path.exists():
            raise EditorProcessingError("Uploaded audio file is missing from storage.")
        return local_path
    finally:
        conn.close()


def render_timeline_with_ffmpeg(
    app_config: dict[str, Any],
    owner_key: str,
    payload: dict[str, Any],
) -> dict[str, Any]:
    ffmpeg_exe = get_ffmpeg_executable()
    if not ffmpeg_exe:
        raise EditorProcessingError(
            "FFmpeg executable was not found on the server. Install ffmpeg or imageio-ffmpeg."
        )

    if not isinstance(payload, dict):
        raise EditorProcessingError("Timeline payload must be a JSON object.")

    clips = payload.get("clips") or []
    if not isinstance(clips, list) or len(clips) == 0:
        raise EditorProcessingError("Add at least 1 video clip to the timeline before exporting.")
    if len(clips) > 20:
        raise EditorProcessingError("Timeline export supports up to 20 clips per render.")

    res_key = str(payload.get("resolution_preset") or "720p_landscape")
    if res_key not in EXPORT_RESOLUTIONS:
        res_key = "720p_landscape"
    target_w, target_h = EXPORT_RESOLUTIONS[res_key]
    try:
        fps = 30 if int(payload.get("fps") or 24) == 30 else 24
    except (TypeError, ValueError) as exc:
        raise EditorProcessingError("FPS must be 24 or 30.") from exc

    title = str(payload.get("title") or "Untitled Cut").strip() or "Untitled Cut"
    if len(title) > 100:
        title = title[:100]

    # Resolve all input clips and audio track
    resolved_clips: list[dict[str, Any]] = []
    for i, clip in enumerate(clips):
        path = _resolve_clip_path(app_config, owner_key, clip)
        probe = probe_media_info(path)
        src_dur = probe.get("duration_seconds") or 8.0

        try:
            trim_start = float(clip.get("trim_start") or 0.0)
            raw_end = clip.get("trim_end")
            trim_end = float(raw_end) if raw_end not in (None, "") else float(src_dur)
            vol = float(clip.get("volume", 1.0) if clip.get("volume") is not None else 1.0)
        except (TypeError, ValueError) as exc:
            raise EditorProcessingError(f"Clip {i + 1} has invalid numeric trim or volume values.") from exc

        trim_start = max(0.0, trim_start)
        trim_end = min(float(src_dur), trim_end) if src_dur > 0 else trim_end

        if trim_end <= trim_start + 0.05:
            raise EditorProcessingError(
                f"Clip {i + 1} has invalid trim range ({trim_start:.2f}s to {trim_end:.2f}s)."
            )

        mute_audio = bool(clip.get("mute_audio", False))
        vol = max(0.0, min(2.0, vol))

        resolved_clips.append(
            {
                "path": path,
                "trim_start": round(trim_start, 3),
                "duration": round(trim_end - trim_start, 3),
                "has_audio": bool(probe.get("has_audio")),
                "mute_audio": mute_audio,
                "volume": vol,
            }
        )

    audio_track = payload.get("audio_track") or None
    audio_path: Path | None = None
    audio_offset = 0.0
    audio_volume = 0.85
    replace_original_audio = False
    if isinstance(audio_track, dict) and audio_track.get("asset_id"):
        audio_path = _resolve_audio_path(app_config, owner_key, str(audio_track["asset_id"]))
        try:
            audio_offset = max(0.0, float(audio_track.get("start_offset") or 0.0))
            audio_volume = max(0.0, min(2.0, float(audio_track.get("volume") if audio_track.get("volume") is not None else 0.85)))
        except (TypeError, ValueError) as exc:
            raise EditorProcessingError("Audio track offset and volume must be valid numbers.") from exc
        replace_original_audio = bool(audio_track.get("replace_original", False))

    export_id = uuid.uuid4().hex
    out_filename = f"export_{export_id}.mp4"
    out_path = Path(app_config["VIDEOS_DIR"]) / out_filename
    thumb_filename = f"export_{export_id}.jpg"
    thumb_path = Path(app_config["THUMBNAILS_DIR"]) / thumb_filename

    # Build FFmpeg command & filter_complex
    cmd: list[str] = [ffmpeg_exe, "-y"]
    for c in resolved_clips:
        cmd.extend(["-ss", f"{c['trim_start']:.3f}", "-t", f"{c['duration']:.3f}", "-i", str(c["path"])])

    audio_input_idx = None
    if audio_path is not None:
        audio_input_idx = len(resolved_clips)
        if audio_offset > 0:
            cmd.extend(["-ss", f"{audio_offset:.3f}"])
        cmd.extend(["-stream_loop", "-1", "-i", str(audio_path)])

    filter_parts: list[str] = []
    concat_inputs: list[str] = []

    for idx, c in enumerate(resolved_clips):
        v_label = f"[v{idx}]"
        a_label = f"[a{idx}]"
        filter_parts.append(
            f"[{idx}:v]scale={target_w}:{target_h}:force_original_aspect_ratio=decrease,"
            f"pad={target_w}:{target_h}:(ow-iw)/2:(oh-ih)/2:black,"
            f"setsar=1,fps={fps},format=yuv420p{v_label}"
        )
        if c["has_audio"] and not c["mute_audio"] and c["volume"] > 0 and not replace_original_audio:
            filter_parts.append(
                f"[{idx}:a]aformat=sample_rates=44100:channel_layouts=stereo,volume={c['volume']:.2f}{a_label}"
            )
        else:
            filter_parts.append(
                f"anullsrc=channel_layout=stereo:sample_rate=44100,atrim=duration={c['duration']:.3f}{a_label}"
            )
        concat_inputs.append(f"{v_label}{a_label}")

    n = len(resolved_clips)
    filter_parts.append(f"{''.join(concat_inputs)}concat=n={n}:v=1:a=1[vcat][acat]")

    total_duration = round(sum(c["duration"] for c in resolved_clips), 3)
    final_audio_label = "[acat]"

    if audio_input_idx is not None:
        filter_parts.append(
            f"[{audio_input_idx}:a]aformat=sample_rates=44100:channel_layouts=stereo,"
            f"atrim=duration={total_duration:.3f},volume={audio_volume:.2f}[bgmusic]"
        )
        if replace_original_audio:
            final_audio_label = "[bgmusic]"
        else:
            filter_parts.append(
                "[acat][bgmusic]amix=inputs=2:duration=first:dropout_transition=2[amixed]"
            )
            final_audio_label = "[amixed]"

    filter_complex = ";".join(filter_parts)
    cmd.extend(
        [
            "-filter_complex",
            filter_complex,
            "-map",
            "[vcat]",
            "-map",
            final_audio_label,
            "-c:v",
            "libx264",
            "-preset",
            "fast",
            "-crf",
            "20",
            "-pix_fmt",
            "yuv420p",
            "-c:a",
            "aac",
            "-b:a",
            "192k",
            "-movflags",
            "+faststart",
            str(out_path),
        ]
    )

    proc = subprocess.run(cmd, capture_output=True, text=True, timeout=300, check=False)
    if proc.returncode != 0 or not out_path.exists() or out_path.stat().st_size == 0:
        err_tail = "\n".join((proc.stderr or "").splitlines()[-10:])
        raise EditorProcessingError(f"FFmpeg render failed: {err_tail or 'Unknown FFmpeg error.'}")

    w, h, dur, thumb_ok = extract_video_metadata_and_thumbnail(out_path, thumb_path)
    return {
        "id": export_id,
        "title": title,
        "filename": out_filename,
        "thumbnail_filename": thumb_filename if thumb_ok else None,
        "size_bytes": out_path.stat().st_size,
        "duration_seconds": dur or total_duration,
        "width": w or target_w,
        "height": h or target_h,
        "clip_count": len(resolved_clips),
        "has_custom_audio": audio_path is not None,
    }

