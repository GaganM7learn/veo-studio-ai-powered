from __future__ import annotations

import threading
import time
from concurrent.futures import ThreadPoolExecutor


def _fast_success_executor(app_config, job, on_progress):
    on_progress("processing", 60, "Processing test clip...", "operations/test-op")
    return []


def test_simultaneous_requests_strict_30s_cooldown_authenticated(make_test_app):
    """Fire 10 simultaneous requests for an authenticated user: only 1 succeeds (202), 9 get 429."""
    app = make_test_app(
        suffix="auth_concurrent",
        GENERATION_COOLDOWN_SECONDS=30,
        veo_executor=_fast_success_executor,
    )

    with app.test_client() as client:
        reg = client.post(
            "/api/auth/register",
            json={"name": "Director One", "email": "d1@example.com", "password": "password123"},
        )
        assert reg.status_code == 201
        token = reg.get_json()["token"]

    headers = {"Authorization": f"Bearer {token}"}
    barrier = threading.Barrier(10)

    def _fire(_idx: int):
        with app.test_client() as c:
            barrier.wait()
            resp = c.post(
                "/api/generate",
                headers=headers,
                json={"mode": "text_to_video", "model_key": "veo-3.1-quality", "prompt": "Cinema drone flight"},
            )
            return resp.status_code, resp.get_json(), resp.headers.get("Retry-After")

    with ThreadPoolExecutor(max_workers=10) as pool:
        results = list(pool.map(_fire, range(10)))

    statuses = [r[0] for r in results]
    assert statuses.count(202) == 1, f"Expected exactly 1 accepted request, got {statuses}"
    assert statuses.count(429) == 9, f"Expected 9 rate-limited requests, got {statuses}"

    for status, body, retry_after in results:
        if status == 202:
            assert body["cooldown_seconds"] == 30
            assert body["remaining_seconds"] == 30
            assert body["cooldown_expires_at"] is not None
        else:
            assert body["code"] == "COOLDOWN_ACTIVE"
            assert 1 <= body["remaining_seconds"] <= 30
            assert retry_after is not None and int(retry_after) >= 1
            assert "Please wait" in body["error"]


def test_unauthenticated_ip_and_session_fallback_blocks_cookie_clearing(make_test_app):
    """Unauthenticated clients cannot bypass cooldown by clearing cookies or opening new tabs."""
    app = make_test_app(
        suffix="anon_fallback",
        GENERATION_COOLDOWN_SECONDS=30,
        veo_executor=_fast_success_executor,
    )

    # First browser tab submits
    with app.test_client() as tab1:
        r1 = tab1.post(
            "/api/generate",
            environ_base={"REMOTE_ADDR": "192.0.2.55"},
            json={"mode": "text_to_video", "model_key": "veo-3.1-fast", "prompt": "Ocean waves at dusk"},
        )
        assert r1.status_code == 202

        # Same tab / refresh tries again
        r2 = tab1.post(
            "/api/generate",
            environ_base={"REMOTE_ADDR": "192.0.2.55"},
            json={"mode": "text_to_video", "model_key": "veo-3.1-fast", "prompt": "Second attempt"},
        )
        assert r2.status_code == 429
        assert r2.get_json()["code"] == "COOLDOWN_ACTIVE"

    # Fresh client (simulating cleared cookies / incognito / second tab without cookie) on same IP
    with app.test_client() as fresh_tab:
        r3 = fresh_tab.post(
            "/api/generate",
            environ_base={"REMOTE_ADDR": "192.0.2.55"},
            json={"mode": "text_to_video", "model_key": "veo-3.1-fast", "prompt": "Cookie bypass try"},
        )
        assert r3.status_code == 429
        assert r3.get_json()["code"] == "COOLDOWN_ACTIVE"
        assert r3.get_json()["remaining_seconds"] >= 1


