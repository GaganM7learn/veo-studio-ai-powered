from __future__ import annotations

import sys
from pathlib import Path

import pytest

BACKEND_ROOT = Path(__file__).resolve().parent.parent
if str(BACKEND_ROOT) not in sys.path:
    sys.path.insert(0, str(BACKEND_ROOT))

from app import create_app  # noqa: E402


@pytest.fixture
def make_test_app(tmp_path: Path):
    def _factory(**overrides):
        storage_dir = tmp_path / f"storage_{overrides.pop('suffix', 'default')}"
        cfg = {
            "STORAGE_DIR": storage_dir,
            "DB_PATH": storage_dir / "test_veostudio.db",
            "SECRET_KEY": "test-secret-key-for-veostudio",
            "GENERATION_COOLDOWN_SECONDS": 30,
            "MAX_SIMULTANEOUS_JOBS": 2,
            "MAX_OUTPUTS_PER_REQUEST": 4,
            "DAILY_GENERATION_LIMIT": 25,
            "REDIS_URL": "",
        }
        cfg.update(overrides)
        return create_app(cfg)

    return _factory

