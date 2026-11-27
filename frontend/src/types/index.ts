export type NavSection =
  | "create"
  | "characters"
  | "scenes"
  | "editor"
  | "library"
  | "explore"
  | "videos"
  | "projects"
  | "assets"
  | "settings"
  | "help";

export type ModelKey = "veo-3.1-quality" | "veo-3.1-fast";

export type GenerationMode =
  | "text_to_video"
  | "image_to_video"
  | "first_frame_to_video"
  | "first_and_last_frame_to_video"
  | "ingredients_to_video"
  | "video_extension"
  | "video_editing";

export type EditOperation = "REMOVE" | "REMOVE_STATIC" | "INSERT" | "OUTPAINT";

export interface ModelMeta {
  key: ModelKey;
  label: string;
  badge: string;
  description: string;
}

export interface ModeMeta {
  key: GenerationMode;
  label: string;
  short_label: string;
  description: string;
}

export interface CapabilitySpec {
  durations: number[];
  aspect_ratios: ("16:9" | "9:16")[];
  resolutions: ("720p" | "1080p")[];
  supports_audio: boolean;
  max_outputs: number;
  supports_negative_prompt: boolean;
  supports_seed: boolean;
  duration_note?: string | null;
  resolution_duration_rules?: Record<string, number[]>;
  notes: string[];
}

export interface RateLimitStatus {
  cooldown_active: boolean;
  cooldown_seconds: number;
  remaining_seconds: number;
  cooldown_expires_at: string | null;
  server_time: string;
  active_jobs: number;
  max_simultaneous_jobs: number;
  max_outputs_per_request: number;
  daily_used: number;
  daily_limit: number;
  daily_remaining: number;
  daily_videos_used?: number;
  daily_videos_limit?: number;
  daily_videos_remaining?: number;
  store_backend: string;
}

export interface PaginationMeta {
  page: number;
  per_page: number;
  total: number;
  total_pages: number;
  has_next: boolean;
  has_prev: boolean;
}

export interface User {
  id: number;
  email: string;
  name: string;
  created_at: string;
}

export interface MediaAsset {
  id: string;
  owner_key: string;
  kind: "image" | "video" | "mask" | "audio";
  original_name: string;
  stored_filename: string;
  mime_type: string;
  size_bytes: number;
  width: number | null;
  height: number | null;
  duration_seconds: number | null;
  thumbnail_filename: string | null;
  file_url: string;
  thumbnail_url: string | null;
  media_token?: string;
  created_at: string;
}

export interface VideoOutput {
  index: number;
  filename: string;
  thumbnail_filename: string | null;
  size_bytes: number;
  width: number | null;
  height: number | null;
  duration_seconds: number | null;
  gcs_uri?: string | null;
  signed_url?: string | null;
  provider_uri?: string | null;
  video_url: string;
  download_url: string;
  thumbnail_url: string | null;
  media_token?: string;
}

export interface GenerationJob {
  id: string;
  owner_key: string;
  user_id: number | null;
  project_id: string | null;
  mode: GenerationMode;
  model_key: ModelKey;
  model_id: string;
  prompt: string;
  original_prompt?: string | null;
  enhanced_prompt?: string | null;
  negative_prompt: string;
  aspect_ratio: "16:9" | "9:16" | null;
  resolution: "720p" | "1080p" | null;
  duration_seconds: number | null;
  generate_audio: boolean | null;
  audio_dialogue?: string;
  audio_sfx?: string;
  audio_ambience?: string;
  number_of_outputs: number;
  seed: number | null;
  edit_operation: EditOperation | null;
  status: "queued" | "processing" | "downloading" | "completed" | "failed";
  progress: number;
  status_message: string;
  error_code?: string | null;
  error_message: string | null;
  operation_name: string | null;
  input_assets: {
    image_asset_id?: string | null;
    first_frame_asset_id?: string | null;
    last_frame_asset_id?: string | null;
    reference_assets?: { asset_id: string; reference_type: "asset" | "style" }[];
    source_video_asset_id?: string | null;
    source_generation_id?: string | null;
    source_video_output_index?: number;
    mask_asset_id?: string | null;
  };
  outputs: VideoOutput[];
  created_at: string;
  updated_at: string;
  completed_at: string | null;
}

