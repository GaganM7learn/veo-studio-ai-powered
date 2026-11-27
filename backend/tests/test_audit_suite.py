from __future__ import annotations

import io
import math
import struct
import subprocess
import time
import wave
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import MagicMock, patch

from PIL import Image

from app.services import generation_service, job_status_service
from app.services.media import get_ffmpeg_executable


def _make_png(color=(20, 140, 220)) -> bytes:
    buf = io.BytesIO()
    Image.new("RGB", (64, 64), color=color).save(buf, format="PNG")
    return buf.getvalue()


def _make_mp4(tmp_path: Path, name: str = "sample.mp4", dur: float = 1.5) -> bytes:
    ffmpeg = get_ffmpeg_executable()
    assert ffmpeg is not None
    out = tmp_path / name
    subprocess.run(
        [
            ffmpeg,
            "-y",
            "-f",
            "lavfi",
            "-i",
            f"color=c=indigo:s=320x180:d={dur}",
            "-f",
            "lavfi",
            "-i",
            f"sine=frequency=440:duration={dur}",
            "-c:v",
            "libx264",
            "-pix_fmt",
            "yuv420p",
            "-c:a",
            "aac",
            str(out),
        ],
        capture_output=True,
        check=True,
    )
    return out.read_bytes()


def _make_wav(dur: float = 1.0) -> bytes:
    rate = 16000
    buf = io.BytesIO()
    with wave.open(buf, "wb") as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)
        wf.setframerate(rate)
        data = bytearray()
        for i in range(int(rate * dur)):
            data.extend(struct.pack("<h", int(7000 * math.sin(2 * math.pi * 330 * i / rate))))
        wf.writeframes(bytes(data))
    return buf.getvalue()


def test_auth_lifecycle_and_bearer_isolation(make_test_app):
    """Verify register, duplicate 409, login, wrong password 401, profile update, logout, and Bearer auth."""
    app = make_test_app(suffix="audit_auth")
    with app.test_client() as c:
        me0 = c.get("/api/auth/me")
        assert me0.status_code == 200
        assert me0.get_json()["authenticated"] is False

        # Unauthenticated profile edit rejected 401
        assert c.patch("/api/auth/profile", json={"name": "Guest"}).status_code == 401

        # Register user
        reg = c.post(
            "/api/auth/register",
            json={"name": "Director One", "email": "audit@studio.ai", "password": "password123"},
        )
        assert reg.status_code == 201
        token = reg.get_json()["token"]

        # Duplicate registration -> 409
        dup = c.post(
            "/api/auth/register",
            json={"name": "Director Duplicate", "email": "audit@studio.ai", "password": "password123"},
        )
        assert dup.status_code == 409

        # Bad password -> 401
        bad_login = c.post("/api/auth/login", json={"email": "audit@studio.ai", "password": "wrongpass"})
        assert bad_login.status_code == 401

        # Profile patch via cookie works
        prof = c.patch("/api/auth/profile", json={"name": "Alex Rivera"})
        assert prof.status_code == 200
        assert prof.get_json()["user"]["name"] == "Alex Rivera"

        # Logout clears cookie; Bearer header still authenticates
        out = c.post("/api/auth/logout")
        assert out.status_code == 200
        assert c.get("/api/auth/me").get_json()["authenticated"] is False
        bearer_me = c.get("/api/auth/me", headers={"Authorization": f"Bearer {token}"})
        assert bearer_me.status_code == 200
        assert bearer_me.get_json()["authenticated"] is True
        assert bearer_me.get_json()["user"]["name"] == "Alex Rivera"


def test_file_validation_and_malformed_inputs(make_test_app, tmp_path):
    """Verify strict file format/magic-byte validation and graceful 400 error handling on malformed inputs."""
    app = make_test_app(suffix="audit_files")
    real_mp4 = _make_mp4(tmp_path)
    real_wav = _make_wav()

    with app.test_client() as c:
        # Image validation: fake PNG bytes rejected, unsupported extension rejected, real PNG accepted
        assert (
            c.post(
                "/api/assets/upload-image",
                data={"file": (io.BytesIO(b"not an image"), "fake.png")},
                content_type="multipart/form-data",
            ).status_code
            == 400
        )
        assert (
            c.post(
                "/api/assets/upload-image",
                data={"file": (io.BytesIO(b"<svg/>"), "vector.svg")},
                content_type="multipart/form-data",
            ).status_code
            == 400
        )
        ok_img = c.post(
            "/api/assets/upload-image",
            data={"file": (io.BytesIO(_make_png()), "valid.png")},
            content_type="multipart/form-data",
        )
        assert ok_img.status_code == 201
        assert ok_img.get_json()["asset"]["thumbnail_url"] is not None

        # Video validation: spoofed .mp4 rejected, real MP4 accepted with Range header
        assert (
            c.post(
                "/api/assets/upload-video",
                data={"file": (io.BytesIO(b"plain text bytes"), "fake.mp4")},
                content_type="multipart/form-data",
            ).status_code
            == 400
        )
        ok_vid = c.post(
            "/api/assets/upload-video",
            data={"file": (io.BytesIO(real_mp4), "real.mp4")},
            content_type="multipart/form-data",
        )
        assert ok_vid.status_code == 201
        vid_asset = ok_vid.get_json()["asset"]
        range_resp = c.get(vid_asset["file_url"], headers={"Range": "bytes=0-127"})
        assert range_resp.status_code in (200, 206)

        # Audio validation: garbage .wav rejected, real WAV accepted
        assert (
            c.post(
                "/api/assets/upload-audio",
                data={"file": (io.BytesIO(b"bad audio data"), "fake.wav")},
                content_type="multipart/form-data",
            ).status_code
            == 400
        )
        ok_aud = c.post(
            "/api/assets/upload-audio",
            data={"file": (io.BytesIO(real_wav), "real.wav")},
            content_type="multipart/form-data",
        )
        assert ok_aud.status_code == 201

        # Malformed query/JSON inputs return 400/200 cleanly, never 500
        assert c.get("/api/videos?limit=notanint").status_code == 200
        assert c.post("/api/generate", json=["invalid"]).status_code == 400
        assert c.post("/api/editor/export", json={"clips": [{"source_type": "asset", "source_id": vid_asset["id"], "trim_start": "bad"}]}).status_code == 400
        assert c.put("/api/settings/preferences", json={"default_duration_seconds": "bad"}).status_code == 400
        assert c.post("/api/videos/download-batch", json={"items": []}).status_code == 400
        assert c.get("/api/jobs/nonexistent_job").status_code == 404


