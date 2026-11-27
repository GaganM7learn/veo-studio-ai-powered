from __future__ import annotations

from dataclasses import dataclass
from typing import Any

MODELS = {
    "veo-3.1-quality": {
        "key": "veo-3.1-quality",
        "label": "Veo 3.1 Quality",
        "badge": "Flagship Fidelity",
        "description": "Maximum cinematic detail, complex motion physics, rich native audio, and full control fidelity.",
    },
    "veo-3.1-fast": {
        "key": "veo-3.1-fast",
        "label": "Veo 3.1 Fast",
        "badge": "Low Latency",
        "description": "High-speed iteration and rapid pre-visualization with Veo 3.1 native audio and crisp framing.",
    },
}

MODES = [
    {
        "key": "text_to_video",
        "label": "Text to Video",
        "short_label": "Text to Video",
        "description": "Generate cinematic video and synchronized audio directly from a text prompt.",
    },
    {
        "key": "image_to_video",
        "label": "Image to Video",
        "short_label": "Image to Video",
        "description": "Bring a still image to life with camera movement, physics, and ambient audio.",
    },
    {
        "key": "first_frame_to_video",
        "label": "First Frame to Video",
        "short_label": "First Frame",
        "description": "Lock frame 0 to an exact starting frame image and direct the action forward.",
    },
    {
        "key": "first_and_last_frame_to_video",
        "label": "First and Last Frame to Video",
        "short_label": "First & Last Frame",
        "description": "Bridge a starting frame and ending frame with smooth AI keyframe interpolation.",
    },
    {
        "key": "ingredients_to_video",
        "label": "Ingredients to Video",
        "short_label": "Ingredients",
        "description": "Provide up to 3 reference images (characters, objects, style) for shot consistency.",
    },
    {
        "key": "video_extension",
        "label": "Video Extension",
        "short_label": "Extend Video",
        "description": "Seamlessly extend an existing Veo clip or uploaded video forward in time.",
    },
    {
        "key": "video_editing",
        "label": "Video Editing",
        "short_label": "Edit Video",
        "description": "Inpaint, remove objects, insert elements, or outpaint an existing video with an optional mask.",
    },
]

EDIT_OPERATIONS = [
    {"key": "REMOVE", "label": "Remove Tracked Object", "requires_mask": True},
    {"key": "REMOVE_STATIC", "label": "Remove Static Element", "requires_mask": True},
    {"key": "INSERT", "label": "Insert / Replace Region", "requires_mask": True},
    {"key": "OUTPAINT", "label": "Outpaint / Reframe Canvas", "requires_mask": False},
]


@dataclass(frozen=True)
class CapabilitySpec:
    durations: list[int]
    aspect_ratios: list[str]
    resolutions: list[str]
    supports_audio: bool
    max_outputs: int
    supports_negative_prompt: bool
    supports_seed: bool
    duration_note: str | None = None
    resolution_duration_rules: dict[str, list[int]] | None = None
    notes: list[str] | None = None

    def to_dict(self) -> dict[str, Any]:
        return {
            "durations": self.durations,
            "aspect_ratios": self.aspect_ratios,
            "resolutions": self.resolutions,
            "supports_audio": self.supports_audio,
            "max_outputs": self.max_outputs,
            "supports_negative_prompt": self.supports_negative_prompt,
            "supports_seed": self.supports_seed,
            "duration_note": self.duration_note,
            "resolution_duration_rules": self.resolution_duration_rules or {},
            "notes": self.notes or [],
        }


