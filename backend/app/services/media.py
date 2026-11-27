from __future__ import annotations

import base64
import io
import re
import shutil
import subprocess
import uuid
import warnings
from pathlib import Path
from typing import Any

from PIL import Image, UnidentifiedImageError
from werkzeug.datastructures import FileStorage
from werkzeug.utils import secure_filename

ALLOWED_IMAGE_EXTENSIONS = {"png", "jpg", "jpeg", "webp"}
ALLOWED_VIDEO_EXTENSIONS = {"mp4", "mov", "webm"}
ALLOWED_AUDIO_EXTENSIONS = {"mp3", "wav", "aac", "m4a", "ogg"}

ALLOWED_IMAGE_MIMES = {"image/png", "image/jpeg", "image/jpg", "image/webp", "application/octet-stream", ""}
ALLOWED_VIDEO_MIMES = {"video/mp4", "video/quicktime", "video/webm", "application/octet-stream", ""}
ALLOWED_AUDIO_MIMES = {
    "audio/mpeg",
    "audio/mp3",
    "audio/wav",
    "audio/x-wav",
    "audio/wave",
    "audio/aac",
    "audio/mp4",
    "audio/x-m4a",
    "audio/ogg",
    "application/ogg",
    "application/octet-stream",
    "",
}

IMAGE_FORMAT_MIME = {
    "PNG": "image/png",
    "JPEG": "image/jpeg",
    "WEBP": "image/webp",
}

AUDIO_EXT_MIME = {
    "mp3": "audio/mpeg",
    "wav": "audio/wav",
    "aac": "audio/aac",
    "m4a": "audio/mp4",
    "ogg": "audio/ogg",
}

# ISO BMFF ftyp major brands allowed for MP4/MOV uploads
ISO_MP4_BRANDS = {
    b"isom",
    b"iso2",
    b"iso5",
    b"iso6",
    b"mp41",
    b"mp42",
    b"avc1",
    b"dash",
    b"m4v ",
    b"M4V ",
    b"qt  ",
    b"3gp4",
    b"3gp5",
    b"3gp6",
}

DANGEROUS_PREFIXES = (
    b"<svg",
    b"<!doctype",
    b"<html",
    b"<script",
    b"<?xml",
    b"<?php",
    b"#extm3u",
)

DEFAULT_MAX_IMAGE_PIXELS = 25_000_000
DEFAULT_MAX_IMAGE_DIMENSION = 8192

# Guard Pillow globally against decompression bombs even outside save_uploaded_image
Image.MAX_IMAGE_PIXELS = DEFAULT_MAX_IMAGE_PIXELS


class MediaValidationError(ValueError):
    pass


def _sanitize_original_filename(raw_name: str | None, fallback: str) -> str:
    if raw_name and ("\x00" in raw_name or ".." in raw_name.replace("\\", "/").split("/")):
        raise MediaValidationError("Invalid filename.")
    cleaned = secure_filename(raw_name or fallback)
    return cleaned[:160] or fallback


def _assert_no_dangerous_header(data: bytes) -> None:
    head = data[:512].lstrip().lower()
    for prefix in DANGEROUS_PREFIXES:
        if prefix in head:
            raise MediaValidationError("Uploaded file contains disallowed active or markup content.")


def get_ffmpeg_executable() -> str | None:
    system_ffmpeg = shutil.which("ffmpeg")
    if system_ffmpeg:
        return system_ffmpeg
    try:
        import imageio_ffmpeg  # type: ignore

        exe = imageio_ffmpeg.get_ffmpeg_exe()
        if exe and Path(exe).is_file():
            return exe
    except Exception:
        pass
    return None


