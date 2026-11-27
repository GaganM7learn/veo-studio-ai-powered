from __future__ import annotations

import ipaddress
import secrets
import time
import uuid
from dataclasses import dataclass
from typing import Any

from flask import Request, Response, current_app, g
from itsdangerous import BadSignature, SignatureExpired, URLSafeTimedSerializer

from .db import get_connection

AUTH_COOKIE_NAME = "veostudio_auth"
ANON_COOKIE_NAME = "veostudio_anon_sid"
AUTH_TOKEN_MAX_AGE = 60 * 60 * 24 * 14  # 14 days sliding limit
ANON_COOKIE_MAX_AGE = 60 * 60 * 24 * 90  # 90 days


@dataclass
class RequestIdentity:
    is_authenticated: bool
    is_admin: bool
    user: dict[str, Any] | None
    session_id: str | None
    owner_key: str
    rate_limit_keys: list[str]
    client_ip: str
    anon_sid: str | None
    new_anon_sid: str | None = None


def _serializer(salt: str) -> URLSafeTimedSerializer:
    return URLSafeTimedSerializer(current_app.config["SECRET_KEY"], salt=salt)


def _get_redis_client():
    rl = current_app.extensions.get("rate_limiter")
    return getattr(rl, "redis", None) if rl is not None else None


def create_user_session(user_id: int) -> tuple[str, str]:
    """Create a persistent server-side session record and return (token, session_id)."""
    session_id = uuid.uuid4().hex
    now = int(time.time())
    expires_at = now + AUTH_TOKEN_MAX_AGE
    now_iso = time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime(now))

    conn = get_connection(current_app.config["DB_PATH"])
    try:
        conn.execute(
            "INSERT INTO user_sessions (id, user_id, created_at, expires_at, revoked_at) VALUES (?, ?, ?, ?, NULL)",
            (session_id, user_id, now_iso, expires_at),
        )
        conn.commit()
    finally:
        conn.close()

    redis_client = _get_redis_client()
    if redis_client is not None:
        try:
            redis_client.setex(f"veostudio:sess:{session_id}", AUTH_TOKEN_MAX_AGE, str(user_id))
        except Exception:
            pass

    token = _serializer("veostudio-auth-v1").dumps({"uid": user_id, "sid": session_id})
    return token, session_id


def sign_auth_token(user_id: int) -> str:
    token, _ = create_user_session(user_id)
    return token


def revoke_auth_token(token: str) -> None:
    if not token:
        return
    try:
        payload = _serializer("veostudio-auth-v1").loads(token, max_age=AUTH_TOKEN_MAX_AGE)
        sid = str(payload.get("sid") or "").strip()
    except (BadSignature, SignatureExpired, TypeError, ValueError):
        return
    if not sid:
        return

    now_iso = time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())
    conn = get_connection(current_app.config["DB_PATH"])
    try:
        conn.execute("UPDATE user_sessions SET revoked_at = ? WHERE id = ?", (now_iso, sid))
        conn.commit()
    finally:
        conn.close()

    redis_client = _get_redis_client()
    if redis_client is not None:
        try:
            redis_client.delete(f"veostudio:sess:{sid}")
        except Exception:
            pass


def verify_auth_token(token: str) -> tuple[int, str | None] | None:
    try:
        payload = _serializer("veostudio-auth-v1").loads(token, max_age=AUTH_TOKEN_MAX_AGE)
        uid = int(payload.get("uid"))
        sid = str(payload.get("sid") or "").strip() or None
    except (BadSignature, SignatureExpired, TypeError, ValueError):
        return None

    if not sid:
        return None

    # Check fast Redis session cache if available, falling back to SQLite user_sessions
    redis_client = _get_redis_client()
    if redis_client is not None:
        try:
            cached = redis_client.get(f"veostudio:sess:{sid}")
            if cached is not None:
                val = cached.decode() if isinstance(cached, bytes) else str(cached)
                if val == str(uid):
                    return uid, sid
                return None
        except Exception:
            pass

    conn = get_connection(current_app.config["DB_PATH"])
    try:
        row = conn.execute(
            "SELECT user_id, expires_at, revoked_at FROM user_sessions WHERE id = ?",
            (sid,),
        ).fetchone()
        if not row or row["revoked_at"] is not None:
            return None
        if int(row["expires_at"]) <= int(time.time()) or int(row["user_id"]) != uid:
            return None
        return uid, sid
    finally:
        conn.close()


