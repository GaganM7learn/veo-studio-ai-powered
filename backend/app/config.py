from __future__ import annotations

import os
import secrets
from pathlib import Path
from dotenv import load_dotenv

BASE_DIR = Path(__file__).resolve().parent.parent
load_dotenv(BASE_DIR / ".env")

_PLACEHOLDER_SECRET = "change-this-to-a-long-random-secret-in-production"


def _parse_bool(value: object, default: bool = False) -> bool:
    if value is None:
        return default
    if isinstance(value, bool):
        return value
    raw = str(value).strip().lower()
    if raw == "":
        return default
    return raw in {"1", "true", "yes", "on"}


def _parse_int(value: object, default: int, minimum: int = 0) -> int:
    try:
        parsed = int(str(value).strip()) if value is not None and str(value).strip() != "" else default
    except (TypeError, ValueError):
        parsed = default
    return max(minimum, parsed)


def _read_secret_file(path_str: str) -> str:
    if not path_str:
        return ""
    p = Path(path_str)
    if p.is_file():
        return p.read_text(encoding="utf-8").strip()
    return ""


def _load_or_create_secret(storage_dir: Path, is_production: bool) -> str:
    secret_file_env = _read_secret_file(os.getenv("SECRET_KEY_FILE", "").strip())
    if secret_file_env and secret_file_env != _PLACEHOLDER_SECRET:
        return secret_file_env

    env_secret = os.getenv("SECRET_KEY", "").strip()
    if env_secret and env_secret != _PLACEHOLDER_SECRET:
        return env_secret

    if is_production:
        raise RuntimeError(
            "SECRET_KEY (or SECRET_KEY_FILE from Secret Manager) must be explicitly configured when FLASK_ENV=production."
        )

    storage_dir.mkdir(parents=True, exist_ok=True)
    secret_file = storage_dir / ".secret_key"
    if secret_file.exists():
        stored = secret_file.read_text(encoding="utf-8").strip()
        if stored:
            return stored
    generated = secrets.token_hex(32)
    secret_file.write_text(generated, encoding="utf-8")
    return generated


def _materialize_sa_json_if_needed(storage_dir: Path, overrides: dict) -> str:
    explicit = str(
        overrides.get(
            "GOOGLE_APPLICATION_CREDENTIALS",
            os.getenv("GOOGLE_APPLICATION_CREDENTIALS", ""),
        )
    ).strip()
    if explicit:
        return explicit

    raw_json = str(
        overrides.get(
            "GOOGLE_APPLICATION_CREDENTIALS_JSON",
            os.getenv("GOOGLE_APPLICATION_CREDENTIALS_JSON", ""),
        )
    ).strip()
    if not raw_json or not raw_json.startswith("{"):
        return ""

    storage_dir.mkdir(parents=True, exist_ok=True)
    sa_path = storage_dir / ".gcp_service_account.json"
    sa_path.write_text(raw_json, encoding="utf-8")
    try:
        os.chmod(sa_path, 0o600)
    except OSError:
        pass
    return str(sa_path)