def probe_media_info(file_path: Path) -> dict[str, Any]:
    """Use FFmpeg stderr inspection to get duration, dimensions, and audio stream presence."""
    ffmpeg_bin = get_ffmpeg_executable()
    info: dict[str, Any] = {
        "duration_seconds": None,
        "width": None,
        "height": None,
        "has_audio": False,
        "has_video": False,
    }
    if not ffmpeg_bin or not file_path.exists():
        return info

    try:
        proc = subprocess.run(
            [ffmpeg_bin, "-nostdin", "-i", str(file_path)],
            capture_output=True,
            text=True,
            timeout=15,
            check=False,
        )
        stderr = proc.stderr or ""
        dur_match = re.search(r"Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)", stderr)
        if dur_match:
            h, m, s = int(dur_match.group(1)), int(dur_match.group(2)), float(dur_match.group(3))
            info["duration_seconds"] = round(h * 3600 + m * 60 + s, 2)

        vid_match = re.search(r"Video:.*?(\d{2,5})x(\d{2,5})", stderr)
        if vid_match:
            info["has_video"] = True
            info["width"] = int(vid_match.group(1))
            info["height"] = int(vid_match.group(2))

        if re.search(r"Stream #.*Audio:", stderr):
            info["has_audio"] = True
    except Exception:
        pass
    return info


def _validate_and_reencode_image(
    data: bytes,
    max_pixels: int = DEFAULT_MAX_IMAGE_PIXELS,
    max_dimension: int = DEFAULT_MAX_IMAGE_DIMENSION,
) -> tuple[bytes, str, str, int, int, Image.Image]:
    _assert_no_dangerous_header(data)
    prev_limit = Image.MAX_IMAGE_PIXELS
    Image.MAX_IMAGE_PIXELS = max_pixels
    try:
        with warnings.catch_warnings():
            warnings.simplefilter("error", Image.DecompressionBombWarning)
            with Image.open(io.BytesIO(data)) as img:
                img.verify()
            with Image.open(io.BytesIO(data)) as img:
                fmt = (img.format or "").upper()
                if fmt not in IMAGE_FORMAT_MIME:
                    raise MediaValidationError("Uploaded file is not a valid PNG, JPEG, or WEBP image.")
                width, height = img.size
                if width < 1 or height < 1 or width > max_dimension or height > max_dimension:
                    raise MediaValidationError(
                        f"Image dimensions ({width}x{height}) exceed allowed limit ({max_dimension}px max)."
                    )
                if width * height > max_pixels:
                    raise MediaValidationError("Image pixel count exceeds safety limit.")
                img.load()

                # Re-encode cleanly to strip EXIF metadata, embedded chunks, and polyglot trailers
                out_buf = io.BytesIO()
                if fmt == "PNG":
                    has_alpha = img.mode in ("RGBA", "LA", "PA") or (
                        img.mode == "P" and "transparency" in img.info
                    )
                    sanitized = img.convert("RGBA" if has_alpha else "RGB")
                    sanitized.save(out_buf, format="PNG")
                    ext_out = "png"
                elif fmt == "WEBP":
                    has_alpha = img.mode in ("RGBA", "LA", "PA")
                    sanitized = img.convert("RGBA" if has_alpha else "RGB")
                    sanitized.save(out_buf, format="WEBP", quality=92)
                    ext_out = "webp"
                else:
                    sanitized = img.convert("RGB")
                    sanitized.save(out_buf, format="JPEG", quality=92)
                    ext_out = "jpg"

                return (
                    out_buf.getvalue(),
                    IMAGE_FORMAT_MIME[fmt],
                    ext_out,
                    width,
                    height,
                    sanitized,
                )
    except (Image.DecompressionBombError, Image.DecompressionBombWarning) as exc:
        raise MediaValidationError("Image exceeds maximum safe resolution / pixel limit.") from exc
    except UnidentifiedImageError as exc:
        raise MediaValidationError("Uploaded file could not be decoded as an image.") from exc
    except MediaValidationError:
        raise
    except Exception as exc:
        raise MediaValidationError(f"Corrupted or unsupported image payload: {exc}") from exc
    finally:
        Image.MAX_IMAGE_PIXELS = prev_limit


