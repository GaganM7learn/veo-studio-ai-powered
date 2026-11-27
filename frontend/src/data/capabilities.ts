import {
  CapabilitySpec,
  EditOperation,
  GenerationMode,
  ModelKey,
  ModelMeta,
  ModeMeta,
} from "../types";

export const MODEL_OPTIONS: ModelMeta[] = [
  {
    key: "veo-3.1-quality",
    label: "Veo 3.1 Quality",
    badge: "Flagship Fidelity",
    description:
      "Maximum cinematic detail, complex motion physics, synchronized native audio, and full control.",
  },
  {
    key: "veo-3.1-fast",
    label: "Veo 3.1 Fast",
    badge: "Low Latency",
    description:
      "High-speed iteration and rapid pre-visualization with Veo 3.1 native audio.",
  },
];

export const MODE_OPTIONS: ModeMeta[] = [
  {
    key: "text_to_video",
    label: "Text to Video",
    short_label: "Text to Video",
    description: "Generate cinematic video and synchronized audio from a descriptive prompt.",
  },
  {
    key: "image_to_video",
    label: "Image to Video",
    short_label: "Image to Video",
    description: "Animate a still image with realistic camera motion, physics, and audio.",
  },
  {
    key: "first_frame_to_video",
    label: "First Frame to Video",
    short_label: "First Frame",
    description: "Anchor the opening frame to an exact image and direct the unfolding motion.",
  },
  {
    key: "first_and_last_frame_to_video",
    label: "First and Last Frame to Video",
    short_label: "First & Last Frame",
    description: "Interpolate smoothly between an exact opening frame and closing frame.",
  },
  {
    key: "ingredients_to_video",
    label: "Ingredients to Video",
    short_label: "Ingredients",
    description: "Combine up to 3 character, object, or style reference images into one shot.",
  },
  {
    key: "video_extension",
    label: "Video Extension",
    short_label: "Video Extension",
    description: "Continue an existing Veo clip or uploaded video seamlessly forward in time.",
  },
  {
    key: "video_editing",
    label: "Video Editor (FFmpeg)",
    short_label: "Video Editor",
    description: "Open the real FFmpeg timeline workspace to trim, arrange scenes, mix audio, and stitch MP4s.",
  },
];

export const EDIT_OPERATIONS: {
  key: EditOperation;
  label: string;
  description: string;
  requires_mask: boolean;
}[] = [
  {
    key: "REMOVE",
    label: "Remove Tracked Object",
    description: "Track and cleanly remove a moving subject marked on the mask.",
    requires_mask: true,
  },
  {
    key: "REMOVE_STATIC",
    label: "Remove Static Element",
    description: "Erase fixed logos, rigs, or static artifacts across all frames.",
    requires_mask: true,
  },
  {
    key: "INSERT",
    label: "Insert / Replace Region",
    description: "Generate new prompt-guided elements inside the masked region.",
    requires_mask: true,
  },
  {
    key: "OUTPAINT",
    label: "Outpaint / Reframe",
    description: "Expand the frame boundaries into a new aspect ratio.",
    requires_mask: false,
  },
];