# Truthful Veo 3.1 capability matrix by (model_key, mode)
CAPABILITY_MATRIX: dict[tuple[str, str], CapabilitySpec] = {
    # Text to Video
    ("veo-3.1-quality", "text_to_video"): CapabilitySpec(
        durations=[4, 6, 8],
        aspect_ratios=["16:9", "9:16"],
        resolutions=["720p", "1080p"],
        supports_audio=True,
        max_outputs=4,
        supports_negative_prompt=True,
        supports_seed=True,
        resolution_duration_rules={"1080p": [8]},
        notes=["1080p high-definition rendering uses an 8-second duration in Veo 3.1."],
    ),
    ("veo-3.1-fast", "text_to_video"): CapabilitySpec(
        durations=[4, 6, 8],
        aspect_ratios=["16:9", "9:16"],
        resolutions=["720p", "1080p"],
        supports_audio=True,
        max_outputs=4,
        supports_negative_prompt=True,
        supports_seed=True,
        resolution_duration_rules={"1080p": [8]},
        notes=["1080p rendering uses an 8-second duration in Veo 3.1 Fast."],
    ),
    # Image to Video
    ("veo-3.1-quality", "image_to_video"): CapabilitySpec(
        durations=[4, 6, 8],
        aspect_ratios=["16:9", "9:16"],
        resolutions=["720p", "1080p"],
        supports_audio=True,
        max_outputs=4,
        supports_negative_prompt=True,
        supports_seed=True,
        resolution_duration_rules={"1080p": [8]},
        notes=["1080p rendering requires an 8-second duration."],
    ),
    ("veo-3.1-fast", "image_to_video"): CapabilitySpec(
        durations=[4, 6, 8],
        aspect_ratios=["16:9", "9:16"],
        resolutions=["720p", "1080p"],
        supports_audio=True,
        max_outputs=4,
        supports_negative_prompt=True,
        supports_seed=True,
        resolution_duration_rules={"1080p": [8]},
        notes=["1080p rendering requires an 8-second duration."],
    ),
    # First Frame to Video
    ("veo-3.1-quality", "first_frame_to_video"): CapabilitySpec(
        durations=[4, 6, 8],
        aspect_ratios=["16:9", "9:16"],
        resolutions=["720p", "1080p"],
        supports_audio=True,
        max_outputs=4,
        supports_negative_prompt=True,
        supports_seed=True,
        resolution_duration_rules={"1080p": [8]},
        notes=["1080p rendering requires an 8-second duration."],
    ),
    ("veo-3.1-fast", "first_frame_to_video"): CapabilitySpec(
        durations=[4, 6, 8],
        aspect_ratios=["16:9", "9:16"],
        resolutions=["720p", "1080p"],
        supports_audio=True,
        max_outputs=4,
        supports_negative_prompt=True,
        supports_seed=True,
        resolution_duration_rules={"1080p": [8]},
        notes=["1080p rendering requires an 8-second duration."],
    ),
    # First and Last Frame to Video
    ("veo-3.1-quality", "first_and_last_frame_to_video"): CapabilitySpec(
        durations=[8],
        aspect_ratios=["16:9", "9:16"],
        resolutions=["720p", "1080p"],
        supports_audio=True,
        max_outputs=4,
        supports_negative_prompt=True,
        supports_seed=True,
        duration_note="Keyframe interpolation locks clip duration to 8s.",
        notes=["First & Last Frame transitions use 8s duration."],
    ),
    ("veo-3.1-fast", "first_and_last_frame_to_video"): CapabilitySpec(
        durations=[8],
        aspect_ratios=["16:9", "9:16"],
        resolutions=["720p", "1080p"],
        supports_audio=True,
        max_outputs=4,
        supports_negative_prompt=True,
        supports_seed=False,
        duration_note="Keyframe interpolation locks clip duration to 8s.",
        notes=["Veo 3.1 Fast keyframe interpolation omits manual seed control."],
    ),
    # Ingredients to Video
    ("veo-3.1-quality", "ingredients_to_video"): CapabilitySpec(
        durations=[8],
        aspect_ratios=["16:9", "9:16"],
        resolutions=["720p", "1080p"],
        supports_audio=True,
        max_outputs=4,
        supports_negative_prompt=True,
        supports_seed=False,
        duration_note="Ingredients-to-video requires an 8s clip length.",
        notes=["Supports up to 3 reference images (assets or style). Deterministic seed is not supported."],
    ),
    ("veo-3.1-fast", "ingredients_to_video"): CapabilitySpec(
        durations=[8],
        aspect_ratios=["16:9", "9:16"],
        resolutions=["720p"],
        supports_audio=True,
        max_outputs=4,
        supports_negative_prompt=True,
        supports_seed=False,
        duration_note="Ingredients-to-video requires an 8s clip length.",
        notes=["Veo 3.1 Fast supports 720p output for Ingredients-to-video. Switch to Quality for 1080p."],
    ),
    # Video Extension
    ("veo-3.1-quality", "video_extension"): CapabilitySpec(
        durations=[8],
        aspect_ratios=[],
        resolutions=["720p"],
        supports_audio=True,
        max_outputs=4,
        supports_negative_prompt=True,
        supports_seed=False,
        duration_note="Extension appends an 8s continuation hop at 720p.",
        notes=["Aspect ratio automatically matches the source video. Native audio continuation supported."],
    ),
    ("veo-3.1-fast", "video_extension"): CapabilitySpec(
        durations=[8],
        aspect_ratios=[],
        resolutions=["720p"],
        supports_audio=True,
        max_outputs=2,
        supports_negative_prompt=True,
        supports_seed=False,
        duration_note="Extension appends an 8s continuation hop at 720p.",
        notes=["Aspect ratio automatically matches the source video. Veo 3.1 Fast allows up to 2 outputs per extension."],
    ),
    # Video Editing
    ("veo-3.1-quality", "video_editing"): CapabilitySpec(
        durations=[],
        aspect_ratios=["16:9", "9:16"],
        resolutions=["720p", "1080p"],
        supports_audio=False,
        max_outputs=4,
        supports_negative_prompt=True,
        supports_seed=False,
        notes=[
            "Duration matches the source video. Native audio synthesis and seed are unavailable in Video Editing mode.",
            "Aspect ratio selector applies to Outpaint; inpaint modes inherit source framing.",
        ],
    ),
    ("veo-3.1-fast", "video_editing"): CapabilitySpec(
        durations=[],
        aspect_ratios=["16:9", "9:16"],
        resolutions=["720p"],
        supports_audio=False,
        max_outputs=2,
        supports_negative_prompt=True,
        supports_seed=False,
        notes=[
            "Duration matches the source video. Veo 3.1 Fast editing supports 720p and up to 2 outputs.",
            "Native audio synthesis and seed are unavailable in Video Editing mode.",
        ],
    ),
}