def save_uploaded_image(
    file: FileStorage,
    upload_dir: Path,
    thumbnail_dir: Path,
    max_bytes: int,
    max_pixels: int = DEFAULT_MAX_IMAGE_PIXELS,
    max_dimension: int = DEFAULT_MAX_IMAGE_DIMENSION,
) -> dict[str, Any]:
    original_name = _sanitize_original_filename(file.filename, "image.png")
    ext = original_name.rsplit(".", 1)[-1].lower() if "." in original_name else ""
    if ext not in ALLOWED_IMAGE_EXTENSIONS:
        raise MediaValidationError("Unsupported image format. Allowed: PNG, JPG, JPEG, WEBP.")

    declared_mime = (file.mimetype or "").split(";")[0].strip().lower()
    if declared_mime and declared_mime not in ALLOWED_IMAGE_MIMES:
        raise MediaValidationError(f"Disallowed image Content-Type '{declared_mime}'.")

    data = file.read(max_bytes + 1)
    if not data:
        raise MediaValidationError("Uploaded image file is empty.")
    if len(data) > max_bytes:
        raise MediaValidationError(f"Image exceeds maximum size of {max_bytes // (1024 * 1024)} MB.")

    clean_bytes, mime_type, ext_out, width, height, sanitized_img = _validate_and_reencode_image(
        data,
        max_pixels=max_pixels,
        max_dimension=max_dimension,
    )

    asset_id = uuid.uuid4().hex
    stored_filename = f"{asset_id}.{ext_out}"
    target_path = upload_dir / stored_filename
    target_path.write_bytes(clean_bytes)

    thumb_filename = f"asset_{asset_id}.jpg"
    thumb_path = thumbnail_dir / thumb_filename
    thumb = sanitized_img.convert("RGB")
    thumb.thumbnail((480, 480))
    thumb.save(thumb_path, format="JPEG", quality=85)

    return {
        "id": asset_id,
        "original_name": original_name,
        "stored_filename": stored_filename,
        "mime_type": mime_type,
        "size_bytes": len(clean_bytes),
        "width": width,
        "height": height,
        "duration_seconds": None,
        "thumbnail_filename": thumb_filename,
    }


def save_base64_mask(
    data_url: str,
    upload_dir: Path,
    thumbnail_dir: Path,
    max_bytes: int,
    filename: str = "mask.png",
    max_pixels: int = DEFAULT_MAX_IMAGE_PIXELS,
    max_dimension: int = DEFAULT_MAX_IMAGE_DIMENSION,
) -> dict[str, Any]:
    raw = data_url.strip()
    if raw.startswith("data:"):
        header, _, b64_part = raw.partition(",")
        mime_part = header[5:].split(";")[0].strip().lower()
        if mime_part not in {"image/png", "image/jpeg", "image/webp"}:
            raise MediaValidationError("Unsupported mask image MIME type.")
        raw = b64_part
    try:
        binary = base64.b64decode(raw, validate=True)
    except Exception as exc:
        raise MediaValidationError("Invalid base64 mask payload.") from exc

    if not binary or len(binary) > max_bytes:
        raise MediaValidationError("Mask image is empty or too large.")

    _assert_no_dangerous_header(binary)
    prev_limit = Image.MAX_IMAGE_PIXELS
    Image.MAX_IMAGE_PIXELS = max_pixels
    try:
        with warnings.catch_warnings():
            warnings.simplefilter("error", Image.DecompressionBombWarning)
            with Image.open(io.BytesIO(binary)) as img:
                fmt = (img.format or "").upper()
                if fmt not in IMAGE_FORMAT_MIME:
                    raise MediaValidationError("Mask payload is not a valid image.")
                width, height = img.size
                if width < 1 or height < 1 or width > max_dimension or height > max_dimension:
                    raise MediaValidationError("Mask dimensions exceed allowed bounds.")
                rgba = img.convert("RGBA")
                asset_id = uuid.uuid4().hex
                stored_filename = f"{asset_id}.png"
                target_path = upload_dir / stored_filename
                rgba.save(target_path, format="PNG")

                thumb_filename = f"asset_{asset_id}.jpg"
                thumb = rgba.convert("RGB")
                thumb.thumbnail((480, 480))
                thumb.save(thumbnail_dir / thumb_filename, format="JPEG", quality=85)
    except (Image.DecompressionBombError, Image.DecompressionBombWarning) as exc:
        raise MediaValidationError("Mask image exceeds pixel limits.") from exc
    except MediaValidationError:
        raise
    except Exception as exc:
        raise MediaValidationError("Could not decode mask image.") from exc
    finally:
        Image.MAX_IMAGE_PIXELS = prev_limit

    return {
        "id": asset_id,
        "original_name": _sanitize_original_filename(filename, "mask.png"),
        "stored_filename": stored_filename,
        "mime_type": "image/png",
        "size_bytes": target_path.stat().st_size,
        "width": width,
        "height": height,
        "duration_seconds": None,
        "thumbnail_filename": thumb_filename,
    }


