from __future__ import annotations

import io
import json
import time
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import MagicMock, patch

from PIL import Image

from app.services import generation_service, job_status_service, storage_service


def _make_png_bytes() -> bytes:
    buf = io.BytesIO()
    Image.new("RGB", (64, 64), color=(80, 120, 240)).save(buf, format="PNG")
    return buf.getvalue()


def test_vertex_credentials_missing_returns_clear_error(make_test_app):
    """When Vertex AI project, GCS bucket, or GCP credentials are missing, return clear config error."""
    app = make_test_app(
        suffix="vertex_missing",
        USE_VERTEXAI=True,
        GOOGLE_CLOUD_PROJECT="",
        GCS_BUCKET_NAME="",
        GOOGLE_APPLICATION_CREDENTIALS="",
    )
    with patch("google.auth.default", side_effect=RuntimeError("No ADC")):
        with app.test_client() as c:
            res = c.post(
                "/api/generate",
                json={"mode": "text_to_video", "model_key": "veo-3.1-quality", "prompt": "Sunset ridge"},
            )
            assert res.status_code == 400
            body = res.get_json()
            assert body["code"] == "PROVIDER_NOT_CONFIGURED"
            assert "GOOGLE_CLOUD_PROJECT" in body["error"]
            assert "GCS_BUCKET_NAME" in body["error"]

            # Public settings MUST NOT expose raw credentials or private keys
            s_res = c.get("/api/settings").get_json()["settings"]
            assert s_res["provider_configured"] is False
            assert "google_application_credentials" not in s_res
            assert "gemini_api_key" not in s_res


def test_official_model_ids_and_vertex_modes_wired(make_test_app):
    """Verify official Vertex AI Veo 3.1 model IDs, GCS output URI, parameters, and job status polling."""
    app = make_test_app(
        suffix="vertex_models",
        USE_VERTEXAI=True,
        GOOGLE_CLOUD_PROJECT="test-gcp-project",
        GOOGLE_CLOUD_LOCATION="us-central1",
        GCS_BUCKET_NAME="test-veo-bucket",
        GCS_PREFIX="veostudio",
        GENERATION_COOLDOWN_SECONDS=0,
        POLL_INTERVAL_SECONDS=1,
    )

    fake_mp4 = b"\x00\x00\x00\x18ftypmp42\x00\x00\x00\x00mp42isom"
    captured_calls: list[dict] = []

    class FakeModels:
        def generate_videos(self, **kwargs):
            captured_calls.append(kwargs)
            return SimpleNamespace(name="projects/test/locations/us-central1/operations/op-123", done=False)

    class FakeOperations:
        def get(self, op):
            return SimpleNamespace(
                name=op.name,
                done=True,
                error=None,
                response=SimpleNamespace(
                    rai_media_filtered_count=0,
                    rai_media_filtered_reasons=None,
                    generated_videos=[
                        SimpleNamespace(
                            video=SimpleNamespace(
                                uri="gs://test-veo-bucket/veostudio/generations/job1/sample_0.mp4",
                                video_bytes=None,
                            )
                        )
                    ],
                ),
            )

    fake_client = SimpleNamespace(models=FakeModels(), operations=FakeOperations())

    def _fake_download_gcs(settings, gcs_uri, dest_path: Path):
        dest_path.parent.mkdir(parents=True, exist_ok=True)
        dest_path.write_bytes(fake_mp4)
        return dest_path

    with (
        patch.object(generation_service, "load_gcp_credentials", return_value=(MagicMock(), "test-gcp-project")),
        patch.object(generation_service, "build_genai_client", return_value=fake_client),
        patch.object(job_status_service, "download_gcs_to_path", side_effect=_fake_download_gcs),
        patch.object(job_status_service, "generate_signed_url", return_value="https://storage.googleapis.com/signed"),
    ):
        with app.test_client() as c:
            # Upload first frame, last frame, and reference asset
            png = _make_png_bytes()
            a1 = c.post(
                "/api/assets/upload-image",
                data={"file": (io.BytesIO(png), "first.png")},
                content_type="multipart/form-data",
            ).get_json()["asset"]
            a2 = c.post(
                "/api/assets/upload-image",
                data={"file": (io.BytesIO(png), "last.png")},
                content_type="multipart/form-data",
            ).get_json()["asset"]

            res = c.post(
                "/api/generate",
                json={
                    "mode": "first_and_last_frame_to_video",
                    "model_key": "veo-3.1-fast",
                    "prompt": "Smooth camera morph across misty forest",
                    "first_frame_asset_id": a1["id"],
                    "last_frame_asset_id": a2["id"],
                    "duration_seconds": 8,
                    "aspect_ratio": "16:9",
                    "resolution": "1080p",
                    "generate_audio": True,
                    "number_of_outputs": 1,
                    "negative_prompt": "blur, jitter",
                },
            )
            assert res.status_code == 202
            body = res.get_json()
            job_id = body["job_id"]
            assert body["status"] == "queued"

            # Poll /api/jobs/<job_id> until completed
            final_job = None
            for _ in range(40):
                poll = c.get(f"/api/jobs/{job_id}")
                assert poll.status_code == 200
                final_job = poll.get_json()["job"]
                if final_job["status"] in ("completed", "failed"):
                    break
                time.sleep(0.1)

            assert final_job is not None
            assert final_job["status"] == "completed"
            assert final_job["model_id"] == "veo-3.1-fast-generate-001"
            assert len(final_job["outputs"]) == 1
            out = final_job["outputs"][0]
            assert out["gcs_uri"].startswith("gs://test-veo-bucket/")
            assert out["video_url"] == f"/api/videos/{job_id}/file/0"
            assert out["signed_url"] == "https://storage.googleapis.com/signed"

            # Verify Vertex AI SDK received official model ID, output_gcs_uri, first/last frames, audio
            assert len(captured_calls) == 1
            call_kwargs = captured_calls[0]
            assert call_kwargs["model"] == "veo-3.1-fast-generate-001"
            assert call_kwargs["image"] is not None
            cfg = call_kwargs["config"]
            assert cfg.output_gcs_uri.startswith("gs://test-veo-bucket/veostudio/generations/")
            assert cfg.last_frame is not None
            assert cfg.generate_audio is True
            assert cfg.resolution == "1080p"

            # Verify playable stream endpoint returns MP4 bytes
            stream = c.get(out["video_url"])
            assert stream.status_code == 200
            assert stream.data == fake_mp4