export interface Project {
  id: string;
  owner_key: string;
  name: string;
  description: string;
  color: string;
  video_count: number;
  completed_count: number;
  created_at: string;
  updated_at: string;
}

export interface CharacterProfile {
  id: string;
  owner_key: string;
  name: string;
  description: string;
  style_notes: string;
  reference_asset_ids: string[];
  reference_assets: MediaAsset[];
  created_at: string;
  updated_at: string;
}

export interface SceneItem {
  id: string;
  project_id: string;
  owner_key: string;
  order_index: number;
  title: string;
  prompt: string;
  negative_prompt: string;
  mode: GenerationMode;
  model_key: ModelKey;
  aspect_ratio: "16:9" | "9:16";
  resolution: "720p" | "1080p";
  duration_seconds: number;
  generate_audio: boolean;
  camera_preset: string;
  character_ids: string[];
  reference_asset_ids: string[];
  generation_id: string | null;
  generation: GenerationJob | null;
  created_at: string;
  updated_at: string;
}

export interface EditorClip {
  uid: string;
  title: string;
  source_type: "generation" | "asset";
  source_id: string;
  output_index: number;
  video_url: string;
  thumbnail_url: string | null;
  media_token?: string;
  source_duration: number;
  trim_start: number;
  trim_end: number;
  volume: number;
  mute_audio: boolean;
}

export interface EditorCapabilities {
  ffmpeg_available: boolean;
  ffmpeg_version: string | null;
  supported_features: string[];
  unsupported_features: string[];
  export_resolutions: { key: string; label: string; width: number; height: number }[];
}

export interface EditorExport {
  id: string;
  project_id: string | null;
  title: string;
  filename: string;
  size_bytes: number;
  duration_seconds: number | null;
  width: number | null;
  height: number | null;
  clip_count: number;
  has_custom_audio: boolean;
  video_url: string;
  download_url: string;
  thumbnail_url: string | null;
  media_token?: string;
  created_at: string;
}

export interface PromptHistoryItem {
  id: string;
  prompt: string;
  enhanced_prompt: string | null;
  mode: GenerationMode;
  model_key: ModelKey;
  created_at: string;
}

export interface PromptTemplate {
  id: string;
  title: string;
  category: string;
  mode: GenerationMode;
  aspect_ratio: "16:9" | "9:16";
  camera_preset: string;
  prompt: string;
  negative_prompt: string;
  is_builtin?: boolean;
  created_at?: string;
}

export interface PublicSettings {
  provider_configured: boolean;
  provider_mode: "gemini_api" | "vertex_ai" | "unconfigured";
  allow_runtime_provider_settings?: boolean;
  use_vertexai: boolean;
  google_cloud_project: string;
  google_cloud_location: string;
  gcs_bucket_name: string;
  gcs_prefix: string;
  has_credentials: boolean;
  credentials_source: "service_account_file" | "application_default" | "missing";
  credentials_label: string;
  has_gemini_api_key: boolean;
  gemini_api_key_masked: string;
  veo_quality_model: string;
  veo_fast_model: string;
  gemini_text_model: string;
  default_model_key: ModelKey;
  default_aspect_ratio: "16:9" | "9:16";
  default_resolution: "720p" | "1080p";
}

export interface UserPreferences {
  theme: "obsidian" | "midnight" | "carbon";
  accent: "violet-blue" | "indigo-cyan" | "crimson-purple";
  reduced_motion: boolean;
  default_model_key: ModelKey;
  default_duration_seconds: number;
  default_aspect_ratio: "16:9" | "9:16";
  default_resolution: "720p" | "1080p";
  default_generate_audio: boolean;
}

export interface UsageStats {
  total_generations: number;
  completed_generations: number;
  failed_generations: number;
  active_generations: number;
  success_rate_pct: number;
  total_videos_output: number;
  total_seconds_generated: number;
  exports_count: number;
  projects_count: number;
  characters_count: number;
  by_model: Record<string, number>;
  by_mode: Record<string, number>;
}

export interface StudioBlueprint {
  id: string;
  title: string;
  category: string;
  mode: GenerationMode;
  model_key: ModelKey;
  aspect_ratio: "16:9" | "9:16";
  duration_seconds: number;
  resolution: "720p" | "1080p";
  generate_audio: boolean;
  camera: string;
  audio_cue: string;
  prompt: string;
  negative_prompt: string;
  accent: string;
}
