from __future__ import annotations

import io
from PIL import Image


def _fast_executor(app_config, job, on_progress):
    return []


def _make_png_bytes() -> bytes:
    buf = io.BytesIO()
    Image.new("RGB", (64, 64), color=(120, 40, 220)).save(buf, format="PNG")
    return buf.getvalue()


def test_validation_errors_do_not_trigger_cooldown(make_test_app):
    """Invalid requests (empty prompt, >4 outputs, unsupported mode fields) return 400 and don't consume cooldown."""
    app = make_test_app(
        suffix="validation",
        GENERATION_COOLDOWN_SECONDS=30,
        veo_executor=_fast_executor,
    )
    with app.test_client() as c:
        # 1. Empty prompt
        r1 = c.post("/api/generate", json={"mode": "text_to_video", "model_key": "veo-3.1-quality", "prompt": "  "})
        assert r1.status_code == 400

        # 2. Exceeds max 4 outputs
        r2 = c.post(
            "/api/generate",
            json={"mode": "text_to_video", "model_key": "veo-3.1-quality", "prompt": "Valid scene", "number_of_outputs": 5},
        )
        assert r2.status_code == 400
        assert "Maximum 4" in r2.get_json()["error"]

        # 3. 1080p with 4s duration rejected
        r3 = c.post(
            "/api/generate",
            json={
                "mode": "text_to_video",
                "model_key": "veo-3.1-quality",
                "prompt": "Valid scene",
                "resolution": "1080p",
                "duration_seconds": 4,
            },
        )
        assert r3.status_code == 400

        # 4. Seed not allowed in ingredients_to_video
        r4 = c.post(
            "/api/generate",
            json={
                "mode": "ingredients_to_video",
                "model_key": "veo-3.1-quality",
                "prompt": "Valid scene",
                "duration_seconds": 8,
                "seed": 123,
            },
        )
        assert r4.status_code == 400

        # 5. Confirm cooldown was NOT triggered by failed validation
        status = c.get("/api/rate-limit/status").get_json()
        assert status["cooldown_active"] is False
        assert status["remaining_seconds"] == 0

        # 6. Now valid request succeeds
        r5 = c.post(
            "/api/generate",
            json={
                "mode": "text_to_video",
                "model_key": "veo-3.1-quality",
                "prompt": "Valid cinematic request",
                "resolution": "1080p",
                "duration_seconds": 8,
                "number_of_outputs": 4,
                "seed": 42,
            },
        )
        assert r5.status_code == 202


def test_missing_provider_key_returns_clear_error_no_fake_video(make_test_app):
    """Without GEMINI_API_KEY/Vertex AI, backend returns realistic configuration error instead of faking video."""
    app = make_test_app(suffix="no_key", GEMINI_API_KEY="", USE_VERTEXAI=False)
    with app.test_client() as c:
        res = c.post(
            "/api/generate",
            json={"mode": "text_to_video", "model_key": "veo-3.1-quality", "prompt": "Mountain sunset"},
        )
        assert res.status_code == 400
        body = res.get_json()
        assert body["code"] == "PROVIDER_NOT_CONFIGURED"
        assert "GEMINI_API_KEY" in body["error"]


def test_image_upload_and_image_to_video_flow_and_projects(make_test_app):
    """Uploading real image, creating project, and generating Image-to-Video works cleanly."""
    app = make_test_app(
        suffix="uploads_projects",
        GENERATION_COOLDOWN_SECONDS=30,
        veo_executor=_fast_executor,
    )
    with app.test_client() as c:
        proj = c.post("/api/projects", json={"name": "Sci-Fi Reel", "description": "Shots"}).get_json()["project"]

        img_bytes = _make_png_bytes()
        up = c.post(
            "/api/assets/upload-image",
            data={"file": (io.BytesIO(img_bytes), "frame.png")},
            content_type="multipart/form-data",
        )
        assert up.status_code == 201
        asset = up.get_json()["asset"]
        assert asset["width"] == 64

        gen = c.post(
            "/api/generate",
            json={
                "mode": "image_to_video",
                "model_key": "veo-3.1-quality",
                "prompt": "Camera gently orbits the glowing prism",
                "image_asset_id": asset["id"],
                "project_id": proj["id"],
                "duration_seconds": 6,
                "resolution": "720p",
            },
        )
        assert gen.status_code == 202
        job = gen.get_json()["job"]
        assert job["project_id"] == proj["id"]

