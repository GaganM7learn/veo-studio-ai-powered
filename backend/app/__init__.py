from __future__ import annotations

import os
import time
from pathlib import Path

from flask import Flask, jsonify, request, send_from_directory
from flask_cors import CORS
from werkzeug.exceptions import HTTPException
from werkzeug.middleware.proxy_fix import ProxyFix

from .auth import attach_identity_cookies, resolve_identity
from .config import Config
from .db import get_connection, init_db
from .routes.asset_routes import asset_bp
from .routes.auth_routes import auth_bp
from .routes.character_routes import character_bp
from .routes.editor_routes import editor_bp
from .routes.generate_routes import generate_bp
from .routes.project_routes import project_bp
from .routes.scene_routes import scene_bp
from .routes.settings_routes import settings_bp
from .routes.video_routes import video_bp
from .services.generation_service import check_provider_ready
from .services.job_coordinator import build_job_coordinator
from .services.media import get_ffmpeg_executable
from .services.rate_limiter import build_rate_limit_store

_PUBLIC_API_PATHS = {
    "/api/health",
    "/api/health/ready",
    "/api/capabilities",
    "/api/auth/me",
    "/api/auth/login",
    "/api/auth/register",
    "/api/auth/logout",
}


def _is_media_route(path: str) -> bool:
    if path.startswith("/api/videos/") and any(s in path for s in ("/file/", "/download/", "/thumbnail/")):
        return True
    if path.startswith("/api/assets/") and (path.endswith("/file") or path.endswith("/thumbnail")):
        return True
    if path.startswith("/api/editor/exports/") and (
        path.endswith("/file") or path.endswith("/download") or path.endswith("/thumbnail")
    ):
        return True
    return False