def test_google_cloud_connection_and_video_range_download(make_test_app, tmp_path):
    """Verify Google Cloud connection failure/success checks, settings partial update, video streaming & download."""
    app = make_test_app(
        suffix="audit_gcp_dl",
        USE_VERTEXAI=True,
        GOOGLE_CLOUD_PROJECT="proj-audit",
        GCS_BUCKET_NAME="bucket-audit",
        GENERATION_COOLDOWN_SECONDS=0,
        POLL_INTERVAL_SECONDS=1,
        CORS_ORIGINS=["http://localhost:5173", "http://127.0.0.1:5173"],
    )
    real_mp4 = _make_mp4(tmp_path, "veo_out.mp4", dur=1.2)

    # Test partial PUT /api/settings preserving existing model IDs and CORS list Origin header handling
    with app.test_client() as c:
        partial_put = c.put(
            "/api/settings",
            headers={"Origin": "http://localhost:5173"},
            json={
                "use_vertexai": True,
                "google_cloud_project": "proj-audit",
                "gcs_bucket_name": "bucket-audit",
            },
        )
        assert partial_put.status_code == 200
        assert partial_put.headers.get("Access-Control-Allow-Origin") == "http://localhost:5173"

        # Without credentials, test-connection returns 400 connected=False
        with patch("google.auth.default", side_effect=RuntimeError("No ADC")):
            fail_conn = c.post("/api/settings/test-connection", json={})
            assert fail_conn.status_code == 400
            assert fail_conn.get_json()["connected"] is False

        # With valid mocked GCP + GCS client, test-connection succeeds
        fake_client = SimpleNamespace(
            models=SimpleNamespace(list=lambda config=None: [SimpleNamespace(name="publishers/google/models/veo-3.1-generate-001")])
        )
        with (
            patch.object(generation_service, "load_gcp_credentials", return_value=(MagicMock(), "proj-audit")),
            patch.object(generation_service, "build_genai_client", return_value=fake_client),
            patch.object(generation_service, "verify_gcs_bucket", return_value={"bucket": "bucket-audit", "accessible": True}),
        ):
            ok_conn = c.post("/api/settings/test-connection", json={})
            assert ok_conn.status_code == 200
            assert ok_conn.get_json()["connected"] is True
            assert ok_conn.get_json()["gcs"]["accessible"] is True

        # Generate real MP4 clip through pipeline, stream byte-range (206), and download MP4 attachment
        def _real_mp4_gcs(settings, gcs_uri, dest_path: Path):
            dest_path.parent.mkdir(parents=True, exist_ok=True)
            dest_path.write_bytes(real_mp4)
            return dest_path

        fake_veo_client = SimpleNamespace(
            models=SimpleNamespace(
                generate_videos=lambda **kw: SimpleNamespace(
                    name="op-audit",
                    done=True,
                    error=None,
                    response=SimpleNamespace(
                        rai_media_filtered_count=0,
                        rai_media_filtered_reasons=None,
                        generated_videos=[
                            SimpleNamespace(video=SimpleNamespace(uri="gs://bucket-audit/veostudio/out.mp4", video_bytes=None))
                        ],
                    ),
                )
            ),
            operations=SimpleNamespace(),
        )
        with (
            patch.object(generation_service, "load_gcp_credentials", return_value=(MagicMock(), "proj-audit")),
            patch.object(generation_service, "build_genai_client", return_value=fake_veo_client),
            patch.object(job_status_service, "download_gcs_to_path", side_effect=_real_mp4_gcs),
            patch.object(job_status_service, "generate_signed_url", return_value=None),
        ):
            gen = c.post(
                "/api/generate",
                json={"mode": "text_to_video", "model_key": "veo-3.1-quality", "prompt": "Audit drone sunrise"},
            )
            assert gen.status_code == 202
            job_id = gen.get_json()["job_id"]
            for _ in range(30):
                job = c.get(f"/api/jobs/{job_id}").get_json()["job"]
                if job["status"] == "completed":
                    break
                time.sleep(0.05)

            assert job["status"] == "completed"
            out = job["outputs"][0]

            partial = c.get(out["video_url"], headers={"Range": "bytes=0-255"})
            assert partial.status_code == 206
            assert partial.headers["Content-Range"].startswith("bytes 0-255/")

            dl = c.get(out["download_url"])
            assert dl.status_code == 200
            assert "attachment" in dl.headers.get("Content-Disposition", "")
            assert dl.data == real_mp4

            # Thumbnail generated and servable
            assert out["thumbnail_url"] is not None
            thumb = c.get(out["thumbnail_url"])
            assert thumb.status_code == 200
            assert thumb.mimetype == "image/jpeg"