def test_rejected_and_timed_out_generations_handled(make_test_app):
    """Safety-filtered (rejected) and timed-out Vertex AI operations record clear error codes & messages."""
    app_rej = make_test_app(
        suffix="vertex_rejected",
        USE_VERTEXAI=True,
        GOOGLE_CLOUD_PROJECT="test-proj",
        GCS_BUCKET_NAME="test-bucket",
        POLL_INTERVAL_SECONDS=1,
    )

    class RejectedOperations:
        def get(self, op):
            return SimpleNamespace(
                name="op-rej",
                done=True,
                error=None,
                response=SimpleNamespace(
                    rai_media_filtered_count=1,
                    rai_media_filtered_reasons=["Safety policy violation"],
                    generated_videos=[],
                ),
            )

    fake_rej_client = SimpleNamespace(
        models=SimpleNamespace(generate_videos=lambda **kw: SimpleNamespace(name="op-rej", done=False)),
        operations=RejectedOperations(),
    )

    with (
        patch.object(generation_service, "load_gcp_credentials", return_value=(MagicMock(), "test-proj")),
        patch.object(generation_service, "build_genai_client", return_value=fake_rej_client),
    ):
        with app_rej.test_client() as c:
            res = c.post(
                "/api/generate",
                json={"mode": "text_to_video", "model_key": "veo-3.1-quality", "prompt": "Blocked scene"},
            )
            assert res.status_code == 202
            job_id = res.get_json()["job_id"]

            final_job = None
            for _ in range(40):
                final_job = c.get(f"/api/jobs/{job_id}").get_json()["job"]
                if final_job["status"] == "failed":
                    break
                time.sleep(0.1)

            assert final_job["status"] == "failed"
            assert final_job["error_code"] == "REJECTED"
            assert "Safety policy violation" in final_job["error_message"]
            assert final_job["outputs"] == []

    # Timeout test
    app_timeout = make_test_app(
        suffix="vertex_timeout",
        USE_VERTEXAI=True,
        GOOGLE_CLOUD_PROJECT="test-proj",
        GCS_BUCKET_NAME="test-bucket",
        GENERATION_TIMEOUT_SECONDS=1,
        POLL_INTERVAL_SECONDS=1,
    )

    fake_hang_client = SimpleNamespace(
        models=SimpleNamespace(generate_videos=lambda **kw: SimpleNamespace(name="op-hang", done=False)),
        operations=SimpleNamespace(get=lambda op: SimpleNamespace(name="op-hang", done=False)),
    )

    with (
        patch.object(generation_service, "load_gcp_credentials", return_value=(MagicMock(), "test-proj")),
        patch.object(generation_service, "build_genai_client", return_value=fake_hang_client),
    ):
        with app_timeout.test_client() as c:
            res = c.post(
                "/api/generate",
                json={"mode": "text_to_video", "model_key": "veo-3.1-quality", "prompt": "Slow scene"},
            )
            assert res.status_code == 202
            job_id = res.get_json()["job_id"]

            final_job = None
            for _ in range(40):
                final_job = c.get(f"/api/jobs/{job_id}").get_json()["job"]
                if final_job["status"] == "failed":
                    break
                time.sleep(0.15)

            assert final_job["status"] == "failed"
            assert final_job["error_code"] == "TIMED_OUT"
            assert "timed out" in final_job["error_message"].lower()


