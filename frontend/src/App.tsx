import React, { useCallback, useEffect, useState } from "react";
import { AlertCircle, CheckCircle2, X } from "lucide-react";
import { ApiError, apiFetch } from "./api/client";
import { MobileHeader } from "./components/layout/MobileHeader";
import { Sidebar } from "./components/layout/Sidebar";
import { VideoPlayerModal } from "./components/gallery/VideoPlayerModal";
import { AuthModal } from "./components/modals/AuthModal";
import { ConfirmDialog } from "./components/modals/ConfirmDialog";
import { AssetsView } from "./components/views/AssetsView";
import { CharactersView } from "./components/views/CharactersView";
import { ExploreView } from "./components/views/ExploreView";
import { HelpView } from "./components/views/HelpView";
import { MyVideosView } from "./components/views/MyVideosView";
import { ProjectsView } from "./components/views/ProjectsView";
import { PromptLibraryView } from "./components/views/PromptLibraryView";
import { SceneBuilderView } from "./components/views/SceneBuilderView";
import { SettingsView } from "./components/views/SettingsView";
import { VideoEditorView } from "./components/views/VideoEditorView";
import { CreateWorkspace } from "./components/workspace/CreateWorkspace";
import { ModeMediaState } from "./components/workspace/MediaInputs";
import { GenerationSettingsState } from "./components/workspace/SettingsPanel";
import { getCapabilitySpec } from "./data/capabilities";
import { CameraPreset } from "./data/flowPresets";
import { useAuth } from "./hooks/useAuth";
import { useCooldown } from "./hooks/useCooldown";
import {
  CharacterProfile,
  EditorClip,
  GenerationJob,
  GenerationMode,
  MediaAsset,
  NavSection,
  Project,
  PromptHistoryItem,
  PromptTemplate,
  PublicSettings,
  RateLimitStatus,
  StudioBlueprint,
  UserPreferences,
} from "./types";

const INITIAL_MEDIA: ModeMediaState = {
  imageAsset: null,
  firstFrameAsset: null,
  lastFrameAsset: null,
  referenceAssets: [],
  sourceVideoAsset: null,
  sourceGeneration: null,
  maskAsset: null,
};

const INITIAL_SETTINGS: GenerationSettingsState = {
  model_key: "veo-3.1-quality",
  duration_seconds: 8,
  aspect_ratio: "16:9",
  resolution: "720p",
  generate_audio: true,
  audio_dialogue: "",
  audio_sfx: "",
  audio_ambience: "",
  number_of_outputs: 1,
  negative_prompt: "",
  seed: "",
  edit_operation: "REMOVE",
};

const INITIAL_PREFERENCES: UserPreferences = {
  theme: "obsidian",
  accent: "violet-blue",
  reduced_motion: false,
  default_model_key: "veo-3.1-quality",
  default_duration_seconds: 8,
  default_aspect_ratio: "16:9",
  default_resolution: "720p",
  default_generate_audio: true,
};

const THEME_BG: Record<UserPreferences["theme"], string> = {
  obsidian: "#05060a",
  midnight: "#070b16",
  carbon: "#000000",
};

const ACCENT_GLOWS: Record<UserPreferences["accent"], [string, string]> = {
  "violet-blue": ["rgba(124, 58, 237, 0.14)", "rgba(37, 99, 235, 0.12)"],
  "indigo-cyan": ["rgba(79, 70, 229, 0.16)", "rgba(6, 182, 212, 0.13)"],
  "crimson-purple": ["rgba(225, 29, 72, 0.13)", "rgba(147, 51, 234, 0.14)"],
};

interface Toast {
  id: number;
  type: "success" | "error";
  message: string;
}

interface ConfirmState {
  title: string;
  message: string;
  confirmLabel: string;
  action: () => Promise<void>;
}

