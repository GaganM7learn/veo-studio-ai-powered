from __future__ import annotations

import hashlib
import re
from pathlib import Path
from typing import Any, Iterator

from flask import Request, Response, make_response

from .storage_service import get_gcs_object_info, iter_gcs_byte_range

CHUNK_SIZE = 262_144  # 256 KB streaming chunks for memory-efficient video playback
RANGE_RE = re.compile(r"^bytes=(\d*)-(\d*)$")


def parse_byte_range(range_header: str | None, total_size: int) -> tuple[int, int] | None:
    """Parse HTTP Range header into inclusive (start, end) byte bounds; None for full stream."""
    if not range_header or total_size <= 0:
        return None
    m = RANGE_RE.match(range_header.strip())
    if not m:
        return None
    start_str, end_str = m.group(1), m.group(2)
    if start_str == "" and end_str == "":
        return None
    if start_str == "":
        suffix = int(end_str)
        if suffix <= 0:
            return None
        start = max(0, total_size - suffix)
        end = total_size - 1
    else:
        start = int(start_str)
        end = int(end_str) if end_str != "" else total_size - 1
    if start >= total_size or end < start:
        raise ValueError("Requested range not satisfiable")
    return start, min(end, total_size - 1)


def _apply_media_security_headers(
    resp: Response,
    *,
    is_attachment: bool = False,
    download_name: str | None = None,
    etag: str | None = None,
    is_upload_asset: bool = False,
) -> Response:
    resp.headers["Accept-Ranges"] = "bytes"
    resp.headers["X-Content-Type-Options"] = "nosniff"
    # Private videos must never be cached by public CDNs/shared proxies
    resp.headers["Cache-Control"] = "private, max-age=300, must-revalidate"
    if is_upload_asset:
        resp.headers["Content-Security-Policy"] = "default-src 'none'; sandbox"
    if etag:
        resp.headers["ETag"] = f'"{etag}"'
    if is_attachment and download_name:
        resp.headers["Content-Disposition"] = f'attachment; filename="{download_name}"'
    return resp


def _iter_file_range(file_path: Path, start: int, end: int) -> Iterator[bytes]:
    with file_path.open("rb") as fh:
        fh.seek(start)
        remaining = (end - start) + 1
        while remaining > 0:
            chunk = fh.read(min(CHUNK_SIZE, remaining))
            if not chunk:
                break
            remaining -= len(chunk)
            yield chunk


def stream_local_media_response(
    req: Request,
    file_path: Path,
    mimetype: str,
    *,
    as_attachment: bool = False,
    download_name: str | None = None,
    is_upload_asset: bool = False,
) -> Response:
    stat = file_path.stat()
    total_size = stat.st_size
    etag = hashlib.sha256(f"{file_path.name}:{stat.st_mtime_ns}:{total_size}".encode()).hexdigest()[:24]

    if req.headers.get("If-None-Match", "").strip('"') == etag and not req.headers.get("Range"):
        resp = make_response("", 304)
        return _apply_media_security_headers(
            resp,
            is_attachment=as_attachment,
            download_name=download_name,
            etag=etag,
            is_upload_asset=is_upload_asset,
        )

    try:
        byte_range = parse_byte_range(req.headers.get("Range"), total_size)
    except ValueError:
        resp = make_response("", 416)
        resp.headers["Content-Range"] = f"bytes */{total_size}"
        return resp

    if byte_range is not None:
        start, end = byte_range
        content_len = (end - start) + 1
        body = b"" if req.method == "HEAD" else _iter_file_range(file_path, start, end)
        resp = Response(body, status=206, mimetype=mimetype, direct_passthrough=True)
        resp.headers["Content-Range"] = f"bytes {start}-{end}/{total_size}"
        resp.headers["Content-Length"] = str(content_len)
    else:
        end = max(0, total_size - 1)
        body = b"" if req.method == "HEAD" else _iter_file_range(file_path, 0, end)
        resp = Response(body, status=200, mimetype=mimetype, direct_passthrough=True)
        resp.headers["Content-Length"] = str(total_size)

    return _apply_media_security_headers(
        resp,
        is_attachment=as_attachment,
        download_name=download_name,
        etag=etag,
        is_upload_asset=is_upload_asset,
    )


def stream_gcs_media_response(
    req: Request,
    settings: dict[str, Any],
    gcs_uri: str,
    mimetype: str = "video/mp4",
    *,
    as_attachment: bool = False,
    download_name: str | None = None,
) -> Response:
    """Stream private GCS video bytes directly via chunked HTTP 206/200 without disk buffering."""
    blob, total_size, detected_ctype, etag = get_gcs_object_info(settings, gcs_uri)
    effective_mime = mimetype or detected_ctype or "video/mp4"

    try:
        byte_range = parse_byte_range(req.headers.get("Range"), total_size)
    except ValueError:
        resp = make_response("", 416)
        resp.headers["Content-Range"] = f"bytes */{total_size}"
        return resp

    if byte_range is not None:
        start, end = byte_range
        content_len = (end - start) + 1
        body = b"" if req.method == "HEAD" else iter_gcs_byte_range(blob, start, end, CHUNK_SIZE)
        resp = Response(body, status=206, mimetype=effective_mime, direct_passthrough=True)
        resp.headers["Content-Range"] = f"bytes {start}-{end}/{total_size}"
        resp.headers["Content-Length"] = str(content_len)
    else:
        end = max(0, total_size - 1)
        body = b"" if req.method == "HEAD" else iter_gcs_byte_range(blob, 0, end, CHUNK_SIZE)
        resp = Response(body, status=200, mimetype=effective_mime, direct_passthrough=True)
        resp.headers["Content-Length"] = str(total_size)

    return _apply_media_security_headers(
        resp,
        is_attachment=as_attachment,
        download_name=download_name,
        etag=str(etag) if etag else None,
        is_upload_asset=False,
    )