def _detect_video_container(data: bytes, ext: str) -> str | None:
    if len(data) < 12:
        return None
    if ext in {"mp4", "mov"} and data[4:8] == b"ftyp":
        major_brand = data[8:12]
        if major_brand not in ISO_MP4_BRANDS and ext == "mp4" and not major_brand.isalnum():
            return None
        return "video/quicktime" if ext == "mov" else "video/mp4"
    if ext == "webm" and data[:4] == b"\x1a\x45\xdf\xa3" and b"webm" in data[:128].lower():
        return "video/webm"
    return None


def _detect_audio_signature(data: bytes, ext: str) -> bool:
    if len(data) < 8:
        return False
    if ext == "wav":
        return data[:4] == b"RIFF" and data[8:12] == b"WAVE"
    if ext == "mp3":
        return data[:3] == b"ID3" or (data[0] == 0xFF and (data[1] & 0xE0) == 0xE0)
    if ext == "ogg":
        return data[:4] == b"OggS"
    if ext == "m4a":
        return len(data) >= 12 and data[4:8] == b"ftyp"
    if ext == "aac":
        return data[:4] == b"ADIF" or (data[0] == 0xFF and (data[1] & 0xF0) == 0xF0)
    return False


def extract_video_metadata_and_thumbnail(video_path: Path, thumbnail_path: Path) -> tuple[int | None, int | None, float | None, bool]:
    width: int | None = None
    height: int | None = None
    duration: float | None = None
    thumb_created = False

    try:
        import cv2  # type: ignore

        cap = cv2.VideoCapture(str(video_path))
        if cap.isOpened():
            w = int(cap.get(cv2.CAP_PROP_FRAME_WIDTH) or 0)
            h = int(cap.get(cv2.CAP_PROP_FRAME_HEIGHT) or 0)
            fps = float(cap.get(cv2.CAP_PROP_FPS) or 0.0)
            frames = float(cap.get(cv2.CAP_PROP_FRAME_COUNT) or 0.0)
            width = w if w > 0 else None
            height = h if h > 0 else None
            if fps > 0 and frames > 0:
                duration = round(frames / fps, 2)
            ok, frame = cap.read()
            if ok and frame is not None:
                if fps > 0 and frames > fps * 0.6:
                    cap.set(cv2.CAP_PROP_POS_FRAMES, int(fps * 0.5))
                    ok2, frame2 = cap.read()
                    if ok2 and frame2 is not None:
                        frame = frame2
                rgb = cv2.cvtColor(frame, cv2.COLOR_BGR2RGB)
                img = Image.fromarray(rgb)
                img.thumbnail((640, 360))
                img.save(thumbnail_path, format="JPEG", quality=86)
                thumb_created = True
            cap.release()
    except Exception:
        pass

    ffmpeg_bin = get_ffmpeg_executable()
    if ffmpeg_bin and (not thumb_created or duration is None or width is None):
        probe = probe_media_info(video_path)
        width = width or probe.get("width")
        height = height or probe.get("height")
        duration = duration or probe.get("duration_seconds")
        if not thumb_created:
            try:
                subprocess.run(
                    [
                        ffmpeg_bin,
                        "-nostdin",
                        "-y",
                        "-ss",
                        "0.1",
                        "-i",
                        str(video_path),
                        "-vframes",
                        "1",
                        "-vf",
                        "scale=640:-1",
                        str(thumbnail_path),
                    ],
                    capture_output=True,
                    timeout=15,
                    check=False,
                )
                thumb_created = thumbnail_path.exists() and thumbnail_path.stat().st_size > 0
            except Exception:
                thumb_created = False

    return width, height, duration, thumb_created