export function App() {
  const { user, ownerKey, loading: authLoading, login, register, logout, updateProfileName } = useAuth();
  const cooldown = useCooldown(ownerKey);

  const [activeSection, setActiveSection] = useState<NavSection>("create");
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [authModalOpen, setAuthModalOpen] = useState(false);

  const [mode, setMode] = useState<GenerationMode>("text_to_video");
  const [prompt, setPrompt] = useState("");
  const [enhancedOriginals, setEnhancedOriginals] = useState<{
    original: string;
    enhanced: string;
  } | null>(null);
  const [selectedCamera, setSelectedCamera] = useState("");
  const [settings, setSettings] = useState<GenerationSettingsState>(INITIAL_SETTINGS);
  const [media, setMedia] = useState<ModeMediaState>(INITIAL_MEDIA);
  const [selectedProjectId, setSelectedProjectId] = useState("");
  const [sceneBuilderProjectId, setSceneBuilderProjectId] = useState("");

  const [initialLoading, setInitialLoading] = useState(true);
  const [videos, setVideos] = useState<GenerationJob[]>([]);
  const [projects, setProjects] = useState<Project[]>([]);
  const [assets, setAssets] = useState<MediaAsset[]>([]);
  const [characters, setCharacters] = useState<CharacterProfile[]>([]);
  const [customTemplates, setCustomTemplates] = useState<PromptTemplate[]>([]);
  const [timelineClips, setTimelineClips] = useState<EditorClip[]>([]);
  const [promptHistory, setPromptHistory] = useState<PromptHistoryItem[]>([]);
  const [providerSettings, setProviderSettings] = useState<PublicSettings | null>(null);
  const [preferences, setPreferences] = useState<UserPreferences>(INITIAL_PREFERENCES);

  const [submitting, setSubmitting] = useState(false);
  const [enhancingPrompt, setEnhancingPrompt] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  const [playerTarget, setPlayerTarget] = useState<{
    job: GenerationJob;
    index: number;
  } | null>(null);
  const [confirmDialog, setConfirmDialog] = useState<ConfirmState | null>(null);
  const [confirmBusy, setConfirmBusy] = useState(false);
  const [toast, setToast] = useState<Toast | null>(null);

  const notify = useCallback((type: "success" | "error", message: string) => {
    setToast({ id: Date.now(), type, message });
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => setToast(null), 5000);
    return () => window.clearTimeout(t);
  }, [toast]);

  // Apply live theme, accent, and reduced-motion preferences
  useEffect(() => {
    const root = document.documentElement;
    const [glowA, glowB] = ACCENT_GLOWS[preferences.accent] || ACCENT_GLOWS["violet-blue"];
    root.style.setProperty("--studio-glow-a", glowA);
    root.style.setProperty("--studio-glow-b", glowB);
    document.body.style.backgroundColor = THEME_BG[preferences.theme] || "#05060a";
    if (preferences.reduced_motion) {
      root.classList.add("reduce-motion");
    } else {
      root.classList.remove("reduce-motion");
    }
  }, [preferences]);

  const loadVideos = useCallback(async () => {
    try {
      const res = await apiFetch<{ videos: GenerationJob[] }>("/api/videos");
      setVideos(res.videos);
    } catch {
      // Ignore
    }
  }, []);

  const loadProjects = useCallback(async () => {
    try {
      const res = await apiFetch<{ projects: Project[] }>("/api/projects");
      setProjects(res.projects);
    } catch {
      // Ignore
    }
  }, []);

  const loadAssets = useCallback(async () => {
    try {
      const res = await apiFetch<{ assets: MediaAsset[] }>("/api/assets");
      setAssets(res.assets);
    } catch {
      // Ignore
    }
  }, []);

  const loadCharacters = useCallback(async () => {
    try {
      const res = await apiFetch<{ characters: CharacterProfile[] }>("/api/characters");
      setCharacters(res.characters);
    } catch {
      // Ignore
    }
  }, []);

  const loadCustomTemplates = useCallback(async () => {
    try {
      const res = await apiFetch<{ templates: PromptTemplate[] }>("/api/prompt-templates");
      setCustomTemplates(res.templates);
    } catch {
      // Ignore
    }
  }, []);

  const loadPromptHistory = useCallback(async () => {
    try {
      const res = await apiFetch<{ items: PromptHistoryItem[] }>("/api/prompts/history");
      setPromptHistory(res.items);
    } catch {
      // Ignore
    }
  }, []);

  const loadSettings = useCallback(async () => {
    try {
      const res = await apiFetch<{
        settings: PublicSettings;
        preferences?: UserPreferences;
      }>("/api/settings");
      setProviderSettings(res.settings);
      if (res.preferences) {
        setPreferences(res.preferences);
        setSettings((prev) => ({
          ...prev,
          model_key: res.preferences!.default_model_key,
          duration_seconds: res.preferences!.default_duration_seconds,
          aspect_ratio: res.preferences!.default_aspect_ratio,
          resolution: res.preferences!.default_resolution,
          generate_audio: res.preferences!.default_generate_audio,
        }));
      }
    } catch {
      // Ignore
    }
  }, []);

  useEffect(() => {
    if (authLoading) return;
    let active = true;
    setInitialLoading(true);
    Promise.all([
      loadVideos(),
      loadProjects(),
      loadAssets(),
      loadCharacters(),
      loadCustomTemplates(),
      loadPromptHistory(),
      loadSettings(),
    ]).finally(() => {
      if (active) setInitialLoading(false);
    });
    return () => {
      active = false;
    };
  }, [
    authLoading,
    ownerKey,
    loadVideos,
    loadProjects,
    loadAssets,
    loadCharacters,
    loadCustomTemplates,
    loadPromptHistory,
    loadSettings,
  ]);

  const handlePreferencesUpdated = useCallback((nextPrefs: UserPreferences) => {
    setPreferences(nextPrefs);
    setSettings((prev) => ({
      ...prev,
      model_key: nextPrefs.default_model_key,
      duration_seconds: nextPrefs.default_duration_seconds,
      aspect_ratio: nextPrefs.default_aspect_ratio,
      resolution: nextPrefs.default_resolution,
      generate_audio: nextPrefs.default_generate_audio,
    }));
  }, []);

  // Poll active jobs automatically via /api/jobs/<job_id> (exempt from cooldown)
  const activeJobIds = videos
    .filter((v) => ["queued", "processing", "downloading"].includes(v.status))
    .map((v) => v.id);
  const activeJobsKey = activeJobIds.join(",");

  useEffect(() => {
    if (!activeJobsKey) return;
    const ids = activeJobsKey.split(",");
    const intervalId = window.setInterval(async () => {
      try {
        const updates = await Promise.all(
          ids.map((id) =>
            apiFetch<{ job: GenerationJob }>(`/api/jobs/${id}`).catch(() => null)
          )
        );
        const valid = updates.filter(Boolean) as { job: GenerationJob }[];
        if (valid.length > 0) {
          const map = new Map(valid.map((u) => [u.job.id, u.job]));
          setVideos((prev) => prev.map((v) => map.get(v.id) || v));
        }
        await cooldown.syncFromServer();
      } catch {
        // Ignore transient poll errors
      }
    }, 3000);
    return () => window.clearInterval(intervalId);
  }, [activeJobsKey, cooldown.syncFromServer]);

  const handleUploadImage = async (file: File): Promise<MediaAsset> => {
    const form = new FormData();
    form.append("file", file);
    const res = await apiFetch<{ asset: MediaAsset }>("/api/assets/upload-image", {
      method: "POST",
      body: form,
    });
    setAssets((prev) => [res.asset, ...prev]);
    notify("success", `Uploaded ${res.asset.original_name}`);
    return res.asset;
  };

  const handleUploadVideo = async (file: File): Promise<MediaAsset> => {
    const form = new FormData();
    form.append("file", file);
    const res = await apiFetch<{ asset: MediaAsset }>("/api/assets/upload-video", {
      method: "POST",
      body: form,
    });
    setAssets((prev) => [res.asset, ...prev]);
    notify("success", `Uploaded ${res.asset.original_name}`);
    return res.asset;
  };

  const handleUploadAudio = async (file: File): Promise<MediaAsset> => {
    const form = new FormData();
    form.append("file", file);
    const res = await apiFetch<{ asset: MediaAsset }>("/api/assets/upload-audio", {
      method: "POST",
      body: form,
    });
    setAssets((prev) => [res.asset, ...prev]);
    notify("success", `Uploaded audio track ${res.asset.original_name}`);
    return res.asset;
  };

  const handleUploadMaskDataUrl = async (dataUrl: string): Promise<MediaAsset> => {
    const res = await apiFetch<{ asset: MediaAsset }>("/api/assets/upload-mask", {
      method: "POST",
      body: JSON.stringify({ data_url: dataUrl, filename: "painted_mask.png" }),
    });
    setAssets((prev) => [res.asset, ...prev]);
    notify("success", "Saved mask.");
    return res.asset;
  };

  const handleEnhancePrompt = async (): Promise<string | null> => {
    if (!prompt.trim()) {
      setFieldErrors({ prompt: "Enter a prompt first before enhancing." });
      return null;
    }
    const rawOriginal = prompt.trim();
    setEnhancingPrompt(true);
    setFormError(null);
    setFieldErrors({});
    try {
      const res = await apiFetch<{ original_prompt: string; enhanced_prompt: string }>(
        "/api/prompts/enhance",
        {
          method: "POST",
          body: JSON.stringify({
            prompt: rawOriginal,
            mode,
            model_key: settings.model_key,
          }),
        }
      );
      setPrompt(res.enhanced_prompt);
      setEnhancedOriginals({
        original: res.original_prompt || rawOriginal,
        enhanced: res.enhanced_prompt,
      });
      loadPromptHistory();
      notify("success", "Prompt enhanced with Gemini cinematic direction.");
      return res.enhanced_prompt;
    } catch (err: any) {
      const msg = err?.message || "Could not enhance prompt.";
      setFormError(msg);
      notify("error", msg);
      return null;
    } finally {
      setEnhancingPrompt(false);
    }
  };

  const handleSelectCamera = (preset: CameraPreset) => {
    setSelectedCamera(preset.label);
    const trimmed = prompt.trim();
    if (!trimmed) {
      setPrompt(`${preset.directive}.`);
      return;
    }
    if (!trimmed.toLowerCase().includes(preset.label.toLowerCase())) {
      setPrompt(`${trimmed}${trimmed.endsWith(".") ? "" : "."} ${preset.directive}.`);
    }
  };

  const handleUseCharacter = (character: CharacterProfile) => {
    setMode("ingredients_to_video");
    setMedia((prev) => ({
      ...prev,
      referenceAssets: character.reference_assets
        .slice(0, 3)
        .map((asset) => ({ asset, reference_type: "asset" as const })),
    }));
    setSettings((prev) => ({
      ...prev,
      duration_seconds: 8,
      resolution: prev.model_key === "veo-3.1-fast" ? "720p" : prev.resolution,
    }));
    if (character.description) {
      const descSnippet = `${character.name} (${character.description})`;
      setPrompt((prev) =>
        prev.trim()
          ? prev.includes(character.name)
            ? prev
            : `${prev.trim()} Featuring ${descSnippet}.`
          : `${descSnippet} in a cinematic scene.`
      );
    }
    setActiveSection("create");
    notify("success", `Loaded character "${character.name}" (${character.reference_assets.length} ref images).`);
  };

  const validateClientForm = (): Record<string, string> => {
    const errs: Record<string, string> = {};
    const trimmed = prompt.trim();
    if (!trimmed) {
      errs.prompt = "Please enter a prompt describing the video scene.";
    } else if (trimmed.length < 3) {
      errs.prompt = "Prompt must be at least 3 characters.";
    } else if (trimmed.length > 2000) {
      errs.prompt = "Prompt must not exceed 2,000 characters.";
    }

    const spec = getCapabilitySpec(
      settings.model_key,
      mode,
      cooldown.status.max_outputs_per_request
    );

    if (settings.seed.trim() && spec.supports_seed) {
      const n = Number(settings.seed);
      if (!Number.isInteger(n) || n < 0 || n > 4294967295) {
        errs.seed = "Seed must be an integer between 0 and 4294967295.";
      }
    }

    if (mode === "image_to_video" && !media.imageAsset) {
      errs.image_asset_id = "Upload or select a source image for Image to Video.";
    }
    if (mode === "first_frame_to_video" && !media.firstFrameAsset) {
      errs.first_frame_asset_id = "Upload or select a first frame image.";
    }
    if (mode === "first_and_last_frame_to_video") {
      if (!media.firstFrameAsset) errs.first_frame_asset_id = "First frame is required.";
      if (!media.lastFrameAsset) errs.last_frame_asset_id = "Last frame is required.";
    }
    if (mode === "ingredients_to_video" && media.referenceAssets.length === 0) {
      errs.reference_asset_ids = "Upload 1 to 3 reference images for Ingredients to Video.";
    }
    if (mode === "video_extension" && !media.sourceVideoAsset && !media.sourceGeneration) {
      errs.source_video = "Upload a video file or select an existing Veo clip.";
    }
    return errs;
  };

  const handleGenerate = async () => {
    setFormError(null);
    setFieldErrors({});

    if (cooldown.isBlocked) {
      const msg = cooldown.cooldownActive
        ? `Please wait ${cooldown.remainingSeconds} seconds before generating another video.`
        : "Generation limit currently active.";
      setFormError(msg);
      return;
    }

    const clientErrs = validateClientForm();
    if (Object.keys(clientErrs).length > 0) {
      setFieldErrors(clientErrs);
      setFormError(Object.values(clientErrs)[0]);
      return;
    }

    const spec = getCapabilitySpec(
      settings.model_key,
      mode,
      cooldown.status.max_outputs_per_request
    );
    const showAspect = spec.aspect_ratios.length > 0;

    const trimmedPrompt = prompt.trim();
    const isEnhancedMatch =
      enhancedOriginals && trimmedPrompt === enhancedOriginals.enhanced.trim();

    const payload: Record<string, any> = {
      mode,
      model_key: settings.model_key,
      prompt: trimmedPrompt,
      original_prompt: isEnhancedMatch ? enhancedOriginals!.original : trimmedPrompt,
      enhanced_prompt: isEnhancedMatch ? enhancedOriginals!.enhanced : null,
      negative_prompt: spec.supports_negative_prompt ? settings.negative_prompt.trim() : "",
      number_of_outputs: settings.number_of_outputs,
      project_id: selectedProjectId || null,
    };

    if (spec.durations.length > 0) payload.duration_seconds = settings.duration_seconds;
    if (showAspect) payload.aspect_ratio = settings.aspect_ratio;
    if (spec.resolutions.length > 0) payload.resolution = settings.resolution;
    if (spec.supports_audio) {
      payload.generate_audio = settings.generate_audio;
      if (settings.generate_audio) {
        payload.audio_dialogue = settings.audio_dialogue.trim();
        payload.audio_sfx = settings.audio_sfx.trim();
        payload.audio_ambience = settings.audio_ambience.trim();
      }
    }
    if (spec.supports_seed && settings.seed.trim() !== "") {
      payload.seed = Number(settings.seed.trim());
    }

    if (mode === "image_to_video" && media.imageAsset) {
      payload.image_asset_id = media.imageAsset.id;
    }
    if (mode === "first_frame_to_video" && media.firstFrameAsset) {
      payload.first_frame_asset_id = media.firstFrameAsset.id;
    }
    if (mode === "first_and_last_frame_to_video") {
      payload.first_frame_asset_id = media.firstFrameAsset?.id;
      payload.last_frame_asset_id = media.lastFrameAsset?.id;
    }
    if (mode === "ingredients_to_video") {
      payload.reference_asset_ids = media.referenceAssets.map((r) => ({
        asset_id: r.asset.id,
        reference_type: r.reference_type,
      }));
    }
    if (mode === "video_extension") {
      if (media.sourceGeneration) {
        payload.source_generation_id = media.sourceGeneration.job.id;
        payload.source_video_output_index = media.sourceGeneration.outputIndex;
      } else if (media.sourceVideoAsset) {
        payload.source_video_asset_id = media.sourceVideoAsset.id;
      }
    }

    setSubmitting(true);
    try {
      const res = await apiFetch<{
        job: GenerationJob;
        rate_limit: RateLimitStatus;
      }>("/api/generate", {
        method: "POST",
        body: JSON.stringify(payload),
      });

      cooldown.applyServerRateLimit(res.rate_limit, true);
      setVideos((prev) => [res.job, ...prev]);
      loadPromptHistory();
      notify("success", "Generation started! 30-second cooldown timer active.");
    } catch (err) {
      if (err instanceof ApiError) {
        if (err.status === 429) {
          cooldown.applyCooldownHint(
            err.remainingSeconds || 30,
            err.cooldownExpiresAt,
            err.rateLimit
          );
        }
        if (err.fields) setFieldErrors(err.fields);
        setFormError(err.message);
        notify("error", err.message);
      } else {
        const msg = "Unexpected network error starting generation.";
        setFormError(msg);
        notify("error", msg);
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleRegenerate = async (job: GenerationJob) => {
    setFormError(null);
    try {
      const res = await apiFetch<{
        job: GenerationJob;
        rate_limit: RateLimitStatus;
      }>(`/api/videos/${job.id}/regenerate`, {
        method: "POST",
        body: JSON.stringify({}),
      });
      cooldown.applyServerRateLimit(res.rate_limit, true);
      setVideos((prev) => [res.job, ...prev]);
      notify("success", "Regeneration started!");
    } catch (err) {
      if (err instanceof ApiError) {
        if (err.status === 429) {
          cooldown.applyCooldownHint(
            err.remainingSeconds || 30,
            err.cooldownExpiresAt,
            err.rateLimit
          );
        }
        notify("error", err.message);
      } else {
        const msg = err instanceof Error ? err.message : "Unexpected error starting regeneration.";
        notify("error", msg);
      }
    }
  };

  const requestDeleteVideo = (job: GenerationJob) => {
    setConfirmDialog({
      title: "Delete Generation?",
      message: `Are you sure you want to permanently delete "${job.prompt.slice(0, 70)}" and its generated MP4 files?`,
      confirmLabel: "Delete Video",
      action: async () => {
        await apiFetch(`/api/videos/${job.id}`, { method: "DELETE" });
        setVideos((prev) => prev.filter((v) => v.id !== job.id));
        notify("success", "Video deleted.");
      },
    });
  };

  const requestDeleteProject = (proj: Project) => {
    setConfirmDialog({
      title: `Delete Project "${proj.name}"?`,
      message:
        "Deleting this project will remove its storyboard scenes. Generated clips will remain safely in My Videos as unassigned.",
      confirmLabel: "Delete Project",
      action: async () => {
        await apiFetch(`/api/projects/${proj.id}`, { method: "DELETE" });
        setProjects((prev) => prev.filter((p) => p.id !== proj.id));
        if (selectedProjectId === proj.id) setSelectedProjectId("");
        loadVideos();
        notify("success", `Project "${proj.name}" deleted.`);
      },
    });
  };

  const requestDeleteAsset = (asset: MediaAsset) => {
    setConfirmDialog({
      title: `Delete Asset "${asset.original_name}"?`,
      message: "This will permanently remove the uploaded media file from storage.",
      confirmLabel: "Delete Asset",
      action: async () => {
        await apiFetch(`/api/assets/${asset.id}`, { method: "DELETE" });
        setAssets((prev) => prev.filter((a) => a.id !== asset.id));
        notify("success", "Asset deleted.");
      },
    });
  };

  const handleAssignProject = async (jobId: string, projectId: string | null) => {
    try {
      const res = await apiFetch<{ video: GenerationJob }>(`/api/videos/${jobId}`, {
        method: "PATCH",
        body: JSON.stringify({ project_id: projectId }),
      });
      setVideos((prev) => prev.map((v) => (v.id === jobId ? res.video : v)));
      if (playerTarget && playerTarget.job.id === jobId) {
        setPlayerTarget({ ...playerTarget, job: res.video });
      }
      loadProjects();
      notify("success", "Project assignment updated.");
    } catch (err: any) {
      notify("error", err?.message || "Could not update project.");
    }
  };

  const handleCreateProject = async (
    name: string,
    description = "",
    color = "#7c3aed"
  ): Promise<Project> => {
    const res = await apiFetch<{ project: Project }>("/api/projects", {
      method: "POST",
      body: JSON.stringify({ name, description, color }),
    });
    setProjects((prev) => [res.project, ...prev]);
    notify("success", `Project "${res.project.name}" created.`);
    return res.project;
  };

  const handleUpdateProject = async (
    id: string,
    name: string,
    description: string,
    color: string
  ) => {
    const res = await apiFetch<{ project: Project }>(`/api/projects/${id}`, {
      method: "PATCH",
      body: JSON.stringify({ name, description, color }),
    });
    setProjects((prev) => prev.map((p) => (p.id === id ? { ...p, ...res.project } : p)));
    notify("success", "Project updated.");
  };

  const handleLoadBlueprint = (bp: StudioBlueprint) => {
    setMode(bp.mode);
    setPrompt(bp.prompt);
    setEnhancedOriginals(null);
    setSettings((prev) => ({
      ...prev,
      model_key: bp.model_key,
      aspect_ratio: bp.aspect_ratio,
      duration_seconds: bp.duration_seconds,
      resolution: bp.resolution,
      generate_audio: bp.generate_audio,
      negative_prompt: bp.negative_prompt,
    }));
    setActiveSection("create");
    notify("success", `Loaded "${bp.title}" blueprint into studio.`);
  };

  const handleSendToEditor = (jobs: GenerationJob[], index = 0) => {
    const newClips: EditorClip[] = [];
    for (const job of jobs) {
      const out = job.outputs[index] || job.outputs[0];
      if (!out) continue;
      const dur = Number(out.duration_seconds || job.duration_seconds || 8);
      newClips.push({
        uid: `${job.id}_${out.index}_${Date.now()}_${Math.random()}`,
        title: job.prompt.slice(0, 36) || "Veo Clip",
        source_type: "generation",
        source_id: job.id,
        output_index: out.index,
        video_url: out.video_url,
        thumbnail_url: out.thumbnail_url,
        source_duration: dur,
        trim_start: 0,
        trim_end: dur,
        volume: 1,
        mute_audio: false,
      });
    }
    if (newClips.length > 0) {
      setTimelineClips((prev) => [...prev, ...newClips]);
      setActiveSection("editor");
      notify("success", `Added ${newClips.length} clip(s) to Video Editor timeline.`);
    }
  };

  const completedJobs = videos.filter((v) => v.status === "completed");

  return (
    <div className="min-h-screen text-zinc-100 studio-grid-bg flex flex-col lg:flex-row">
      <Sidebar
        activeSection={activeSection}
        onSelectSection={setActiveSection}
        user={user}
        onOpenAuth={() => setAuthModalOpen(true)}
        onLogout={async () => {
          await logout();
          cooldown.syncFromServer();
          notify("success", "Signed out.");
        }}
        rateLimit={cooldown.status}
        remainingSeconds={cooldown.remainingSeconds}
        settings={providerSettings}
        videoCount={videos.length}
        mobileOpen={mobileMenuOpen}
        onCloseMobile={() => setMobileMenuOpen(false)}
      />

      <div className="flex min-w-0 flex-1 flex-col">
        <MobileHeader
          onOpenMenu={() => setMobileMenuOpen(true)}
          remainingSeconds={cooldown.remainingSeconds}
        />

        <main className="mx-auto w-full max-w-[1440px] flex-1 px-4 py-6 sm:px-6 lg:px-8 lg:py-8">
          {activeSection === "create" && (
            <CreateWorkspace
              mode={mode}
              onChangeMode={setMode}
              prompt={prompt}
              onChangePrompt={setPrompt}
              selectedCamera={selectedCamera}
              onSelectCamera={handleSelectCamera}
              settings={settings}
              onChangeSettings={setSettings}
              media={media}
              onChangeMedia={setMedia}
              selectedProjectId={selectedProjectId}
              onChangeProjectId={setSelectedProjectId}
              projects={projects}
              characters={characters}
              onQuickCreateProject={(n) => handleCreateProject(n)}
              assets={assets}
              videos={videos}
              promptHistory={promptHistory}
              onRefreshHistory={loadPromptHistory}
              onDeleteHistoryItem={async (id) => {
                try {
                  await apiFetch(`/api/prompts/history/${id}`, { method: "DELETE" });
                  setPromptHistory((prev) => prev.filter((p) => p.id !== id));
                } catch (err: any) {
                  notify("error", err?.message || "Could not delete prompt history item.");
                }
              }}
              onClearHistory={() =>
                setConfirmDialog({
                  title: "Clear Prompt History?",
                  message: "Remove all saved prompts and enhanced refinements from your prompt history?",
                  confirmLabel: "Clear All",
                  action: async () => {
                    await apiFetch("/api/prompts/history", { method: "DELETE" });
                    setPromptHistory([]);
                    notify("success", "Prompt history cleared.");
                  },
                })
              }
              onEnhancePrompt={handleEnhancePrompt}
              enhancingPrompt={enhancingPrompt}
              onUploadImage={handleUploadImage}
              onUploadVideo={handleUploadVideo}
              onUploadMaskDataUrl={handleUploadMaskDataUrl}
              onUseCharacter={handleUseCharacter}
              onOpenCharactersView={() => setActiveSection("characters")}
              onOpenVideoEditor={() => setActiveSection("editor")}
              onOpenPromptLibrary={() => setActiveSection("library")}
              onGenerate={handleGenerate}
              submitting={submitting}
              formError={formError}
              fieldErrors={fieldErrors}
              rateLimit={cooldown.status}
              remainingSeconds={cooldown.remainingSeconds}
              cooldownActive={cooldown.cooldownActive}
              concurrentLimitReached={cooldown.concurrentLimitReached}
              dailyLimitReached={cooldown.dailyLimitReached}
              isBlocked={cooldown.isBlocked}
              providerSettings={providerSettings}
              loadingVideos={initialLoading}
              onOpenSettings={() => setActiveSection("settings")}
              onPlayVideo={(job, index = 0) => setPlayerTarget({ job, index })}
              onRequestDeleteVideo={requestDeleteVideo}
              onRegenerateVideo={handleRegenerate}
              onCopyLink={() => notify("success", "Video link copied to clipboard.")}
            />
          )}

          {activeSection === "characters" && (
            <CharactersView
              characters={characters}
              assets={assets}
              onUploadImage={handleUploadImage}
              onCreateCharacter={async (payload) => {
                const res = await apiFetch<{ character: CharacterProfile }>("/api/characters", {
                  method: "POST",
                  body: JSON.stringify(payload),
                });
                setCharacters((prev) => [res.character, ...prev]);
                notify("success", `Character "${res.character.name}" saved.`);
                return res.character;
              }}
              onUpdateCharacter={async (id, payload) => {
                const res = await apiFetch<{ character: CharacterProfile }>(`/api/characters/${id}`, {
                  method: "PATCH",
                  body: JSON.stringify(payload),
                });
                setCharacters((prev) => prev.map((c) => (c.id === id ? res.character : c)));
                notify("success", `Updated "${res.character.name}".`);
                return res.character;
              }}
              onDeleteCharacter={async (id) => {
                setConfirmDialog({
                  title: "Delete Character Profile?",
                  message: "Remove this saved character profile? Uploaded images remain in Assets.",
                  confirmLabel: "Delete Character",
                  action: async () => {
                    await apiFetch(`/api/characters/${id}`, { method: "DELETE" });
                    setCharacters((prev) => prev.filter((c) => c.id !== id));
                    notify("success", "Character deleted.");
                  },
                });
              }}
              onUseCharacterInStudio={handleUseCharacter}
            />
          )}

          {activeSection === "scenes" && (
            <SceneBuilderView
              projects={projects}
              characters={characters}
              assets={assets}
              preferredProjectId={sceneBuilderProjectId}
              onCreateProject={(n, d) => handleCreateProject(n, d)}
              onUploadImage={handleUploadImage}
              rateLimit={cooldown.status}
              remainingSeconds={cooldown.remainingSeconds}
              cooldownActive={cooldown.cooldownActive}
              concurrentLimitReached={cooldown.concurrentLimitReached}
              dailyLimitReached={cooldown.dailyLimitReached}
              isBlocked={cooldown.isBlocked}
              onGenerationAccepted={(job, rl) => {
                cooldown.applyServerRateLimit(rl, true);
                setVideos((prev) => [job, ...prev]);
              }}
              onCooldownRejected={(sec, exp, rl) =>
                cooldown.applyCooldownHint(sec, exp, rl)
              }
              onSendScenesToEditor={(jobs) => handleSendToEditor(jobs, 0)}
              onNotify={notify}
            />
          )}

          {activeSection === "editor" && (
            <VideoEditorView
              timelineClips={timelineClips}
              onChangeTimelineClips={setTimelineClips}
              completedJobs={completedJobs}
              assets={assets}
              onUploadVideo={handleUploadVideo}
              onUploadAudio={handleUploadAudio}
              onNotify={notify}
            />
          )}

          {activeSection === "library" && (
            <PromptLibraryView
              customTemplates={customTemplates}
              onCreateTemplate={async (payload) => {
                const res = await apiFetch<{ template: PromptTemplate }>("/api/prompt-templates", {
                  method: "POST",
                  body: JSON.stringify(payload),
                });
                setCustomTemplates((prev) => [res.template, ...prev]);
                notify("success", "Template saved to Prompt Library.");
              }}
              onDeleteTemplate={async (id) => {
                setConfirmDialog({
                  title: "Delete Prompt Template?",
                  message: "Remove this custom prompt template from your library?",
                  confirmLabel: "Delete Template",
                  action: async () => {
                    await apiFetch(`/api/prompt-templates/${id}`, { method: "DELETE" });
                    setCustomTemplates((prev) => prev.filter((t) => t.id !== id));
                    notify("success", "Template deleted.");
                  },
                });
              }}
              onUseTemplate={(tpl) => {
                setMode(tpl.mode);
                setPrompt(tpl.prompt);
                setEnhancedOriginals(null);
                setSelectedCamera(tpl.camera_preset || "");
                setSettings((prev) => ({
                  ...prev,
                  aspect_ratio: tpl.aspect_ratio,
                  negative_prompt: tpl.negative_prompt,
                }));
                setActiveSection("create");
                notify("success", `Loaded template "${tpl.title}".`);
              }}
            />
          )}

          {activeSection === "explore" && (
            <ExploreView onLoadBlueprint={handleLoadBlueprint} />
          )}

          {activeSection === "videos" && (
            <MyVideosView
              videos={videos}
              projects={projects}
              loading={initialLoading}
              onRefresh={loadVideos}
              onPlay={(job, index = 0) => setPlayerTarget({ job, index })}
              onRequestDelete={requestDeleteVideo}
              onRegenerate={handleRegenerate}
              onCopyLink={() => notify("success", "Video link copied to clipboard.")}
              onNotify={notify}
              cooldownSeconds={cooldown.remainingSeconds}
              isBlocked={cooldown.isBlocked}
            />
          )}

          {activeSection === "projects" && (
            <ProjectsView
              projects={projects}
              videos={videos}
              loading={initialLoading}
              onCreateProject={handleCreateProject}
              onUpdateProject={handleUpdateProject}
              onRequestDeleteProject={requestDeleteProject}
              onAssignVideoToProject={handleAssignProject}
              onCreateInProject={(projId) => {
                setSelectedProjectId(projId);
                setActiveSection("create");
              }}
              onOpenSceneBuilder={(projId) => {
                setSceneBuilderProjectId(projId);
                setActiveSection("scenes");
              }}
              onPlay={(job, index = 0) => setPlayerTarget({ job, index })}
              onRequestDeleteVideo={requestDeleteVideo}
              onRegenerateVideo={handleRegenerate}
              onCopyLink={() => notify("success", "Video link copied to clipboard.")}
              onNotify={notify}
              cooldownSeconds={cooldown.remainingSeconds}
              isBlocked={cooldown.isBlocked}
            />
          )}

          {activeSection === "assets" && (
            <AssetsView
              assets={assets}
              loading={initialLoading}
              onUploadImage={handleUploadImage}
              onUploadVideo={handleUploadVideo}
              onRequestDeleteAsset={requestDeleteAsset}
              onUseImageAsset={(asset, target) => {
                if (target === "image") {
                  setMode("image_to_video");
                  setMedia((m) => ({ ...m, imageAsset: asset }));
                } else if (target === "first_frame") {
                  setMode("first_frame_to_video");
                  setMedia((m) => ({ ...m, firstFrameAsset: asset }));
                } else {
                  setMode("ingredients_to_video");
                  setMedia((m) => ({
                    ...m,
                    referenceAssets: [
                      ...m.referenceAssets,
                      { asset, reference_type: "asset" as const },
                    ].slice(0, 3),
                  }));
                }
                setActiveSection("create");
              }}
              onUseVideoAsset={(asset) => {
                setMode("video_extension");
                setMedia((m) => ({ ...m, sourceVideoAsset: asset, sourceGeneration: null }));
                setActiveSection("create");
              }}
            />
          )}

          {activeSection === "settings" && (
            <SettingsView
              settings={providerSettings}
              preferences={preferences}
              rateLimit={cooldown.status}
              user={user}
              onOpenAuth={() => setAuthModalOpen(true)}
              onUpdateProfileName={async (name) => {
                await updateProfileName(name);
                notify("success", "User profile updated.");
              }}
              onSettingsUpdated={setProviderSettings}
              onPreferencesUpdated={handlePreferencesUpdated}
              onNotify={notify}
            />
          )}

          {activeSection === "help" && (
            <HelpView settings={providerSettings} rateLimit={cooldown.status} />
          )}
        </main>
      </div>

      {/* Cinema Video Player Modal */}
      <VideoPlayerModal
        job={playerTarget?.job || null}
        initialIndex={playerTarget?.index || 0}
        projects={projects}
        onClose={() => setPlayerTarget(null)}
        onAssignProject={handleAssignProject}
        onRequestDelete={requestDeleteVideo}
        onRegenerate={handleRegenerate}
        onUseForExtension={(job, index) => {
          setMode("video_extension");
          setMedia((m) => ({
            ...m,
            sourceGeneration: { job, outputIndex: index },
            sourceVideoAsset: null,
          }));
          setActiveSection("create");
        }}
        onUseForEditing={(job, index) => handleSendToEditor([job], index)}
        onCopyLink={() => notify("success", "Video link copied to clipboard.")}
        cooldownSeconds={cooldown.remainingSeconds}
        isBlocked={cooldown.isBlocked}
      />

      {/* Auth Modal */}
      <AuthModal
        open={authModalOpen}
        onClose={() => setAuthModalOpen(false)}
        onLogin={async (email, password) => {
          const res = await login(email, password);
          cooldown.applyServerRateLimit(res.rate_limit, true);
          notify("success", `Welcome back, ${res.user.name}`);
        }}
        onRegister={async (name, email, password) => {
          const res = await register(name, email, password);
          cooldown.applyServerRateLimit(res.rate_limit, true);
          notify("success", `Account created for ${res.user.name}`);
        }}
      />

      {/* Reusable Confirmation Dialog */}
      <ConfirmDialog
        open={Boolean(confirmDialog)}
        title={confirmDialog?.title || ""}
        message={confirmDialog?.message || ""}
        confirmLabel={confirmDialog?.confirmLabel || "Confirm"}
        loading={confirmBusy}
        onCancel={() => {
          if (!confirmBusy) setConfirmDialog(null);
        }}
        onConfirm={async () => {
          if (!confirmDialog) return;
          setConfirmBusy(true);
          try {
            await confirmDialog.action();
            setConfirmDialog(null);
          } catch (err: any) {
            notify("error", err?.message || "Action failed.");
          } finally {
            setConfirmBusy(false);
          }
        }}
      />

      {toast && (
        <div
          role="status"
          className={`fixed bottom-5 right-5 z-50 flex max-w-sm items-center gap-2.5 rounded-xl border px-4 py-3 text-xs font-medium shadow-2xl backdrop-blur-xl ${
            toast.type === "error"
              ? "border-rose-500/45 bg-[#190b10]/95 text-rose-100"
              : "border-emerald-500/40 bg-[#081611]/95 text-emerald-100"
          }`}
        >
          {toast.type === "error" ? (
            <AlertCircle className="h-4 w-4 shrink-0 text-rose-400" />
          ) : (
            <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
          )}
          <span className="flex-1">{toast.message}</span>
          <button
            type="button"
            onClick={() => setToast(null)}
            className="rounded p-0.5 text-zinc-400 hover:text-white"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}
    </div>
  );
}

export default App;