def get_capability(model_key: str, mode: str, max_outputs_cap: int = 4) -> CapabilitySpec:
    spec = CAPABILITY_MATRIX.get((model_key, mode))
    if spec is None:
        raise ValueError(f"Unsupported model/mode combination: {model_key} / {mode}")
    effective_max = min(spec.max_outputs, max_outputs_cap)
    return CapabilitySpec(
        durations=spec.durations,
        aspect_ratios=spec.aspect_ratios,
        resolutions=spec.resolutions,
        supports_audio=spec.supports_audio,
        max_outputs=effective_max,
        supports_negative_prompt=spec.supports_negative_prompt,
        supports_seed=spec.supports_seed,
        duration_note=spec.duration_note,
        resolution_duration_rules=spec.resolution_duration_rules,
        notes=spec.notes,
    )


def get_full_capabilities_payload(max_outputs_cap: int = 4) -> dict[str, Any]:
    matrix: dict[str, dict[str, Any]] = {}
    for (model_key, mode), _ in CAPABILITY_MATRIX.items():
        matrix.setdefault(model_key, {})[mode] = get_capability(model_key, mode, max_outputs_cap).to_dict()
    return {
        "models": list(MODELS.values()),
        "modes": MODES,
        "edit_operations": EDIT_OPERATIONS,
        "matrix": matrix,
        "max_outputs_per_request": max_outputs_cap,
    }


