from __future__ import annotations

import re
from pathlib import Path
from typing import Any

from flask import Request, jsonify

SAFE_ID_RE = re.compile(r"^[A-Za-z0-9_-]{1,64}$")


def require_json_object(req: Request, allow_empty: bool = True) -> tuple[dict[str, Any] | None, Any]:
    """Ensure the HTTP body decodes to a JSON object (dict) rather than arrays/primitives."""
    if allow_empty and (req.content_length in (None, 0)) and not req.data:
        return {}, None
    parsed = req.get_json(silent=True)
    if parsed is None:
        if allow_empty and not req.data.strip():
            return {}, None
        return None, (jsonify({"error": "Invalid JSON request body.", "code": "INVALID_JSON"}), 400)
    if not isinstance(parsed, dict):
        return None, (jsonify({"error": "Request body must be a JSON object.", "code": "INVALID_JSON"}), 400)
    return parsed, None


def validate_safe_id(value: str, field_name: str = "id") -> bool:
    if not value or not isinstance(value, str):
        return False
    return bool(SAFE_ID_RE.match(value.strip()))


def parse_bounded_int(
    raw: Any,
    default: int,
    minimum: int,
    maximum: int,
    strict: bool = False,
) -> tuple[int, str | None]:
    if raw is None or raw == "":
        return default, None
    try:
        val = int(raw)
    except (TypeError, ValueError):
        if strict:
            return default, "Must be a valid integer."
        return default, None
    return max(minimum, min(maximum, val)), None


def ensure_path_within(base_dir: Path | str, filename: str) -> Path | None:
    """Resolve candidate path and confirm it strictly resides within base_dir."""
    if not filename or "\x00" in filename or "/" in filename or "\\" in filename:
        return None
    base_resolved = Path(base_dir).resolve()
    target = (base_resolved / filename).resolve()
    if target == base_resolved or not target.is_relative_to(base_resolved):
        return None
    return target