export const CAPABILITY_MATRIX: Record<ModelKey, Record<GenerationMode, CapabilitySpec>> = {
  "veo-3.1-quality": {
    text_to_video: {
      durations: [4, 6, 8],
      aspect_ratios: ["16:9", "9:16"],
      resolutions: ["720p", "1080p"],
      supports_audio: true,
      max_outputs: 4,
      supports_negative_prompt: true,
      supports_seed: true,
      resolution_duration_rules: { "1080p": [8] },
      notes: ["1080p rendering requires an 8-second duration in Veo 3.1."],
    },
    image_to_video: {
      durations: [4, 6, 8],
      aspect_ratios: ["16:9", "9:16"],
      resolutions: ["720p", "1080p"],
      supports_audio: true,
      max_outputs: 4,
      supports_negative_prompt: true,
      supports_seed: true,
      resolution_duration_rules: { "1080p": [8] },
      notes: ["1080p rendering requires an 8-second duration."],
    },
    first_frame_to_video: {
      durations: [4, 6, 8],
      aspect_ratios: ["16:9", "9:16"],
      resolutions: ["720p", "1080p"],
      supports_audio: true,
      max_outputs: 4,
      supports_negative_prompt: true,
      supports_seed: true,
      resolution_duration_rules: { "1080p": [8] },
      notes: ["1080p rendering requires an 8-second duration."],
    },
    first_and_last_frame_to_video: {
      durations: [8],
      aspect_ratios: ["16:9", "9:16"],
      resolutions: ["720p", "1080p"],
      supports_audio: true,
      max_outputs: 4,
      supports_negative_prompt: true,
      supports_seed: true,
      duration_note: "Keyframe interpolation locks clip duration to 8s.",
      notes: ["First & Last Frame transitions use an 8s timeline."],
    },
    ingredients_to_video: {
      durations: [8],
      aspect_ratios: ["16:9", "9:16"],
      resolutions: ["720p", "1080p"],
      supports_audio: true,
      max_outputs: 4,
      supports_negative_prompt: true,
      supports_seed: false,
      duration_note: "Ingredients-to-video requires an 8s clip length.",
      notes: ["Supports 1–3 reference images. Manual seed is not available in Ingredients mode."],
    },
    video_extension: {
      durations: [8],
      aspect_ratios: [],
      resolutions: ["720p"],
      supports_audio: true,
      max_outputs: 4,
      supports_negative_prompt: true,
      supports_seed: false,
      duration_note: "Extension appends an 8s continuation hop at 720p.",
      notes: ["Aspect ratio inherits from the source clip automatically."],
    },
    video_editing: {
      durations: [],
      aspect_ratios: ["16:9", "9:16"],
      resolutions: ["720p", "1080p"],
      supports_audio: false,
      max_outputs: 4,
      supports_negative_prompt: true,
      supports_seed: false,
      notes: [
        "Matches source clip duration. Native audio synthesis and seed are unavailable in Video Editing.",
        "Aspect ratio applies to Outpaint; inpainting inherits source framing.",
      ],
    },
  },
  "veo-3.1-fast": {
    text_to_video: {
      durations: [4, 6, 8],
      aspect_ratios: ["16:9", "9:16"],
      resolutions: ["720p", "1080p"],
      supports_audio: true,
      max_outputs: 4,
      supports_negative_prompt: true,
      supports_seed: true,
      resolution_duration_rules: { "1080p": [8] },
      notes: ["1080p rendering requires an 8-second duration in Veo 3.1 Fast."],
    },
    image_to_video: {
      durations: [4, 6, 8],
      aspect_ratios: ["16:9", "9:16"],
      resolutions: ["720p", "1080p"],
      supports_audio: true,
      max_outputs: 4,
      supports_negative_prompt: true,
      supports_seed: true,
      resolution_duration_rules: { "1080p": [8] },
      notes: ["1080p rendering requires an 8-second duration."],
    },
    first_frame_to_video: {
      durations: [4, 6, 8],
      aspect_ratios: ["16:9", "9:16"],
      resolutions: ["720p", "1080p"],
      supports_audio: true,
      max_outputs: 4,
      supports_negative_prompt: true,
      supports_seed: true,
      resolution_duration_rules: { "1080p": [8] },
      notes: ["1080p rendering requires an 8-second duration."],
    },
    first_and_last_frame_to_video: {
      durations: [8],
      aspect_ratios: ["16:9", "9:16"],
      resolutions: ["720p", "1080p"],
      supports_audio: true,
      max_outputs: 4,
      supports_negative_prompt: true,
      supports_seed: false,
      duration_note: "Keyframe interpolation locks clip duration to 8s.",
      notes: ["Veo 3.1 Fast keyframe interpolation omits manual seed control."],
    },
    ingredients_to_video: {
      durations: [8],
      aspect_ratios: ["16:9", "9:16"],
      resolutions: ["720p"],
      supports_audio: true,
      max_outputs: 4,
      supports_negative_prompt: true,
      supports_seed: false,
      duration_note: "Ingredients-to-video requires an 8s clip length.",
      notes: ["Veo 3.1 Fast supports 720p in Ingredients mode. Switch to Quality for 1080p."],
    },
    video_extension: {
      durations: [8],
      aspect_ratios: [],
      resolutions: ["720p"],
      supports_audio: true,
      max_outputs: 2,
      supports_negative_prompt: true,
      supports_seed: false,
      duration_note: "Extension appends an 8s continuation hop at 720p.",
      notes: ["Inherits aspect ratio from source clip. Fast extension caps at 2 outputs."],
    },
    video_editing: {
      durations: [],
      aspect_ratios: ["16:9", "9:16"],
      resolutions: ["720p"],
      supports_audio: false,
      max_outputs: 2,
      supports_negative_prompt: true,
      supports_seed: false,
      notes: [
        "Matches source duration. Fast editing supports 720p and up to 2 outputs.",
        "Native audio synthesis and seed are unavailable in Video Editing.",
      ],
    },
  },
};