def sign_anon_sid(sid: str) -> str:
    return _serializer("veostudio-anon-v1").dumps({"sid": sid})


def verify_anon_sid(token: str) -> str | None:
    try:
        payload = _serializer("veostudio-anon-v1").loads(token, max_age=ANON_COOKIE_MAX_AGE)
        sid = str(payload.get("sid", "")).strip()
        return sid or None
    except (BadSignature, SignatureExpired, TypeError, ValueError):
        return None


def sign_media_token(
    owner_key: str,
    resource_type: str,
    resource_id: str,
    index: int = 0,
) -> str:
    """Create a short-lived signed capability token scoped to a specific owner and media item."""
    return _serializer("veostudio-media-v1").dumps(
        {
            "ok": owner_key,
            "rt": resource_type,
            "rid": resource_id,
            "idx": int(index),
        }
    )


def verify_media_token(
    token: str,
    resource_type: str,
    resource_id: str,
    index: int = 0,
) -> str | None:
    ttl = int(current_app.config.get("MEDIA_URL_TTL_SECONDS", 3600))
    try:
        payload = _serializer("veostudio-media-v1").loads(token, max_age=ttl)
        if payload.get("rt") != resource_type or payload.get("rid") != resource_id:
            return None
        if int(payload.get("idx", 0)) != int(index):
            return None
        owner_key = str(payload.get("ok") or "").strip()
        return owner_key or None
    except (BadSignature, SignatureExpired, TypeError, ValueError):
        return None


def extract_auth_token_from_request(req: Request) -> str:
    auth_header = req.headers.get("Authorization", "").strip()
    if auth_header.lower().startswith("bearer "):
        return auth_header[7:].strip()
    return req.cookies.get(AUTH_COOKIE_NAME, "").strip()


def extract_client_ip(req: Request) -> str:
    trust_proxy = bool(current_app.config.get("TRUST_PROXY_HEADERS", False))
    candidate = None
    if trust_proxy:
        xff = req.headers.get("X-Forwarded-For", "").strip()
        if xff:
            candidate = xff.split(",")[0].strip()
        elif req.headers.get("X-Real-IP"):
            candidate = req.headers.get("X-Real-IP", "").strip()
    if not candidate:
        candidate = (req.remote_addr or "127.0.0.1").strip()
    try:
        return str(ipaddress.ip_address(candidate))
    except ValueError:
        return "127.0.0.1"


def _load_user(user_id: int) -> dict[str, Any] | None:
    conn = get_connection(current_app.config["DB_PATH"])
    try:
        row = conn.execute(
            "SELECT id, email, name, created_at FROM users WHERE id = ?",
            (user_id,),
        ).fetchone()
        return dict(row) if row else None
    finally:
        conn.close()


def resolve_identity(req: Request) -> RequestIdentity:
    if hasattr(g, "request_identity") and g.request_identity is not None:
        return g.request_identity

    client_ip = extract_client_ip(req)
    admin_emails: set[str] = current_app.config.get("ADMIN_EMAILS") or set()

    auth_token = extract_auth_token_from_request(req)
    if auth_token:
        verified = verify_auth_token(auth_token)
        if verified is not None:
            user_id, session_id = verified
            user = _load_user(user_id)
            if user is not None:
                is_admin = user["email"].lower() in admin_emails
                identity = RequestIdentity(
                    is_authenticated=True,
                    is_admin=is_admin,
                    user=user,
                    session_id=session_id,
                    owner_key=f"user:{user['id']}",
                    rate_limit_keys=[f"user:{user['id']}"],
                    client_ip=client_ip,
                    anon_sid=None,
                )
                g.request_identity = identity
                return identity

    # Unauthenticated: use securely signed session cookie + IP-based fallback
    raw_anon = req.cookies.get(ANON_COOKIE_NAME, "").strip()
    anon_sid = verify_anon_sid(raw_anon) if raw_anon else None
    new_anon_sid = None
    if not anon_sid:
        anon_sid = secrets.token_urlsafe(18)
        new_anon_sid = anon_sid

    rate_keys = [f"ip:{client_ip}"]
    if anon_sid:
        rate_keys.append(f"anon:{anon_sid}")

    identity = RequestIdentity(
        is_authenticated=False,
        is_admin=False,
        user=None,
        session_id=None,
        owner_key=f"ip:{client_ip}",
        rate_limit_keys=rate_keys,
        client_ip=client_ip,
        anon_sid=anon_sid,
        new_anon_sid=new_anon_sid,
    )
    g.request_identity = identity
    return identity