class Config:
    def __init__(self, overrides: dict | None = None) -> None:
        overrides = overrides or {}
        self.FLASK_ENV = (
            str(overrides.get("FLASK_ENV", os.getenv("FLASK_ENV", "development"))).strip().lower()
            or "development"
        )
        self.IS_PRODUCTION = self.FLASK_ENV == "production"

        default_storage = Path("/tmp/veostudio_storage") if self.IS_PRODUCTION else (BASE_DIR / "storage")
        self.STORAGE_DIR = Path(overrides.get("STORAGE_DIR", os.getenv("STORAGE_DIR") or default_storage))
        self.UPLOAD_DIR = self.STORAGE_DIR / "uploads"
        self.VIDEOS_DIR = self.STORAGE_DIR / "videos"
        self.THUMBNAILS_DIR = self.STORAGE_DIR / "thumbnails"
        self.DB_PATH = Path(overrides.get("DB_PATH", os.getenv("DB_PATH") or (self.STORAGE_DIR / "veostudio.db")))

        for folder in (self.STORAGE_DIR, self.UPLOAD_DIR, self.VIDEOS_DIR, self.THUMBNAILS_DIR):
            folder.mkdir(parents=True, exist_ok=True)

        self.SECRET_KEY = str(overrides.get("SECRET_KEY") or "").strip() or _load_or_create_secret(
            self.STORAGE_DIR, self.IS_PRODUCTION
        )
        if self.IS_PRODUCTION and len(self.SECRET_KEY) < 24:
            raise RuntimeError("SECRET_KEY must be at least 24 characters in production.")

        self.PORT = _parse_int(overrides.get("PORT", os.getenv("PORT", "5000")), 5000, 1)

        # Auth & Security Policies
        self.REQUIRE_AUTH = _parse_bool(
            overrides.get("REQUIRE_AUTH", os.getenv("REQUIRE_AUTH")),
            default=self.IS_PRODUCTION,
        )
        self.ALLOW_RUNTIME_PROVIDER_SETTINGS = _parse_bool(
            overrides.get("ALLOW_RUNTIME_PROVIDER_SETTINGS", os.getenv("ALLOW_RUNTIME_PROVIDER_SETTINGS")),
            default=not self.IS_PRODUCTION,
        )
        raw_admins = overrides.get("ADMIN_EMAILS", os.getenv("ADMIN_EMAILS", ""))
        if isinstance(raw_admins, (list, tuple, set)):
            self.ADMIN_EMAILS = {str(e).strip().lower() for e in raw_admins if str(e).strip()}
        else:
            self.ADMIN_EMAILS = {e.strip().lower() for e in str(raw_admins).split(",") if e.strip()}

        self.AUTH_RATE_LIMIT_PER_MINUTE = _parse_int(
            overrides.get("AUTH_RATE_LIMIT_PER_MINUTE", os.getenv("AUTH_RATE_LIMIT_PER_MINUTE", "15")),
            15,
            1,
        )
        self.ENHANCE_RATE_LIMIT_PER_MINUTE = _parse_int(
            overrides.get("ENHANCE_RATE_LIMIT_PER_MINUTE", os.getenv("ENHANCE_RATE_LIMIT_PER_MINUTE", "20")),
            20,
            1,
        )
        self.MEDIA_URL_TTL_SECONDS = _parse_int(
            overrides.get("MEDIA_URL_TTL_SECONDS", os.getenv("MEDIA_URL_TTL_SECONDS", "3600")),
            3600,
            60,
        )

        # Rate limiting & Per-User Quotas (configurable via environment variables)
        self.GENERATION_COOLDOWN_SECONDS = _parse_int(
            overrides.get("GENERATION_COOLDOWN_SECONDS", os.getenv("GENERATION_COOLDOWN_SECONDS", "30")),
            30,
            0,
        )
        self.MAX_SIMULTANEOUS_JOBS = _parse_int(
            overrides.get("MAX_SIMULTANEOUS_JOBS", os.getenv("MAX_SIMULTANEOUS_JOBS", "2")),
            2,
            1,
        )
        self.MAX_OUTPUTS_PER_REQUEST = _parse_int(
            overrides.get("MAX_OUTPUTS_PER_REQUEST", os.getenv("MAX_OUTPUTS_PER_REQUEST", "4")),
            4,
            1,
        )
        self.DAILY_GENERATION_LIMIT = _parse_int(
            overrides.get("DAILY_GENERATION_LIMIT", os.getenv("DAILY_GENERATION_LIMIT", "25")),
            25,
            1,
        )
        self.DAILY_VIDEO_LIMIT = _parse_int(
            overrides.get("DAILY_VIDEO_LIMIT", os.getenv("DAILY_VIDEO_LIMIT", "50")),
            50,
            1,
        )
        self.ACTIVE_JOB_TTL_SECONDS = _parse_int(
            overrides.get("ACTIVE_JOB_TTL_SECONDS", os.getenv("ACTIVE_JOB_TTL_SECONDS", "1800")),
            1800,
            60,
        )

        # Async Polling, Background Worker Pool & Timeouts
        self.GENERATION_TIMEOUT_SECONDS = _parse_int(
            overrides.get("GENERATION_TIMEOUT_SECONDS", os.getenv("GENERATION_TIMEOUT_SECONDS", "900")),
            900,
            1,
        )
        self.POLL_INTERVAL_SECONDS = _parse_int(
            overrides.get("POLL_INTERVAL_SECONDS", os.getenv("POLL_INTERVAL_SECONDS", "8")),
            8,
            1,
        )
        self.JOB_WORKER_THREADS = _parse_int(
            overrides.get("JOB_WORKER_THREADS", os.getenv("JOB_WORKER_THREADS", "8")),
            8,
            1,
        )
        self.EMBEDDED_JOB_WORKER = _parse_bool(
            overrides.get("EMBEDDED_JOB_WORKER", os.getenv("EMBEDDED_JOB_WORKER", "true")),
            default=True,
        )

        self.REDIS_URL = str(overrides.get("REDIS_URL", os.getenv("REDIS_URL", ""))).strip()
        self.TRUST_PROXY_HEADERS = _parse_bool(
            overrides.get("TRUST_PROXY_HEADERS", os.getenv("TRUST_PROXY_HEADERS")),
            default=self.IS_PRODUCTION,
        )
        self.COOKIE_SECURE = _parse_bool(
            overrides.get("COOKIE_SECURE", os.getenv("COOKIE_SECURE")),
            default=self.IS_PRODUCTION,
        )
        raw_samesite = str(
            overrides.get("COOKIE_SAMESITE", os.getenv("COOKIE_SAMESITE", "None" if self.IS_PRODUCTION else "Lax"))
        ).strip()
        self.COOKIE_SAMESITE = raw_samesite if raw_samesite in {"Lax", "Strict", "None"} else "Lax"
        if self.COOKIE_SAMESITE == "None" and not self.COOKIE_SECURE:
            # Browsers reject SameSite=None over plain HTTP; keep Lax when Cookie Secure is disabled
            self.COOKIE_SAMESITE = "Lax"

        raw_cors = overrides.get(
            "CORS_ORIGINS",
            os.getenv("CORS_ORIGINS", "http://localhost:5173,http://127.0.0.1:5173"),
        )
        if isinstance(raw_cors, (list, tuple, set)):
            self.CORS_ORIGINS = [str(origin).strip() for origin in raw_cors if str(origin).strip()]
        else:
            self.CORS_ORIGINS = [origin.strip() for origin in str(raw_cors).split(",") if origin.strip()]

        # Flask Built-in Session Cookie Security Flags
        self.SESSION_COOKIE_HTTPONLY = True
        self.SESSION_COOKIE_SECURE = self.COOKIE_SECURE
        self.SESSION_COOKIE_SAMESITE = self.COOKIE_SAMESITE

        # Google Cloud Vertex AI & Cloud Storage Configuration
        self.USE_VERTEXAI = _parse_bool(
            overrides.get("USE_VERTEXAI", os.getenv("USE_VERTEXAI", "true")),
            default=True,
        )
        self.GOOGLE_CLOUD_PROJECT = str(
            overrides.get("GOOGLE_CLOUD_PROJECT", os.getenv("GOOGLE_CLOUD_PROJECT", ""))
        ).strip()
        self.GOOGLE_CLOUD_LOCATION = (
            str(overrides.get("GOOGLE_CLOUD_LOCATION", os.getenv("GOOGLE_CLOUD_LOCATION", "us-central1"))).strip()
            or "us-central1"
        )
        self.GOOGLE_APPLICATION_CREDENTIALS = _materialize_sa_json_if_needed(self.STORAGE_DIR, overrides)
        self.GCS_BUCKET_NAME = str(
            overrides.get("GCS_BUCKET_NAME", os.getenv("GCS_BUCKET_NAME", ""))
        ).strip()
        self.GCS_PREFIX = (
            str(overrides.get("GCS_PREFIX", os.getenv("GCS_PREFIX", "veostudio"))).strip().strip("/")
            or "veostudio"
        )
        self.ENABLE_GCS_SIGNED_URLS = _parse_bool(
            overrides.get("ENABLE_GCS_SIGNED_URLS", os.getenv("ENABLE_GCS_SIGNED_URLS", "false")),
            default=False,
        )

        # Optional Gemini Developer API fallback when USE_VERTEXAI=false
        gemini_file_secret = _read_secret_file(os.getenv("GEMINI_API_KEY_FILE", "").strip())
        self.GEMINI_API_KEY = str(
            overrides.get("GEMINI_API_KEY", gemini_file_secret or os.getenv("GEMINI_API_KEY", ""))
        ).strip()

        # Official Supported Google Veo 3.1 Model IDs
        self.VEO_QUALITY_MODEL = str(
            overrides.get("VEO_QUALITY_MODEL", os.getenv("VEO_QUALITY_MODEL", "veo-3.1-generate-001"))
        ).strip()
        self.VEO_FAST_MODEL = str(
            overrides.get("VEO_FAST_MODEL", os.getenv("VEO_FAST_MODEL", "veo-3.1-fast-generate-001"))
        ).strip()
        self.GEMINI_TEXT_MODEL = str(
            overrides.get("GEMINI_TEXT_MODEL", os.getenv("GEMINI_TEXT_MODEL", "gemini-2.5-flash"))
        ).strip()

        # Upload limits & decompression-bomb safeguards
        img_mb = _parse_int(overrides.get("MAX_IMAGE_UPLOAD_MB", os.getenv("MAX_IMAGE_UPLOAD_MB", "20")), 20, 1)
        vid_mb = _parse_int(overrides.get("MAX_VIDEO_UPLOAD_MB", os.getenv("MAX_VIDEO_UPLOAD_MB", "100")), 100, 1)
        aud_mb = _parse_int(overrides.get("MAX_AUDIO_UPLOAD_MB", os.getenv("MAX_AUDIO_UPLOAD_MB", "50")), 50, 1)
        self.MAX_IMAGE_UPLOAD_BYTES = int(overrides.get("MAX_IMAGE_UPLOAD_BYTES", img_mb * 1024 * 1024))
        self.MAX_VIDEO_UPLOAD_BYTES = int(overrides.get("MAX_VIDEO_UPLOAD_BYTES", vid_mb * 1024 * 1024))
        self.MAX_AUDIO_UPLOAD_BYTES = int(overrides.get("MAX_AUDIO_UPLOAD_BYTES", aud_mb * 1024 * 1024))
        self.MAX_IMAGE_PIXELS = _parse_int(
            overrides.get("MAX_IMAGE_PIXELS", os.getenv("MAX_IMAGE_PIXELS", "25000000")),
            25_000_000,
            65_536,
        )
        self.MAX_IMAGE_DIMENSION = _parse_int(
            overrides.get("MAX_IMAGE_DIMENSION", os.getenv("MAX_IMAGE_DIMENSION", "8192")),
            8192,
            256,
        )
        self.MAX_CONTENT_LENGTH = max(self.MAX_IMAGE_UPLOAD_BYTES, self.MAX_VIDEO_UPLOAD_BYTES) + 20 * 1024 * 1024