def test_max_2_simultaneous_jobs_enforced_with_concurrent_requests(make_test_app):
    """With cooldown=0 and 6 simultaneous requests, strictly 2 active jobs run and 4 get 429."""
    release_event = threading.Event()
    started_count = 0
    started_lock = threading.Lock()

    def _blocking_executor(app_config, job, on_progress):
        nonlocal started_count
        with started_lock:
            started_count += 1
        on_progress("processing", 40, "Simulating active render...", None)
        release_event.wait(timeout=5.0)
        return []

    app = make_test_app(
        suffix="max_concurrent",
        GENERATION_COOLDOWN_SECONDS=0,
        MAX_SIMULTANEOUS_JOBS=2,
        veo_executor=_blocking_executor,
    )

    with app.test_client() as c:
        reg = c.post(
            "/api/auth/register",
            json={"name": "Worker", "email": "worker@example.com", "password": "password123"},
        )
        token = reg.get_json()["token"]

    headers = {"Authorization": f"Bearer {token}"}
    barrier = threading.Barrier(6)

    def _fire(_i: int):
        with app.test_client() as c:
            barrier.wait()
            resp = c.post(
                "/api/generate",
                headers=headers,
                json={"mode": "text_to_video", "model_key": "veo-3.1-quality", "prompt": f"Shot {_i}"},
            )
            return resp.status_code, resp.get_json()

    try:
        with ThreadPoolExecutor(max_workers=6) as pool:
            results = list(pool.map(_fire, range(6)))

        statuses = [r[0] for r in results]
        assert statuses.count(202) == 2, f"Expected 2 simultaneous accepted jobs, got {statuses}"
        assert statuses.count(429) == 4, f"Expected 4 rejected jobs, got {statuses}"
        for st, body in results:
            if st == 429:
                assert body["code"] == "CONCURRENT_LIMIT_REACHED"
    finally:
        release_event.set()

    # Wait briefly for background threads to release active job slots
    deadline = time.monotonic() + 3.0
    while time.monotonic() < deadline:
        with app.test_client() as c:
            st = c.get("/api/rate-limit/status", headers=headers).get_json()
            if st["active_jobs"] == 0:
                break
        time.sleep(0.05)

    with app.test_client() as c:
        st = c.get("/api/rate-limit/status", headers=headers).get_json()
        assert st["active_jobs"] == 0
        r_after = c.post(
            "/api/generate",
            headers=headers,
            json={"mode": "text_to_video", "model_key": "veo-3.1-quality", "prompt": "After finish"},
        )
        assert r_after.status_code == 202


def test_cooldown_expires_and_reenables(make_test_app):
    """After cooldown duration elapses, user can generate again automatically."""
    app = make_test_app(
        suffix="expiry",
        GENERATION_COOLDOWN_SECONDS=1,
        veo_executor=_fast_success_executor,
    )
    with app.test_client() as c:
        r1 = c.post(
            "/api/generate",
            json={"mode": "text_to_video", "model_key": "veo-3.1-quality", "prompt": "Clip A"},
        )
        assert r1.status_code == 202

        r2 = c.post(
            "/api/generate",
            json={"mode": "text_to_video", "model_key": "veo-3.1-quality", "prompt": "Clip B"},
        )
        assert r2.status_code == 429

        time.sleep(1.15)
        r3 = c.post(
            "/api/generate",
            json={"mode": "text_to_video", "model_key": "veo-3.1-quality", "prompt": "Clip C"},
        )
        assert r3.status_code == 202