def resolve_media_owner(
    req: Request,
    resource_type: str,
    resource_id: str,
    index: int = 0,
) -> tuple[str | None, int]:
    """Authenticate access to private video/image/audio URLs via signed media token or session."""
    media_token = req.args.get("mt", "").strip()
    if media_token:
        token_owner = verify_media_token(media_token, resource_type, resource_id, index)
        if not token_owner:
            return None, 403
        return token_owner, 200

    identity = resolve_identity(req)
    if current_app.config.get("REQUIRE_AUTH") and not identity.is_authenticated:
        return None, 401
    return identity.owner_key, 200


def check_endpoint_rate_limit(scope: str, key: str, limit_per_minute: int) -> tuple[bool, int]:
    """Sliding 60s fixed-window limiter backed by Redis or atomic SQLite for auth/enhance endpoints."""
    bucket_key = f"{scope}:{key}"
    redis_client = _get_redis_client()
    if redis_client is not None:
        try:
            rkey = f"veostudio:ep:{bucket_key}"
            count = int(redis_client.incr(rkey))
            if count == 1:
                redis_client.expire(rkey, 60)
            if count > limit_per_minute:
                ttl = max(1, int(redis_client.ttl(rkey) or 60))
                return False, ttl
            return True, 0
        except Exception:
            pass

    now = time.time()
    conn = get_connection(current_app.config["DB_PATH"], autocommit=True)
    try:
        conn.execute("BEGIN IMMEDIATE;")
        row = conn.execute(
            "SELECT window_start, request_count FROM endpoint_rate_limits WHERE bucket_key = ?",
            (bucket_key,),
        ).fetchone()
        if not row or (now - float(row["window_start"])) >= 60.0:
            conn.execute(
                """
                INSERT INTO endpoint_rate_limits (bucket_key, window_start, request_count)
                VALUES (?, ?, 1)
                ON CONFLICT(bucket_key) DO UPDATE SET window_start = excluded.window_start, request_count = 1
                """,
                (bucket_key, now),
            )
            conn.execute("COMMIT;")
            return True, 0

        cnt = int(row["request_count"]) + 1
        win_start = float(row["window_start"])
        if cnt > limit_per_minute:
            conn.execute("ROLLBACK;")
            rem = max(1, int(60 - (now - win_start)))
            return False, rem

        conn.execute(
            "UPDATE endpoint_rate_limits SET request_count = ? WHERE bucket_key = ?",
            (cnt, bucket_key),
        )
        conn.execute("COMMIT;")
        return True, 0
    finally:
        conn.close()


def attach_identity_cookies(response: Response) -> Response:
    identity: RequestIdentity | None = getattr(g, "request_identity", None)
    if (
        identity
        and identity.new_anon_sid
        and not identity.is_authenticated
        and not current_app.config.get("REQUIRE_AUTH", False)
    ):
        response.set_cookie(
            ANON_COOKIE_NAME,
            sign_anon_sid(identity.new_anon_sid),
            max_age=ANON_COOKIE_MAX_AGE,
            httponly=True,
            samesite=str(current_app.config.get("COOKIE_SAMESITE", "Lax")),
            secure=bool(current_app.config.get("COOKIE_SECURE", False)),
            path="/",
        )
    return response
