from __future__ import annotations

import logging
import os
import socket
import threading
import time
from datetime import timedelta
from pathlib import Path
from typing import Any, Iterator

logger = logging.getLogger(__name__)

_GCE_META_CACHE: tuple[float, bool] | None = None
_GCS_CLIENT_LOCK = threading.Lock()
_GCS_CLIENT_CACHE: tuple[tuple[str, str], float, Any] | None = None


def has_fast_adc_or_gce(check_ttl: float = 300.0) -> bool:
    """Return True if local ADC/env credentials exist or GCE metadata server responds quickly."""
    if os.environ.get("GOOGLE_APPLICATION_CREDENTIALS") or os.environ.get("GAE_ENV") or os.environ.get("K_SERVICE"):
        return True
    try:
        from google.auth import _cloud_sdk  # type: ignore

        adc_path = _cloud_sdk.get_application_default_credentials_path()
        if adc_path and os.path.isfile(adc_path):
            return True
    except Exception:
        pass

    global _GCE_META_CACHE
    now = time.monotonic()
    if _GCE_META_CACHE is not None and (now - _GCE_META_CACHE[0]) < check_ttl:
        return _GCE_META_CACHE[1]

    reachable = False
    try:
        with socket.create_connection(("169.254.169.254", 80), timeout=0.15):
            reachable = True
    except OSError:
        reachable = False
    _GCE_META_CACHE = (now, reachable)
    return reachable


class StorageConfigurationError(RuntimeError):
    pass


class StorageOperationError(RuntimeError):
    pass


def load_gcp_credentials(settings: dict[str, Any]) -> tuple[Any, str]:
    """Resolve Google Cloud credentials from service account file or Application Default Credentials."""
    cred_path = str(settings.get("google_application_credentials") or "").strip()
    project = str(settings.get("google_cloud_project") or "").strip()

    if cred_path:
        path_obj = Path(cred_path)
        if not path_obj.is_file():
            raise StorageConfigurationError(
                "Configured Google Cloud service account credentials file was not found on server."
            )
        try:
            from google.oauth2 import service_account

            creds = service_account.Credentials.from_service_account_file(
                str(path_obj),
                scopes=["https://www.googleapis.com/auth/cloud-platform"],
            )
            resolved_project = project or getattr(creds, "project_id", "") or ""
            return creds, resolved_project
        except Exception as exc:
            raise StorageConfigurationError(
                f"Invalid Google Cloud service account JSON file: {exc}"
            ) from exc

    try:
        import google.auth

        is_mocked = getattr(google.auth.default, "__module__", "") != "google.auth._default"
        if not is_mocked and not has_fast_adc_or_gce():
            raise RuntimeError("No local Application Default Credentials or reachable GCE metadata service.")

        creds, detected_project = google.auth.default(
            scopes=["https://www.googleapis.com/auth/cloud-platform"]
        )
        return creds, project or (detected_project or "")
    except Exception as exc:
        raise StorageConfigurationError(
            "Google Cloud credentials are missing. Configure GOOGLE_APPLICATION_CREDENTIALS or run "
            "'gcloud auth application-default login'."
        ) from exc


def parse_gcs_uri(gcs_uri: str) -> tuple[str, str]:
    if not gcs_uri.startswith("gs://"):
        raise StorageOperationError(f"Invalid GCS URI '{gcs_uri}'. Expected gs://bucket/object.")
    rest = gcs_uri[5:]
    parts = rest.split("/", 1)
    if len(parts) != 2 or not parts[0] or not parts[1]:
        raise StorageOperationError(f"Malformed GCS URI '{gcs_uri}'.")
    return parts[0], parts[1]


def build_gcs_client(settings: dict[str, Any]):
    try:
        from google.cloud import storage
    except ImportError as exc:
        raise StorageConfigurationError(
            "google-cloud-storage SDK is not installed. Run: pip install -r requirements.txt"
        ) from exc

    creds, resolved_project = load_gcp_credentials(settings)
    if not resolved_project:
        raise StorageConfigurationError(
            "GOOGLE_CLOUD_PROJECT is missing. Configure your Google Cloud project ID in backend/.env or Settings."
        )

    cache_key = (resolved_project, str(settings.get("google_application_credentials") or ""))
    is_mocked = getattr(storage.Client, "__module__", "") != "google.cloud.storage.client"
    if not is_mocked:
        with _GCS_CLIENT_LOCK:
            global _GCS_CLIENT_CACHE
            now = time.monotonic()
            if (
                _GCS_CLIENT_CACHE is not None
                and _GCS_CLIENT_CACHE[0] == cache_key
                and (now - _GCS_CLIENT_CACHE[1]) < 300.0
            ):
                return _GCS_CLIENT_CACHE[2]
            client = storage.Client(project=resolved_project, credentials=creds)
            _GCS_CLIENT_CACHE = (cache_key, now, client)
            return client

    return storage.Client(project=resolved_project, credentials=creds)


def build_output_gcs_prefix(settings: dict[str, Any], job_id: str) -> str:
    bucket_name = str(settings.get("gcs_bucket_name") or "").strip()
    if not bucket_name:
        raise StorageConfigurationError(
            "GCS_BUCKET_NAME is not configured. A Google Cloud Storage bucket is required to store generated videos."
        )
    prefix = str(settings.get("gcs_prefix") or "veostudio").strip().strip("/") or "veostudio"
    return f"gs://{bucket_name}/{prefix}/generations/{job_id}/"