def validate_generation_payload(
    payload: dict[str, Any],
    max_outputs_cap: int = 4,
) -> tuple[dict[str, Any], dict[str, str]]:
    if not isinstance(payload, dict):
        return {}, {"payload": "Request body must be a JSON object."}

    errors: dict[str, str] = {}

    mode = str(payload.get("mode", "text_to_video")).strip()
    model_key = str(payload.get("model_key", "veo-3.1-quality")).strip()

    valid_modes = {m["key"] for m in MODES}
    if mode not in valid_modes:
        errors["mode"] = f"Invalid generation mode '{mode}'."
    if model_key not in MODELS:
        errors["model_key"] = f"Invalid model '{model_key}'."

    if errors:
        return {}, errors

    spec = get_capability(model_key, mode, max_outputs_cap)

    prompt = str(payload.get("prompt", "")).strip()
    if not prompt:
        errors["prompt"] = "Please enter a prompt describing the video scene."
    elif len(prompt) < 3:
        errors["prompt"] = "Prompt must be at least 3 characters."
    elif len(prompt) > 2000:
        errors["prompt"] = "Prompt must not exceed 2,000 characters."

    negative_prompt = str(payload.get("negative_prompt", "") or "").strip()
    if negative_prompt and not spec.supports_negative_prompt:
        errors["negative_prompt"] = "Negative prompt is not supported for this model and mode."
    elif len(negative_prompt) > 1000:
        errors["negative_prompt"] = "Negative prompt must not exceed 1,000 characters."

    # Number of outputs (strictly 1..max_outputs_cap, max 4)
    raw_outputs = payload.get("number_of_outputs", 1)
    try:
        number_of_outputs = int(raw_outputs)
    except (TypeError, ValueError):
        errors["number_of_outputs"] = "Number of outputs must be an integer."
        number_of_outputs = 1
    else:
        if number_of_outputs < 1 or number_of_outputs > max_outputs_cap:
            errors["number_of_outputs"] = f"Maximum {max_outputs_cap} output videos per request."
        elif number_of_outputs > spec.max_outputs:
            errors["number_of_outputs"] = (
                f"{MODELS[model_key]['label']} supports at most {spec.max_outputs} outputs in this mode."
            )

    # Resolution
    resolution: str | None = None
    if spec.resolutions:
        resolution = str(payload.get("resolution") or spec.resolutions[0]).strip()
        if resolution not in spec.resolutions:
            errors["resolution"] = f"Resolution '{resolution}' is not supported. Choose from {', '.join(spec.resolutions)}."

    # Duration
    duration_seconds: int | None = None
    if spec.durations:
        raw_duration = payload.get("duration_seconds")
        if raw_duration is None:
            duration_seconds = spec.durations[-1] if resolution == "1080p" and 8 in spec.durations else spec.durations[0]
        else:
            try:
                duration_seconds = int(raw_duration)
            except (TypeError, ValueError):
                errors["duration_seconds"] = "Duration must be 4, 6, or 8 seconds."
                duration_seconds = spec.durations[0]

        if "duration_seconds" not in errors and duration_seconds not in spec.durations:
            errors["duration_seconds"] = (
                f"Duration {duration_seconds}s is not supported in this mode. Allowed: {', '.join(str(d) + 's' for d in spec.durations)}."
            )
        elif (
            "duration_seconds" not in errors
            and resolution
            and spec.resolution_duration_rules
            and resolution in spec.resolution_duration_rules
        ):
            allowed_for_res = spec.resolution_duration_rules[resolution]
            if duration_seconds not in allowed_for_res:
                errors["duration_seconds"] = (
                    f"{resolution} output requires duration {', '.join(str(d) + 's' for d in allowed_for_res)}."
                )

    # Aspect ratio
    aspect_ratio: str | None = None
    edit_operation: str | None = None
    if mode == "video_editing":
        edit_operation = str(payload.get("edit_operation", "REMOVE")).strip().upper()
        valid_ops = {op["key"] for op in EDIT_OPERATIONS}
        if edit_operation not in valid_ops:
            errors["edit_operation"] = f"Invalid edit operation '{edit_operation}'."

    if spec.aspect_ratios:
        if mode == "video_editing" and edit_operation != "OUTPAINT":
            aspect_ratio = None
        else:
            aspect_ratio = str(payload.get("aspect_ratio") or spec.aspect_ratios[0]).strip()
            if aspect_ratio not in spec.aspect_ratios:
                errors["aspect_ratio"] = f"Aspect ratio '{aspect_ratio}' is not supported."

    # Audio toggle & detailed audio instructions
    generate_audio: bool | None = None
    audio_dialogue = str(payload.get("audio_dialogue", "") or "").strip()
    audio_sfx = str(payload.get("audio_sfx", "") or "").strip()
    audio_ambience = str(payload.get("audio_ambience", "") or "").strip()

    if spec.supports_audio:
        raw_audio = payload.get("generate_audio", True)
        if isinstance(raw_audio, bool):
            generate_audio = raw_audio
        elif str(raw_audio).lower() in {"true", "1", "yes"}:
            generate_audio = True
        elif str(raw_audio).lower() in {"false", "0", "no"}:
            generate_audio = False
        else:
            errors["generate_audio"] = "generate_audio must be true or false."

        for field_name, val in (
            ("audio_dialogue", audio_dialogue),
            ("audio_sfx", audio_sfx),
            ("audio_ambience", audio_ambience),
        ):
            if len(val) > 400:
                errors[field_name] = f"{field_name.replace('_', ' ').title()} must not exceed 400 characters."
            elif val and generate_audio is False:
                errors[field_name] = "Enable 'Generate Native Audio' to include audio instructions."
    else:
        if payload.get("generate_audio") is True:
            errors["generate_audio"] = "Native audio generation is not supported for this mode."
        audio_dialogue = ""
        audio_sfx = ""
        audio_ambience = ""

    original_prompt = str(payload.get("original_prompt") or prompt).strip()[:2000]
    raw_enhanced = payload.get("enhanced_prompt")
    enhanced_prompt = str(raw_enhanced).strip()[:2000] if raw_enhanced else None

    # Seed
    seed: int | None = None
    raw_seed = payload.get("seed")
    if raw_seed not in (None, "", "null"):
        if not spec.supports_seed:
            errors["seed"] = "Seed is not supported for this model and generation mode."
        else:
            try:
                seed = int(raw_seed)
                if seed < 0 or seed > 4294967295:
                    errors["seed"] = "Seed must be between 0 and 4294967295."
            except (TypeError, ValueError):
                errors["seed"] = "Seed must be a valid integer."

    # Asset requirements per mode
    image_asset_id = str(payload.get("image_asset_id") or "").strip() or None
    first_frame_asset_id = str(payload.get("first_frame_asset_id") or "").strip() or None
    last_frame_asset_id = str(payload.get("last_frame_asset_id") or "").strip() or None
    raw_refs = payload.get("reference_asset_ids") or []
    if not isinstance(raw_refs, list):
        errors["reference_asset_ids"] = "reference_asset_ids must be a list."
        reference_asset_ids: list[dict[str, str]] = []
    else:
        reference_asset_ids = []
        for item in raw_refs:
            if isinstance(item, str) and item.strip():
                reference_asset_ids.append({"asset_id": item.strip(), "reference_type": "asset"})
            elif isinstance(item, dict) and str(item.get("asset_id", "")).strip():
                rtype = str(item.get("reference_type", "asset")).strip().lower()
                if rtype not in {"asset", "style"}:
                    rtype = "asset"
                reference_asset_ids.append({"asset_id": str(item["asset_id"]).strip(), "reference_type": rtype})

    source_video_asset_id = str(payload.get("source_video_asset_id") or "").strip() or None
    source_generation_id = str(payload.get("source_generation_id") or "").strip() or None
    raw_vid_idx = payload.get("source_video_output_index", 0)
    try:
        source_video_output_index = int(0 if raw_vid_idx is None else raw_vid_idx)
        if source_video_output_index < 0:
            errors["source_video_output_index"] = "Output clip index must be non-negative."
    except (TypeError, ValueError):
        source_video_output_index = 0
        errors["source_video_output_index"] = "Output clip index must be an integer."
    mask_asset_id = str(payload.get("mask_asset_id") or "").strip() or None

    if mode == "image_to_video" and not image_asset_id:
        errors["image_asset_id"] = "Image to Video requires an uploaded source image."
    elif mode == "first_frame_to_video" and not first_frame_asset_id:
        errors["first_frame_asset_id"] = "First Frame to Video requires a starting frame image."
    elif mode == "first_and_last_frame_to_video":
        if not first_frame_asset_id:
            errors["first_frame_asset_id"] = "First and Last Frame mode requires a first frame image."
        if not last_frame_asset_id:
            errors["last_frame_asset_id"] = "First and Last Frame mode requires a last frame image."
    elif mode == "ingredients_to_video":
        if len(reference_asset_ids) < 1:
            errors["reference_asset_ids"] = "Ingredients to Video requires at least 1 reference image."
        elif len(reference_asset_ids) > 3:
            errors["reference_asset_ids"] = "Veo 3.1 supports at most 3 reference images."
    elif mode == "video_extension":
        if not source_video_asset_id and not source_generation_id:
            errors["source_video"] = "Video Extension requires a source video asset or an existing Veo generation."
    elif mode == "video_editing":
        if not source_video_asset_id and not source_generation_id:
            errors["source_video"] = "Video Editing requires a source video asset or an existing Veo generation."
        if edit_operation in {"REMOVE", "REMOVE_STATIC", "INSERT"} and not mask_asset_id:
            errors["mask_asset_id"] = f"{edit_operation} requires a mask image (upload or paint a mask)."

    if errors:
        return {}, errors

    cleaned = {
        "mode": mode,
        "model_key": model_key,
        "prompt": prompt,
        "original_prompt": original_prompt,
        "enhanced_prompt": enhanced_prompt,
        "negative_prompt": negative_prompt,
        "duration_seconds": duration_seconds,
        "aspect_ratio": aspect_ratio,
        "resolution": resolution,
        "generate_audio": generate_audio,
        "audio_dialogue": audio_dialogue,
        "audio_sfx": audio_sfx,
        "audio_ambience": audio_ambience,
        "number_of_outputs": number_of_outputs,
        "seed": seed,
        "edit_operation": edit_operation,
        "project_id": str(payload.get("project_id") or "").strip() or None,
        "input_assets": {
            "image_asset_id": image_asset_id,
            "first_frame_asset_id": first_frame_asset_id,
            "last_frame_asset_id": last_frame_asset_id,
            "reference_assets": reference_asset_ids,
            "source_video_asset_id": source_video_asset_id,
            "source_generation_id": source_generation_id,
            "source_video_output_index": source_video_output_index,
            "mask_asset_id": mask_asset_id,
        },
    }
    return cleaned, {}