def save_uploaded_video(
    file: FileStorage,
    upload_dir: Path,
    thumbnail_dir: Path,
    max_bytes: int,
) -> dict[str, Any]:
    original_name = _sanitize_original_filename(file.filename, "video.mp4")
    ext = original_name.rsplit(".", 1)[-1].lower() if "." in original_name else ""
    if ext not in ALLOWED_VIDEO_EXTENSIONS:
        raise MediaValidationError("Unsupported video format. Allowed: MP4, MOV, WEBM.")

    declared_mime = (file.mimetype or "").split(";")[0].strip().lower()
    if declared_mime and declared_mime not in ALLOWED_VIDEO_MIMES:
        raise MediaValidationError(f"Disallowed video Content-Type '{declared_mime}'.")

    data = file.read(max_bytes + 1)
    if not data:
        raise MediaValidationError("Uploaded video file is empty.")
    if len(data) > max_bytes:
        raise MediaValidationError(f"Video exceeds maximum size of {max_bytes // (1024 * 1024)} MB.")

    _assert_no_dangerous_header(data)
    mime_type = _detect_video_container(data, ext)
    if not mime_type:
        raise MediaValidationError("Uploaded file does not appear to be a valid MP4, MOV, or WEBM video.")

    asset_id = uuid.uuid4().hex
    stored_filename = f"{asset_id}.{ext}"
    target_path = upload_dir / stored_filename
    target_path.write_bytes(data)

    thumb_filename = f"asset_{asset_id}.jpg"
    thumb_path = thumbnail_dir / thumb_filename
    width, height, duration, thumb_created = extract_video_metadata_and_thumbnail(target_path, thumb_path)

    # Confirm actual decodable video frames exist (blocks spoofed ftyp polyglots)
    if get_ffmpeg_executable():
        probe = probe_media_info(target_path)
        if not probe.get("has_video"):
            target_path.unlink(missing_ok=True)
            thumb_path.unlink(missing_ok=True)
            raise MediaValidationError("Uploaded video file does not contain a valid decodable video stream.")
        width = width or probe.get("width")
        height = height or probe.get("height")
        duration = duration or probe.get("duration_seconds")

    return {
        "id": asset_id,
        "original_name": original_name,
        "stored_filename": stored_filename,
        "mime_type": mime_type,
        "size_bytes": len(data),
        "width": width,
        "height": height,
        "duration_seconds": duration,
        "thumbnail_filename": thumb_filename if thumb_created else None,
    }


def save_uploaded_audio(
    file: FileStorage,
    upload_dir: Path,
    max_bytes: int = 50 * 1024 * 1024,
) -> dict[str, Any]:
    original_name = _sanitize_original_filename(file.filename, "audio.mp3")
    ext = original_name.rsplit(".", 1)[-1].lower() if "." in original_name else ""
    if ext not in ALLOWED_AUDIO_EXTENSIONS:
        raise MediaValidationError("Unsupported audio format. Allowed: MP3, WAV, AAC, M4A, OGG.")

    declared_mime = (file.mimetype or "").split(";")[0].strip().lower()
    if declared_mime and declared_mime not in ALLOWED_AUDIO_MIMES:
        raise MediaValidationError(f"Disallowed audio Content-Type '{declared_mime}'.")

    data = file.read(max_bytes + 1)
    if not data:
        raise MediaValidationError("Uploaded audio file is empty.")
    if len(data) > max_bytes:
        raise MediaValidationError(f"Audio exceeds maximum size of {max_bytes // (1024 * 1024)} MB.")

    _assert_no_dangerous_header(data)
    if not _detect_audio_signature(data, ext):
        raise MediaValidationError(f"Uploaded file does not match valid {ext.upper()} audio container signature.")

    asset_id = uuid.uuid4().hex
    stored_filename = f"{asset_id}.{ext}"
    target_path = upload_dir / stored_filename
    target_path.write_bytes(data)

    info = probe_media_info(target_path)
    if get_ffmpeg_executable():
        if not info.get("has_audio") or info.get("has_video"):
            target_path.unlink(missing_ok=True)
            raise MediaValidationError("Uploaded file must contain a valid audio track without video/script streams.")

    return {
        "id": asset_id,
        "original_name": original_name,
        "stored_filename": stored_filename,
        "mime_type": AUDIO_EXT_MIME[ext],
        "size_bytes": len(data),
        "width": None,
        "height": None,
        "duration_seconds": info.get("duration_seconds"),
        "thumbnail_filename": None,
    }