export function getCapabilitySpec(
  model: ModelKey,
  mode: GenerationMode,
  maxOutputsCap = 4
): CapabilitySpec {
  const spec = CAPABILITY_MATRIX[model][mode];
  return {
    ...spec,
    max_outputs: Math.min(spec.max_outputs, maxOutputsCap),
  };
}

export const EXAMPLE_PROMPTS: {
  title: string;
  mode: GenerationMode;
  prompt: string;
  negative_prompt?: string;
}[] = [
  {
    title: "Alpine FPV Dawn Ridge",
    mode: "text_to_video",
    prompt:
      "A sweeping low-altitude drone shot skimming razor-sharp snow-covered alpine ridges at golden sunrise, drifting valley mist catching warm amber light, crisp 35mm anamorphic lens flare, subtle rushing mountain wind and distant eagle cry.",
    negative_prompt: "shaky camera, motion blur, artifacts, text, watermark",
  },
  {
    title: "Neo-Tokyo Rain Reflection",
    mode: "text_to_video",
    prompt:
      "Slow dolly-in tracking shot down a rain-slicked Tokyo alleyway at night, glowing violet and cyan neon signage reflecting in puddles, steam rising from ramen stall vents, shallow depth of field, ambient rain patter and distant city hum.",
    negative_prompt: "static frame, oversaturated, distorted faces",
  },
  {
    title: "Portrait Kinetic Awakening",
    mode: "image_to_video",
    prompt:
      "Subtle natural camera push-in as wind gently lifts strands of hair and distant warm streetlights flicker on, realistic eye micro-movements, cinematic shallow bokeh, soft evening breeze.",
  },
  {
    title: "Day-to-Night Architectural Morph",
    mode: "first_and_last_frame_to_video",
    prompt:
      "Smooth locked-off time-lapse transition from bright midday sunlight to deep cobalt twilight as interior architectural lights warm up room by room, clouds gliding overhead.",
  },
  {
    title: "Studio Product Hero Orbit",
    mode: "ingredients_to_video",
    prompt:
      "360-degree motorized turntable orbit around the subject resting on wet dark volcanic slate, dramatic overhead softbox rim lighting, fine water mist droplets sparkling in the air, subtle deep bass resonance.",
  },
  {
    title: "Seamless Corridor Reveal",
    mode: "video_extension",
    prompt:
      "Continue the forward Steadicam glide through the glass doors onto an expansive rooftop terrace overlooking a glowing twilight skyline, smooth lighting continuity.",
  },
  {
    title: "Clean Set Extension Removal",
    mode: "video_editing",
    prompt:
      "Seamlessly reconstruct the wet cobblestone street and ambient neon reflections where the marked object was removed, matching natural camera motion and film grain.",
  },
];

