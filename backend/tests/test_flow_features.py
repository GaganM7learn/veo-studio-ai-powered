from __future__ import annotations

import io
import math
import struct
import subprocess
import time
import wave
from pathlib import Path

from PIL import Image

from app.services.media import get_ffmpeg_executable, probe_media_info


def _make_png_bytes(color=(90, 60, 220)) -> bytes:
    buf = io.BytesIO()
    Image.new("RGB", (64, 64), color=color).save(buf, format="PNG")
    return buf.getvalue()


def _make_wav_bytes(duration_sec: float = 2.0) -> bytes:
    sample_rate = 16000
    num_samples = int(sample_rate * duration_sec)
    buf = io.BytesIO()
    with wave.open(buf, "wb") as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)
        wf.setframerate(sample_rate)
        frames = bytearray()
        for i in range(num_samples):
            val = int(8000 * math.sin(2 * math.pi * 440.0 * i / sample_rate))
            frames.extend(struct.pack("<h", val))
        wf.writeframes(bytes(frames))
    return buf.getvalue()


def _make_real_mp4_bytes(tmp_path: Path, name: str, color: str = "violet", dur: float = 2.0) -> bytes:
    ffmpeg = get_ffmpeg_executable()
    assert ffmpeg is not None
    out = tmp_path / name
    proc = subprocess.run(
        [
            ffmpeg,
            "-y",
            "-f",
            "lavfi",
            "-i",
            f"color=c={color}:s=320x180:d={dur}",
            "-f",
            "lavfi",
            "-i",
            f"sine=frequency=520:duration={dur}",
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
    _ = proc
    return out.read_bytes()


def test_character_consistency_and_scene_builder_flow(make_test_app):
    """Test Character profile CRUD (up to 3 refs), Scene Builder ordering, and character-linked generation."""
    captured_jobs: list[dict] = []

    def _capture_executor(app_config, job, on_progress):
        captured_jobs.append(job)
        return []

    app = make_test_app(
        suffix="flow_chars_scenes",
        GENERATION_COOLDOWN_SECONDS=30,
        veo_executor=_capture_executor,
    )

    with app.test_client() as c:
        # Upload 4 images
        img_ids = []
        for idx in range(4):
            up = c.post(
                "/api/assets/upload-image",
                data={"file": (io.BytesIO(_make_png_bytes((idx * 50, 80, 200))), f"ref{idx}.png")},
                content_type="multipart/form-data",
            )
            assert up.status_code == 201
            img_ids.append(up.get_json()["asset"]["id"])

        # Reject >3 references on a character
        bad_char = c.post(
            "/api/characters",
            json={"name": "TooMany", "reference_asset_ids": img_ids},
        )
        assert bad_char.status_code == 400

        # Create character with 2 reference images
        ch_res = c.post(
            "/api/characters",
            json={
                "name": "Aria Vance",
                "description": "Silver jacket, neon visor",
                "style_notes": "Anamorphic 35mm",
                "reference_asset_ids": img_ids[:2],
            },
        )
        assert ch_res.status_code == 201
        char = ch_res.get_json()["character"]
        assert len(char["reference_assets"]) == 2

        # Create project & 2 scenes
        proj = c.post("/api/projects", json={"name": "Neon Odyssey"}).get_json()["project"]
        s1 = c.post(
            f"/api/projects/{proj['id']}/scenes",
            json={"title": "Arrival", "prompt": "Walks onto wet helipad", "character_ids": [char["id"]]},
        ).get_json()["scene"]
        s2 = c.post(
            f"/api/projects/{proj['id']}/scenes",
            json={"title": "Takeoff", "prompt": "Looks toward orbital spire", "camera_preset": "Dolly in"},
        ).get_json()["scene"]

        # Reorder scenes (s2 before s1)
        reordered = c.post(
            f"/api/projects/{proj['id']}/scenes/reorder",
            json={"scene_ids": [s2["id"], s1["id"]]},
        ).get_json()["scenes"]
        assert [s["id"] for s in reordered] == [s2["id"], s1["id"]]

        # Generate scene 1 with assigned character -> sends Ingredients mode + character description
        gen1 = c.post(f"/api/projects/{proj['id']}/scenes/{s1['id']}/generate")
        assert gen1.status_code == 202
        body1 = gen1.get_json()
        assert body1["scene"]["generation_id"] == body1["job_id"]

        # Wait briefly for executor to record job
        time.sleep(0.1)
        assert len(captured_jobs) == 1
        assert captured_jobs[0]["mode"] == "ingredients_to_video"
        assert "Aria Vance" in captured_jobs[0]["prompt"]
        assert len(captured_jobs[0]["input_assets"]["reference_assets"]) == 2

        # Immediate generation of scene 2 MUST obey 30s cooldown (429)
        gen2 = c.post(f"/api/projects/{proj['id']}/scenes/{s2['id']}/generate")
        assert gen2.status_code == 429
        assert gen2.get_json()["code"] == "COOLDOWN_ACTIVE"


def test_ffmpeg_video_editor_trim_stitch_and_audio_mix(make_test_app, tmp_path):
    """Test real FFmpeg local trimming, multi-clip stitching, audio track mixing, and MP4 export."""
    app = make_test_app(suffix="ffmpeg_editor")

    clip1_bytes = _make_real_mp4_bytes(tmp_path, "c1.mp4", color="purple", dur=2.0)
    clip2_bytes = _make_real_mp4_bytes(tmp_path, "c2.mp4", color="blue", dur=2.0)
    wav_bytes = _make_wav_bytes(duration_sec=3.0)

    with app.test_client() as c:
        caps = c.get("/api/editor/capabilities").get_json()
        assert caps["ffmpeg_available"] is True
        assert "ai_object_removal" in caps["unsupported_features"]
        assert "mp4_stitch_and_export" in caps["supported_features"]

        a1 = c.post(
            "/api/assets/upload-video",
            data={"file": (io.BytesIO(clip1_bytes), "clip1.mp4")},
            content_type="multipart/form-data",
        ).get_json()["asset"]
        a2 = c.post(
            "/api/assets/upload-video",
            data={"file": (io.BytesIO(clip2_bytes), "clip2.mp4")},
            content_type="multipart/form-data",
        ).get_json()["asset"]
        aud = c.post(
            "/api/assets/upload-audio",
            data={"file": (io.BytesIO(wav_bytes), "score.wav")},
            content_type="multipart/form-data",
        ).get_json()["asset"]

        exp = c.post(
            "/api/editor/export",
            json={
                "title": "Stitched Flow Cut",
                "resolution_preset": "720p_landscape",
                "fps": 24,
                "clips": [
                    {
                        "source_type": "asset",
                        "source_id": a1["id"],
                        "trim_start": 0.2,
                        "trim_end": 1.2,
                        "volume": 0.8,
                        "mute_audio": False,
                    },
                    {
                        "source_type": "asset",
                        "source_id": a2["id"],
                        "trim_start": 0.5,
                        "trim_end": 1.5,
                        "volume": 1.0,
                        "mute_audio": True,
                    },
                ],
                "audio_track": {
                    "asset_id": aud["id"],
                    "start_offset": 0.0,
                    "volume": 0.7,
                    "replace_original": False,
                },
            },
        )
        assert exp.status_code == 201, exp.get_json()
        export_item = exp.get_json()["export"]
        assert export_item["clip_count"] == 2
        assert export_item["has_custom_audio"] is True
        assert export_item["width"] == 1280
        assert export_item["height"] == 720
        assert 1.6 <= float(export_item["duration_seconds"]) <= 2.4

        # Stream & download rendered MP4
        stream_res = c.get(export_item["video_url"])
        assert stream_res.status_code == 200
        assert len(stream_res.data) > 1000

        dl_res = c.get(export_item["download_url"])
        assert dl_res.status_code == 200

        # Probe exported MP4 file to ensure valid video + audio streams
        exported_path = Path(app.config["VIDEOS_DIR"]) / export_item["filename"]
        probe = probe_media_info(exported_path)
        assert probe["has_video"] is True
        assert probe["has_audio"] is True


def test_custom_prompt_templates_crud(make_test_app):
    """Test creating, listing, and deleting reusable custom prompt templates."""
    app = make_test_app(suffix="prompt_tpls")
    with app.test_client() as c:
        created = c.post(
            "/api/prompt-templates",
            json={
                "title": "Cyber Noir Rain",
                "category": "Sci-fi",
                "aspect_ratio": "16:9",
                "camera_preset": "Tracking shot",
                "prompt": "Neon rain slick alley tracking shot",
                "negative_prompt": "blur",
            },
        )
        assert created.status_code == 201
        tpl_id = created.get_json()["template"]["id"]

        listed = c.get("/api/prompt-templates").get_json()["templates"]
        assert any(t["id"] == tpl_id for t in listed)

        deleted = c.delete(f"/api/prompt-templates/{tpl_id}")
        assert deleted.status_code == 200

