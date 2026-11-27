from __future__ import annotations

import time
import uuid

from flask import Blueprint, current_app, jsonify, request

from ..auth import resolve_identity
from ..db import get_connection
from ..validation import require_json_object, validate_safe_id

project_bp = Blueprint("projects", __name__, url_prefix="/api/projects")

ALLOWED_COLORS = {"#7c3aed", "#3b82f6", "#06b6d4", "#ec4899", "#10b981", "#f59e0b"}


def _utc_now() -> str:
    return time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())


@project_bp.get("")
def list_projects():
    identity = resolve_identity(request)
    conn = get_connection(current_app.config["DB_PATH"])
    try:
        rows = conn.execute(
            """
            SELECT p.*,
                   COUNT(g.id) AS video_count,
                   SUM(CASE WHEN g.status = 'completed' THEN 1 ELSE 0 END) AS completed_count
            FROM projects p
            LEFT JOIN generations g ON g.project_id = p.id
            WHERE p.owner_key = ?
            GROUP BY p.id
            ORDER BY p.updated_at DESC
            """,
            (identity.owner_key,),
        ).fetchall()
        projects = []
        for row in rows:
            item = dict(row)
            item["video_count"] = int(item["video_count"] or 0)
            item["completed_count"] = int(item["completed_count"] or 0)
            projects.append(item)
        return jsonify({"projects": projects})
    finally:
        conn.close()


@project_bp.post("")
def create_project():
    identity = resolve_identity(request)
    data, err_resp = require_json_object(request)
    if err_resp:
        return err_resp
    assert data is not None

    name = str(data.get("name", "")).strip()
    description = str(data.get("description", "")).strip()
    color = str(data.get("color", "#7c3aed")).strip()

    errors: dict[str, str] = {}
    if not name or len(name) < 2:
        errors["name"] = "Project name must be at least 2 characters."
    elif len(name) > 80:
        errors["name"] = "Project name must not exceed 80 characters."
    if len(description) > 300:
        errors["description"] = "Description must not exceed 300 characters."
    if color not in ALLOWED_COLORS:
        color = "#7c3aed"

    if errors:
        return jsonify({"error": next(iter(errors.values())), "fields": errors}), 400

    now_iso = _utc_now()
    project_id = uuid.uuid4().hex
    conn = get_connection(current_app.config["DB_PATH"])
    try:
        conn.execute(
            """
            INSERT INTO projects (id, owner_key, name, description, color, created_at, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, ?)
            """,
            (project_id, identity.owner_key, name, description, color, now_iso, now_iso),
        )
        conn.commit()
        row = conn.execute("SELECT * FROM projects WHERE id = ?", (project_id,)).fetchone()
        project = dict(row)
        project["video_count"] = 0
        project["completed_count"] = 0
        return jsonify({"project": project}), 201
    finally:
        conn.close()


@project_bp.patch("/<project_id>")
def update_project(project_id: str):
    if not validate_safe_id(project_id):
        return jsonify({"error": "Invalid project ID."}), 400
    identity = resolve_identity(request)
    data, err_resp = require_json_object(request)
    if err_resp:
        return err_resp
    assert data is not None

    conn = get_connection(current_app.config["DB_PATH"])
    try:
        existing = conn.execute(
            "SELECT * FROM projects WHERE id = ? AND owner_key = ?",
            (project_id, identity.owner_key),
        ).fetchone()
        if not existing:
            return jsonify({"error": "Project not found."}), 404

        name = str(data.get("name", existing["name"])).strip()
        description = str(data.get("description", existing["description"])).strip()
        color = str(data.get("color", existing["color"])).strip()

        if not name or len(name) < 2 or len(name) > 80:
            return jsonify({"error": "Project name must be between 2 and 80 characters."}), 400
        if len(description) > 300:
            return jsonify({"error": "Description must not exceed 300 characters."}), 400
        if color not in ALLOWED_COLORS:
            color = existing["color"]

        now_iso = _utc_now()
        conn.execute(
            "UPDATE projects SET name = ?, description = ?, color = ?, updated_at = ? WHERE id = ?",
            (name, description, color, now_iso, project_id),
        )
        conn.commit()
        updated = conn.execute("SELECT * FROM projects WHERE id = ?", (project_id,)).fetchone()
        return jsonify({"project": dict(updated)})
    finally:
        conn.close()


@project_bp.delete("/<project_id>")
def delete_project(project_id: str):
    if not validate_safe_id(project_id):
        return jsonify({"error": "Invalid project ID."}), 400
    identity = resolve_identity(request)
    conn = get_connection(current_app.config["DB_PATH"])
    try:
        cur = conn.execute(
            "DELETE FROM projects WHERE id = ? AND owner_key = ?",
            (project_id, identity.owner_key),
        )
        conn.commit()
        if cur.rowcount == 0:
            return jsonify({"error": "Project not found."}), 404
        return jsonify({"deleted": True, "id": project_id})
    finally:
        conn.close()
