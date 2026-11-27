from __future__ import annotations

import re
import time
from flask import Blueprint, current_app, jsonify, make_response, request
from werkzeug.security import check_password_hash, generate_password_hash

from ..auth import (
    AUTH_COOKIE_NAME,
    AUTH_TOKEN_MAX_AGE,
    check_endpoint_rate_limit,
    create_user_session,
    extract_auth_token_from_request,
    extract_client_ip,
    resolve_identity,
    revoke_auth_token,
)
from ..db import get_connection
from ..validation import require_json_object

auth_bp = Blueprint("auth", __name__, url_prefix="/api/auth")

EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")


def _utc_now() -> str:
    return time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())


def _set_auth_cookie(resp, token: str) -> None:
    resp.set_cookie(
        AUTH_COOKIE_NAME,
        token,
        max_age=AUTH_TOKEN_MAX_AGE,
        httponly=True,
        samesite=str(current_app.config.get("COOKIE_SAMESITE", "Lax")),
        secure=bool(current_app.config.get("COOKIE_SECURE", False)),
        path="/",
    )


def _clear_auth_cookie(resp) -> None:
    resp.set_cookie(
        AUTH_COOKIE_NAME,
        "",
        max_age=0,
        expires=0,
        httponly=True,
        samesite=str(current_app.config.get("COOKIE_SAMESITE", "Lax")),
        secure=bool(current_app.config.get("COOKIE_SECURE", False)),
        path="/",
    )


@auth_bp.get("/me")
def get_me():
    identity = resolve_identity(request)
    rate_limiter = current_app.extensions["rate_limiter"]
    rl_status = rate_limiter.get_status(identity.rate_limit_keys).to_status_dict(
        current_app.config["MAX_OUTPUTS_PER_REQUEST"]
    )
    return jsonify(
        {
            "authenticated": identity.is_authenticated,
            "auth_required": bool(current_app.config.get("REQUIRE_AUTH", False)),
            "is_admin": identity.is_admin,
            "user": identity.user,
            "owner_key": identity.owner_key,
            "rate_limit": rl_status,
        }
    )


@auth_bp.post("/register")
def register():
    client_ip = extract_client_ip(request)
    limit = int(current_app.config.get("AUTH_RATE_LIMIT_PER_MINUTE", 15))
    allowed, retry_after = check_endpoint_rate_limit("auth_register", client_ip, limit)
    if not allowed:
        resp = make_response(
            jsonify({"error": f"Too many registration attempts. Try again in {retry_after}s."}),
            429,
        )
        resp.headers["Retry-After"] = str(retry_after)
        return resp

    data, err_resp = require_json_object(request)
    if err_resp:
        return err_resp
    assert data is not None

    email = str(data.get("email", "")).strip().lower()
    name = str(data.get("name", "")).strip()
    password = str(data.get("password", ""))

    errors: dict[str, str] = {}
    if not email or len(email) > 254 or not EMAIL_RE.match(email):
        errors["email"] = "Please enter a valid email address."
    if not name or len(name) < 2 or len(name) > 60:
        errors["name"] = "Name must be between 2 and 60 characters."
    if len(password) < 8 or len(password) > 128 or not password.strip():
        errors["password"] = "Password must be between 8 and 128 characters."

    if errors:
        return jsonify({"error": "Validation failed.", "fields": errors}), 400

    conn = get_connection(current_app.config["DB_PATH"])
    try:
        existing = conn.execute("SELECT id FROM users WHERE email = ?", (email,)).fetchone()
        if existing:
            return (
                jsonify(
                    {
                        "error": "An account with this email already exists.",
                        "fields": {"email": "Email already registered."},
                    }
                ),
                409,
            )

        now_iso = _utc_now()
        pw_hash = generate_password_hash(password)
        cur = conn.execute(
            "INSERT INTO users (email, name, password_hash, created_at) VALUES (?, ?, ?, ?)",
            (email, name, pw_hash, now_iso),
        )
        conn.commit()
        user_id = int(cur.lastrowid)
        user = {"id": user_id, "email": email, "name": name, "created_at": now_iso}
    finally:
        conn.close()

    token, _ = create_user_session(user_id)
    rate_limiter = current_app.extensions["rate_limiter"]
    rl_status = rate_limiter.get_status([f"user:{user_id}"]).to_status_dict(
        current_app.config["MAX_OUTPUTS_PER_REQUEST"]
    )

    resp = make_response(
        jsonify(
            {
                "authenticated": True,
                "user": user,
                "token": token,
                "rate_limit": rl_status,
            }
        ),
        201,
    )
    _set_auth_cookie(resp, token)
    return resp


@auth_bp.post("/login")
def login():
    client_ip = extract_client_ip(request)
    limit = int(current_app.config.get("AUTH_RATE_LIMIT_PER_MINUTE", 15))
    allowed, retry_after = check_endpoint_rate_limit("auth_login", client_ip, limit)
    if not allowed:
        resp = make_response(
            jsonify({"error": f"Too many sign-in attempts. Wait {retry_after}s before retrying."}),
            429,
        )
        resp.headers["Retry-After"] = str(retry_after)
        return resp

    data, err_resp = require_json_object(request)
    if err_resp:
        return err_resp
    assert data is not None

    email = str(data.get("email", "")).strip().lower()
    password = str(data.get("password", ""))

    if not email or not password or len(email) > 254 or len(password) > 128:
        return jsonify({"error": "Valid email and password are required."}), 400

    conn = get_connection(current_app.config["DB_PATH"])
    try:
        row = conn.execute("SELECT * FROM users WHERE email = ?", (email,)).fetchone()
        if not row or not check_password_hash(row["password_hash"], password):
            return jsonify({"error": "Invalid email or password."}), 401
        user = {
            "id": row["id"],
            "email": row["email"],
            "name": row["name"],
            "created_at": row["created_at"],
        }
    finally:
        conn.close()

    token, _ = create_user_session(user["id"])
    rate_limiter = current_app.extensions["rate_limiter"]
    rl_status = rate_limiter.get_status([f"user:{user['id']}"]).to_status_dict(
        current_app.config["MAX_OUTPUTS_PER_REQUEST"]
    )

    resp = make_response(
        jsonify(
            {
                "authenticated": True,
                "user": user,
                "token": token,
                "rate_limit": rl_status,
            }
        ),
        200,
    )
    _set_auth_cookie(resp, token)
    return resp


@auth_bp.post("/logout")
def logout():
    token = extract_auth_token_from_request(request)
    if token:
        revoke_auth_token(token)
    resp = make_response(jsonify({"authenticated": False, "user": None}), 200)
    _clear_auth_cookie(resp)
    return resp


@auth_bp.patch("/profile")
def update_profile():
    identity = resolve_identity(request)
    if not identity.is_authenticated or not identity.user:
        return jsonify({"error": "Sign in to update your user profile."}), 401

    data, err_resp = require_json_object(request)
    if err_resp:
        return err_resp
    assert data is not None

    name = str(data.get("name", "")).strip()
    if len(name) < 2 or len(name) > 60:
        return jsonify({"error": "Display name must be between 2 and 60 characters."}), 400

    conn = get_connection(current_app.config["DB_PATH"])
    try:
        conn.execute(
            "UPDATE users SET name = ? WHERE id = ?",
            (name, identity.user["id"]),
        )
        conn.commit()
        row = conn.execute(
            "SELECT id, email, name, created_at FROM users WHERE id = ?",
            (identity.user["id"],),
        ).fetchone()
        return jsonify({"user": dict(row)})
    finally:
        conn.close()