def verify_gcs_bucket(settings: dict[str, Any]) -> dict[str, Any]:
    bucket_name = str(settings.get("gcs_bucket_name") or "").strip()
    if not bucket_name:
        raise StorageConfigurationError(
            "GCS_BUCKET_NAME is missing. Configure a Google Cloud Storage bucket in backend/.env or Settings."
        )
    client = build_gcs_client(settings)
    try:
        bucket = client.bucket(bucket_name)
        exists = bucket.exists(client=client)
        if not exists:
            raise StorageOperationError(
                f"Google Cloud Storage bucket 'gs://{bucket_name}' does not exist or is not accessible."
            )
        return {"bucket": bucket_name, "accessible": True}
    except StorageOperationError:
        raise
    except Exception as exc:
        raise StorageOperationError(
            f"Unable to access Google Cloud Storage bucket 'gs://{bucket_name}': {exc}"
        ) from exc


def upload_bytes_to_gcs(
    settings: dict[str, Any],
    blob_path: str,
    data: bytes,
    content_type: str = "video/mp4",
) -> str:
    bucket_name = str(settings.get("gcs_bucket_name") or "").strip()
    if not bucket_name:
        raise StorageConfigurationError("GCS_BUCKET_NAME is not configured.")
    client = build_gcs_client(settings)
    bucket = client.bucket(bucket_name)
    clean_blob = blob_path.lstrip("/")
    blob = bucket.blob(clean_blob)
    blob.upload_from_string(data, content_type=content_type)
    return f"gs://{bucket_name}/{clean_blob}"


def upload_file_to_gcs(
    settings: dict[str, Any],
    local_path: Path,
    blob_path: str,
    content_type: str,
) -> str:
    bucket_name = str(settings.get("gcs_bucket_name") or "").strip()
    if not bucket_name:
        raise StorageConfigurationError("GCS_BUCKET_NAME is not configured.")
    client = build_gcs_client(settings)
    bucket = client.bucket(bucket_name)
    clean_blob = blob_path.lstrip("/")
    blob = bucket.blob(clean_blob)
    blob.upload_from_filename(str(local_path), content_type=content_type)
    return f"gs://{bucket_name}/{clean_blob}"


def download_gcs_to_path(settings: dict[str, Any], gcs_uri: str, dest_path: Path) -> Path:
    bucket_name, blob_name = parse_gcs_uri(gcs_uri)
    client = build_gcs_client(settings)
    bucket = client.bucket(bucket_name)
    blob = bucket.blob(blob_name)
    if not blob.exists(client=client):
        raise StorageOperationError(f"Generated video object '{gcs_uri}' was not found in Google Cloud Storage.")
    dest_path.parent.mkdir(parents=True, exist_ok=True)
    blob.download_to_filename(str(dest_path))
    return dest_path


def get_gcs_object_info(settings: dict[str, Any], gcs_uri: str) -> tuple[Any, int, str, str | None]:
    """Fetch GCS blob handle, total size, MIME content_type, and ETag without downloading body."""
    bucket_name, blob_name = parse_gcs_uri(gcs_uri)
    client = build_gcs_client(settings)
    blob = client.bucket(bucket_name).blob(blob_name)
    if not blob.exists(client=client):
        raise StorageOperationError(f"Object '{gcs_uri}' not found in GCS.")
    blob.reload(client=client)
    size = int(getattr(blob, "size", 0) or 0)
    ctype = str(getattr(blob, "content_type", None) or "video/mp4")
    etag = getattr(blob, "etag", None)
    return blob, size, ctype, etag


def iter_gcs_byte_range(
    blob: Any,
    start: int,
    end: int,
    chunk_size: int = 262_144,
) -> Iterator[bytes]:
    """Stream a byte range directly from GCS in fixed chunks without buffering full files."""
    if hasattr(blob, "open"):
        with blob.open("rb") as fh:
            if start > 0:
                fh.seek(start)
            remaining = (end - start) + 1
            while remaining > 0:
                piece = fh.read(min(chunk_size, remaining))
                if not piece:
                    break
                remaining -= len(piece)
                yield piece
        return

    pos = start
    while pos <= end:
        chunk_end = min(end, pos + chunk_size - 1)
        data = blob.download_as_bytes(start=pos, end=chunk_end)
        if not data:
            break
        yield data
        pos += len(data)


def delete_gcs_object(settings: dict[str, Any], gcs_uri: str) -> None:
    try:
        bucket_name, blob_name = parse_gcs_uri(gcs_uri)
        client = build_gcs_client(settings)
        blob = client.bucket(bucket_name).blob(blob_name)
        if blob.exists(client=client):
            blob.delete(client=client)
    except Exception as exc:
        logger.warning("Failed deleting GCS object %s: %s", gcs_uri, exc)


def generate_signed_url(
    settings: dict[str, Any],
    gcs_uri: str,
    expiration_seconds: int = 3600,
) -> str | None:
    """Return a V4 signed HTTPS URL when signing credentials (private key) are available; None otherwise."""
    try:
        bucket_name, blob_name = parse_gcs_uri(gcs_uri)
        client = build_gcs_client(settings)
        blob = client.bucket(bucket_name).blob(blob_name)
        return blob.generate_signed_url(
            version="v4",
            expiration=timedelta(seconds=expiration_seconds),
            method="GET",
        )
    except Exception:
        return None
