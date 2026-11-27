from __future__ import annotations

import io
import time
import zipfile
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import MagicMock, patch

from app.services import generation_service, job_status_service


def test_audio_instructions_original_enhanced_prompts_and_batch_zip_export(make_test_app):
    """Test original/enhanced prompt persistence, audio instruction wiring, and batch ZIP export."""
    app = make_test_app(
        suffix="batch_audio_history",
        USE_VERTEXAI=True,
        GOOGLE_CLOUD_PROJECT="test-proj",
        GCS_BUCKET_NAME="test-bucket",
        GENERATION_COOLDOWN_SECONDS=0,
        POLL_INTERVAL_SECONDS=1,
    )

    fake_mp4 = b"\x00\x00\x00\x18ftypmp42\x00\x00\x00\x00mp42isom"
    captured_prompts: list[str] = []

    class FakeModels:
        def generate_videos(self, **kwargs):
            captured_prompts.append(kwargs["prompt"])
            return SimpleNamespace(
                name="op-zip",
                done=True,
                error=None,
                response=SimpleNamespace(
                    rai_media_filtered_count=0,
                    rai_media_filtered_reasons=None,
                    generated_videos=[
                        SimpleNamespace(
                            video=SimpleNamespace(
                                uri="gs://test-bucket/veostudio/generations/out.mp4",
                                video_bytes=None,
                            )
                        )
                    ],
                ),
            )

    fake_client = SimpleNamespace(models=FakeModels(), operations=SimpleNamespace())

    def _fake_download_gcs(settings, gcs_uri, dest_path: Path):
        dest_path.parent.mkdir(parents=True, exist_ok=True)
        dest_path.write_bytes(fake_mp4)
        return dest_path

    with (
        patch.object(generation_service, "load_gcp_credentials", return_value=(MagicMock(), "test-proj")),
        patch.object(generation_service, "build_genai_client", return_value=fake_client),
        patch.object(job_status_service, "download_gcs_to_path", side_effect=_fake_download_gcs),
        patch.object(job_status_service, "generate_signed_url", return_value=None),
    ):
        with app.test_client() as c:
            # Reject audio instructions when generate_audio is False
            bad = c.post(
                "/api/generate",
                json={
                    "mode": "text_to_video",
                    "model_key": "veo-3.1-quality",
                    "prompt": "Quiet alley",
                    "generate_audio": False,
                    "audio_sfx": "Footsteps",
                },
            )
            assert bad.status_code == 400

            job_ids: list[str] = []
            for idx in range(2):
                res = c.post(
                    "/api/generate",
                    json={
                        "mode": "text_to_video",
                        "model_key": "veo-3.1-quality",
                        "prompt": f"Enhanced 35mm anamorphic dolly scene {idx}",
                        "original_prompt": f"short prompt {idx}",
                        "enhanced_prompt": f"Enhanced 35mm anamorphic dolly scene {idx}",
                        "negative_prompt": "blurry, watermark",
                        "generate_audio": True,
                        "audio_dialogue": "We move at dawn",
                        "audio_sfx": "Gravel footsteps",
                        "audio_ambience": "Soft rain on stone",
                    },
                )
                assert res.status_code == 202
                job_ids.append(res.get_json()["job_id"])

            # Wait for both jobs to complete
            for jid in job_ids:
                for _ in range(30):
                    st = c.get(f"/api/jobs/{jid}").get_json()["job"]
                    if st["status"] == "completed":
                        assert st["original_prompt"].startswith("short prompt")
                        assert st["enhanced_prompt"].startswith("Enhanced 35mm")
                        assert st["audio_dialogue"] == "We move at dawn"
                        assert st["audio_sfx"] == "Gravel footsteps"
                        assert st["audio_ambience"] == "Soft rain on stone"
                        break
                    time.sleep(0.05)

            # Verify Vertex AI received audio directions
            assert len(captured_prompts) == 2
            assert "Dialogue: We move at dawn" in captured_prompts[0]
            assert "Sound effects: Gravel footsteps" in captured_prompts[0]
            assert "Background ambience: Soft rain on stone" in captured_prompts[0]

            # Batch download both clips as ZIP
            zip_res = c.post(
                "/api/videos/download-batch",
                json={
                    "items": [
                        {"job_id": job_ids[0], "output_index": 0},
                        {"job_id": job_ids[1], "output_index": 0},
                    ]
                },
            )
            assert zip_res.status_code == 200
            assert "application/zip" in zip_res.content_type
            with zipfile.ZipFile(io.BytesIO(zip_res.data)) as zf:
                names = zf.namelist()
                assert len(names) == 2
                for name in names:
                    assert name.endswith(".mp4")
                    assert zf.read(name) == fake_mp4


def test_user_profile_theme_preferences_and_usage_statistics(make_test_app):
    """Test authenticated user profile update, theme/default video preferences, and usage stats."""
    def _done_exec(app_config, job, on_progress):
        return []

    app = make_test_app(
        suffix="prefs_stats",
        GENERATION_COOLDOWN_SECONDS=0,
        veo_executor=_done_exec,
    )

    with app.test_client() as c:
        reg = c.post(
            "/api/auth/register",
            json={"name": "Initial Name", "email": "director@studio.ai", "password": "password123"},
        )
        assert reg.status_code == 201

        prof = c.patch("/api/auth/profile", json={"name": "Alex Rivera"})
        assert prof.status_code == 200
        assert prof.get_json()["user"]["name"] == "Alex Rivera"

        pref = c.put(
            "/api/settings/preferences",
            json={
                "theme": "midnight",
                "accent": "indigo-cyan",
                "reduced_motion": True,
                "default_model_key": "veo-3.1-fast",
                "default_duration_seconds": 6,
                "default_aspect_ratio": "9:16",
                "default_resolution": "720p",
                "default_generate_audio": False,
            },
        )
        assert pref.status_code == 200
        saved_prefs = pref.get_json()["preferences"]
        assert saved_prefs["theme"] == "midnight"
        assert saved_prefs["accent"] == "indigo-cyan"
        assert saved_prefs["reduced_motion"] is True
        assert saved_prefs["default_model_key"] == "veo-3.1-fast"
        assert saved_prefs["default_duration_seconds"] == 6
        assert saved_prefs["default_generate_audio"] is False

        # Trigger 1 generation and check stats
        g = c.post(
            "/api/generate",
            json={"mode": "text_to_video", "model_key": "veo-3.1-fast", "prompt": "Stats clip"},
        )
        assert g.status_code == 202
        time.sleep(0.15)

        settings_payload = c.get("/api/settings").get_json()
        assert settings_payload["preferences"]["theme"] == "midnight"
        stats = settings_payload["usage_stats"]
        assert stats["total_generations"] == 1
        assert stats["completed_generations"] == 1
        assert stats["by_model"]["veo-3.1-fast"] == 1
        assert stats["by_mode"]["text_to_video"] == 1