def test_reference_images_and_video_extension_payloads(make_test_app):
    """Verify reference_images and video extension pass official SDK parameters and GCS URIs."""
    app = make_test_app(
        suffix="vertex_refs_ext",
        USE_VERTEXAI=True,
        GOOGLE_CLOUD_PROJECT="test-proj",
        GCS_BUCKET_NAME="test-bucket",
        GENERATION_COOLDOWN_SECONDS=0,
        POLL_INTERVAL_SECONDS=1,
    )
    fake_mp4 = b"\x00\x00\x00\x18ftypmp42\x00\x00\x00\x00mp42isom"
    captured: list[dict] = []

    class FakeModels:
        def generate_videos(self, **kwargs):
            captured.append(kwargs)
            return SimpleNamespace(name="op-ref", done=True, error=None, response=SimpleNamespace(
                rai_media_filtered_count=0,
                rai_media_filtered_reasons=None,
                generated_videos=[
                    SimpleNamespace(video=SimpleNamespace(uri="gs://test-bucket/veostudio/generations/out.mp4", video_bytes=None))
                ],
            ))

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
            png = _make_png_bytes()
            ref = c.post(
                "/api/assets/upload-image",
                data={"file": (io.BytesIO(png), "ref.png")},
                content_type="multipart/form-data",
            ).get_json()["asset"]

            res_ing = c.post(
                "/api/generate",
                json={
                    "mode": "ingredients_to_video",
                    "model_key": "veo-3.1-quality",
                    "prompt": "Character enters sunlit atrium",
                    "reference_asset_ids": [{"asset_id": ref["id"], "reference_type": "asset"}],
                    "duration_seconds": 8,
                    "aspect_ratio": "16:9",
                    "resolution": "720p",
                },
            )
            assert res_ing.status_code == 202
            job1_id = res_ing.get_json()["job_id"]

            for _ in range(30):
                st = c.get(f"/api/jobs/{job1_id}").get_json()["job"]
                if st["status"] == "completed":
                    break
                time.sleep(0.05)

            assert captured[0]["model"] == "veo-3.1-generate-001"
            assert len(captured[0]["config"].reference_images) == 1

            # Now extend that completed GCS-backed generation
            res_ext = c.post(
                "/api/generate",
                json={
                    "mode": "video_extension",
                    "model_key": "veo-3.1-fast",
                    "prompt": "Continue camera push onto terrace",
                    "source_generation_id": job1_id,
                    "source_video_output_index": 0,
                    "duration_seconds": 8,
                    "resolution": "720p",
                },
            )
            assert res_ext.status_code == 202
            job2_id = res_ext.get_json()["job_id"]
            for _ in range(30):
                st2 = c.get(f"/api/jobs/{job2_id}").get_json()["job"]
                if st2["status"] == "completed":
                    break
                time.sleep(0.05)

            assert captured[1]["model"] == "veo-3.1-fast-generate-001"
            assert captured[1]["video"] is not None
            assert captured[1]["video"].uri.startswith("gs://test-bucket/")