def create_app(config_overrides: dict | None = None) -> Flask:
    cfg = Config(config_overrides)

    app = Flask(__name__, static_folder=None)
    for attr in dir(cfg):
        if attr.isupper():
            app.config[attr] = getattr(cfg, attr)

    if app.config.get("TRUST_PROXY_HEADERS"):
        app.wsgi_app = ProxyFix(app.wsgi_app, x_for=1, x_proto=1, x_host=1, x_port=1)  # type: ignore[method-assign]

    CORS(
        app,
        resources={r"/api/*": {"origins": app.config["CORS_ORIGINS"]}},
        supports_credentials=True,
    )

    redis_override = config_overrides.get("redis_client") if config_overrides else None
    has_distributed_redis = bool(app.config.get("REDIS_URL")) or redis_override is not None
    recover_in_progress = not has_distributed_redis

    init_db(
        app.config["DB_PATH"],
        recover_in_progress=recover_in_progress,
        active_job_ttl_seconds=app.config["ACTIVE_JOB_TTL_SECONDS"],
    )

    rate_limiter = build_rate_limit_store(app.config, redis_client=redis_override)
    app.extensions["rate_limiter"] = rate_limiter
    app.extensions["job_coordinator"] = build_job_coordinator(app.config, rate_limiter)

    if config_overrides and "veo_executor" in config_overrides:
        app.extensions["veo_executor"] = config_overrides["veo_executor"]

    app.register_blueprint(auth_bp)
    app.register_blueprint(generate_bp)
    app.register_blueprint(video_bp)
    app.register_blueprint(asset_bp)
    app.register_blueprint(project_bp)
    app.register_blueprint(character_bp)
    app.register_blueprint(scene_bp)
    app.register_blueprint(editor_bp)
    app.register_blueprint(settings_bp)

    @app.before_request
    def enforce_server_side_auth():
        if request.method == "OPTIONS":
            return None
        if not app.config.get("REQUIRE_AUTH", False):
            return None
        path = request.path
        if not path.startswith("/api/"):
            return None
        if path in _PUBLIC_API_PATHS or _is_media_route(path):
            return None
        identity = resolve_identity(request)
        if not identity.is_authenticated:
            return (
                jsonify(
                    {
                        "error": "Authentication is required to access VeoStudio AI.",
                        "code": "AUTH_REQUIRED",
                    }
                ),
                401,
            )
        return None

    @app.after_request
    def apply_security_and_cookies(response):
        response = attach_identity_cookies(response)
        response.headers.setdefault("X-Content-Type-Options", "nosniff")
        response.headers.setdefault("X-Frame-Options", "DENY")
        response.headers.setdefault("Referrer-Policy", "strict-origin-when-cross-origin")
        response.headers.setdefault("Permissions-Policy", "camera=(), microphone=(), geolocation=()")
        if app.config.get("COOKIE_SECURE"):
            response.headers.setdefault("Strict-Transport-Security", "max-age=31536000; includeSubDomains")
        if request.path.startswith("/api/auth/") or request.path.startswith("/api/settings"):
            response.headers.setdefault("Cache-Control", "no-store")
        return response

    def _liveness_payload():
        coordinator = app.extensions["job_coordinator"]
        return {
            "status": "ok",
            "service": "VeoStudio AI",
            "environment": app.config["FLASK_ENV"],
            "rate_limit_backend": app.extensions["rate_limiter"].backend_name,
            "job_coordinator": coordinator.backend_name,
            "timestamp": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
        }

    def _readiness_check():
        checks: dict[str, object] = {}
        overall_ok = True

        # 1. SQLite database connectivity
        try:
            conn = get_connection(app.config["DB_PATH"])
            try:
                conn.execute("SELECT 1").fetchone()
            finally:
                conn.close()
            checks["database"] = {"ok": True}
        except Exception as exc:
            overall_ok = False
            checks["database"] = {"ok": False, "error": str(exc)}

        # 2. Writable storage directory
        try:
            storage_ok = os.access(app.config["STORAGE_DIR"], os.W_OK)
            checks["storage"] = {"ok": bool(storage_ok)}
            if not storage_ok:
                overall_ok = False
        except Exception as exc:
            overall_ok = False
            checks["storage"] = {"ok": False, "error": str(exc)}

        # 3. Redis connectivity (required to be healthy when REDIS_URL or Redis client is configured)
        rl = app.extensions["rate_limiter"]
        coordinator = app.extensions["job_coordinator"]
        redis_client = getattr(rl, "redis", None)
        if redis_client is not None:
            try:
                redis_client.ping()
                checks["redis"] = {"ok": True, "queue_depth": coordinator.queue_depth()}
            except Exception as exc:
                overall_ok = False
                checks["redis"] = {"ok": False, "error": str(exc)}
        elif app.config.get("REDIS_URL"):
            overall_ok = False
            checks["redis"] = {"ok": False, "error": "REDIS_URL configured but connection fell back to SQLite."}
        else:
            checks["redis"] = {"ok": True, "mode": "sqlite-fallback"}

        # 4. FFmpeg & Vertex/GCS config telemetry (non-blocking metadata)
        checks["ffmpeg"] = {"ok": bool(get_ffmpeg_executable())}
        provider_ok, _, _ = check_provider_ready(app.config)
        checks["vertex_provider_configured"] = {"ok": bool(provider_ok)}

        status_code = 200 if overall_ok else 503
        return (
            jsonify(
                {
                    "status": "ready" if overall_ok else "degraded",
                    "service": "VeoStudio AI",
                    "environment": app.config["FLASK_ENV"],
                    "checks": checks,
                    "timestamp": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
                }
            ),
            status_code,
        )

    @app.get("/api/health")
    @app.get("/healthz")
    def health():
        return jsonify(_liveness_payload())

    @app.get("/api/health/ready")
    @app.get("/readyz")
    def readiness():
        return _readiness_check()

    @app.errorhandler(413)
    def handle_too_large(_err):
        return jsonify({"error": "Uploaded file exceeds maximum allowed payload size.", "code": "PAYLOAD_TOO_LARGE"}), 413

    @app.errorhandler(HTTPException)
    def handle_http_exception(err: HTTPException):
        return jsonify({"error": err.description, "code": f"HTTP_{err.code}"}), err.code or 500

    # Serve built Vite frontend if present (single-container production option)
    frontend_dist = Path(__file__).resolve().parent.parent.parent / "frontend" / "dist"
    if frontend_dist.exists():

        @app.get("/")
        def serve_index():
            return send_from_directory(frontend_dist, "index.html")

        @app.get("/<path:subpath>")
        def serve_spa(subpath: str):
            target = frontend_dist / subpath
            if target.is_file():
                return send_from_directory(frontend_dist, subpath)
            return send_from_directory(frontend_dist, "index.html")
    else:

        @app.get("/")
        def api_root():
            return jsonify(
                {
                    "service": "VeoStudio AI Backend API",
                    "status": "ok",
                    "health": "/api/health",
                    "readiness": "/api/health/ready",
                }
            )

    return app