def test_authenticated_users_isolated_and_daily_limit(make_test_app):
    """Separate authenticated users have independent cooldowns; daily limit blocks excess requests."""
    app = make_test_app(
        suffix="daily_and_users",
        GENERATION_COOLDOWN_SECONDS=30,
        DAILY_GENERATION_LIMIT=2,
        veo_executor=_fast_success_executor,
    )

    with app.test_client() as c:
        t1 = c.post(
            "/api/auth/register",
            json={"name": "User One", "email": "u1@example.com", "password": "password123"},
        ).get_json()["token"]
        t2 = c.post(
            "/api/auth/register",
            json={"name": "User Two", "email": "u2@example.com", "password": "password123"},
        ).get_json()["token"]

        r1 = c.post(
            "/api/generate",
            headers={"Authorization": f"Bearer {t1}"},
            json={"mode": "text_to_video", "model_key": "veo-3.1-quality", "prompt": "User 1 clip"},
        )
        assert r1.status_code == 202

        # User 2 on same IP is NOT blocked by User 1's cooldown
        r2 = c.post(
            "/api/generate",
            headers={"Authorization": f"Bearer {t2}"},
            json={"mode": "text_to_video", "model_key": "veo-3.1-quality", "prompt": "User 2 clip"},
        )
        assert r2.status_code == 202

    # Check daily limit with cooldown=0
    app_daily = make_test_app(
        suffix="daily_limit_only",
        GENERATION_COOLDOWN_SECONDS=0,
        MAX_SIMULTANEOUS_JOBS=5,
        DAILY_GENERATION_LIMIT=2,
        veo_executor=_fast_success_executor,
    )
    with app_daily.test_client() as c:
        assert (
            c.post(
                "/api/generate",
                json={"mode": "text_to_video", "model_key": "veo-3.1-quality", "prompt": "Daily 1"},
            ).status_code
            == 202
        )
        assert (
            c.post(
                "/api/generate",
                json={"mode": "text_to_video", "model_key": "veo-3.1-quality", "prompt": "Daily 2"},
            ).status_code
            == 202
        )
        r3 = c.post(
            "/api/generate",
            json={"mode": "text_to_video", "model_key": "veo-3.1-quality", "prompt": "Daily 3"},
        )
        assert r3.status_code == 429
        assert r3.get_json()["code"] == "DAILY_LIMIT_EXCEEDED"


def test_polling_history_and_persistence_across_restart(make_test_app, tmp_path):
    """Polling/history/status are never rate-limited, and cooldown persists across app instances."""
    shared_storage = tmp_path / "persistent_store"
    app1 = make_test_app(
        STORAGE_DIR=shared_storage,
        DB_PATH=shared_storage / "shared.db",
        GENERATION_COOLDOWN_SECONDS=30,
        veo_executor=_fast_success_executor,
    )

    with app1.test_client() as c:
        gen = c.post(
            "/api/generate",
            json={"mode": "text_to_video", "model_key": "veo-3.1-quality", "prompt": "Persist test"},
        )
        assert gen.status_code == 202
        job_id = gen.get_json()["job"]["id"]

        # Polling, listing, status, projects, assets MUST succeed during cooldown
        assert c.get(f"/api/videos/{job_id}").status_code == 200
        assert c.get("/api/videos").status_code == 200
        assert c.get("/api/rate-limit/status").status_code == 200
        assert c.get("/api/projects").status_code == 200
        assert c.get("/api/assets").status_code == 200

    # Simulate page refresh / new backend worker reading same persistent store
    app2 = make_test_app(
        STORAGE_DIR=shared_storage,
        DB_PATH=shared_storage / "shared.db",
        GENERATION_COOLDOWN_SECONDS=30,
        veo_executor=_fast_success_executor,
    )
    with app2.test_client() as c2:
        rl = c2.get("/api/rate-limit/status").get_json()
        assert rl["cooldown_active"] is True
        assert rl["remaining_seconds"] >= 1

        blocked = c2.post(
            "/api/generate",
            json={"mode": "text_to_video", "model_key": "veo-3.1-quality", "prompt": "After restart"},
        )
        assert blocked.status_code == 429
        assert blocked.get_json()["code"] == "COOLDOWN_ACTIVE"


def test_regenerate_enforces_cooldown(make_test_app):
    """Regenerating an existing job triggers and obeys the strict cooldown."""
    app = make_test_app(
        suffix="regen",
        GENERATION_COOLDOWN_SECONDS=30,
        veo_executor=_fast_success_executor,
    )
    with app.test_client() as c:
        first = c.post(
            "/api/generate",
            json={"mode": "text_to_video", "model_key": "veo-3.1-quality", "prompt": "Neon rain"},
        )
        assert first.status_code == 202
        job_id = first.get_json()["job"]["id"]

        # Immediate regenerate must be blocked with 429
        regen = c.post(f"/api/videos/{job_id}/regenerate", json={})
        assert regen.status_code == 429
        assert regen.get_json()["code"] == "COOLDOWN_ACTIVE"
        assert regen.get_json()["remaining_seconds"] >= 1


