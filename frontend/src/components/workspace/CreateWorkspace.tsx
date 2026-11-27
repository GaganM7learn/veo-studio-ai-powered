import React, { useRef, useState } from "react";
import {
  AlertCircle,
  Clock,
  FolderPlus,
  ImagePlus,
  KeyRound,
  Layers,
  Loader2,
  Sparkles,
} from "lucide-react";
import { EXAMPLE_PROMPTS, getCapabilitySpec } from "../../data/capabilities";
import { CameraPreset } from "../../data/flowPresets";
import {
  CharacterProfile,
  GenerationJob,
  GenerationMode,
  MediaAsset,
  Project,
  PromptHistoryItem,
  PublicSettings,
  RateLimitStatus,
} from "../../types";
import { VideoGallery } from "../gallery/VideoGallery";
import { CooldownBanner } from "./CooldownBanner";
import { MediaInputs, ModeMediaState } from "./MediaInputs";
import { ModeSelector } from "./ModeSelector";
import { PromptEditor } from "./PromptEditor";
import { GenerationSettingsState, SettingsPanel } from "./SettingsPanel";

interface CreateWorkspaceProps {
  mode: GenerationMode;
  onChangeMode: (mode: GenerationMode) => void;
  prompt: string;
  onChangePrompt: (prompt: string) => void;
  selectedCamera: string;
  onSelectCamera: (preset: CameraPreset) => void;
  settings: GenerationSettingsState;
  onChangeSettings: (settings: GenerationSettingsState) => void;
  media: ModeMediaState;
  onChangeMedia: (media: ModeMediaState) => void;
  selectedProjectId: string;
  onChangeProjectId: (id: string) => void;
  projects: Project[];
  characters: CharacterProfile[];
  onQuickCreateProject: (name: string) => Promise<Project>;
  assets: MediaAsset[];
  videos: GenerationJob[];
  promptHistory: PromptHistoryItem[];
  onRefreshHistory: () => void;
  onDeleteHistoryItem: (id: string) => void;
  onClearHistory: () => void;
  onEnhancePrompt: () => Promise<string | null>;
  enhancingPrompt: boolean;
  onUploadImage: (file: File) => Promise<MediaAsset>;
  onUploadVideo: (file: File) => Promise<MediaAsset>;
  onUploadMaskDataUrl: (dataUrl: string) => Promise<MediaAsset>;
  onUseCharacter: (character: CharacterProfile) => void;
  onOpenCharactersView: () => void;
  onOpenVideoEditor: () => void;
  onOpenPromptLibrary: () => void;
  onGenerate: () => Promise<void>;
  submitting: boolean;
  formError: string | null;
  fieldErrors: Record<string, string>;
  rateLimit: RateLimitStatus;
  remainingSeconds: number;
  cooldownActive: boolean;
  concurrentLimitReached: boolean;
  dailyLimitReached: boolean;
  isBlocked: boolean;
  providerSettings: PublicSettings | null;
  loadingVideos?: boolean;
  onOpenSettings: () => void;
  onPlayVideo: (job: GenerationJob, index?: number) => void;
  onRequestDeleteVideo: (job: GenerationJob) => void;
  onRegenerateVideo: (job: GenerationJob) => Promise<void>;
  onCopyLink: (url: string) => void;
}

export const CreateWorkspace: React.FC<CreateWorkspaceProps> = ({
  mode,
  onChangeMode,
  prompt,
  onChangePrompt,
  selectedCamera,
  onSelectCamera,
  settings,
  onChangeSettings,
  media,
  onChangeMedia,
  selectedProjectId,
  onChangeProjectId,
  projects,
  characters,
  onQuickCreateProject,
  assets,
  videos,
  promptHistory,
  onRefreshHistory,
  onDeleteHistoryItem,
  onClearHistory,
  onEnhancePrompt,
  enhancingPrompt,
  onUploadImage,
  onUploadVideo,
  onUploadMaskDataUrl,
  onUseCharacter,
  onOpenCharactersView,
  onOpenVideoEditor,
  onOpenPromptLibrary,
  onGenerate,
  submitting,
  formError,
  fieldErrors,
  rateLimit,
  remainingSeconds,
  cooldownActive,
  concurrentLimitReached,
  dailyLimitReached,
  isBlocked,
  providerSettings,
  loadingVideos = false,
  onOpenSettings,
  onPlayVideo,
  onRequestDeleteVideo,
  onRegenerateVideo,
  onCopyLink,
}) => {
  const quickImageRef = useRef<HTMLInputElement | null>(null);
  const quickRefsRef = useRef<HTMLInputElement | null>(null);
  const [quickUploading, setQuickUploading] = useState<null | "img" | "refs">(null);
  const [quickUploadError, setQuickUploadError] = useState<string | null>(null);
  const [newProjName, setNewProjName] = useState("");
  const [newProjError, setNewProjError] = useState<string | null>(null);
  const [showNewProj, setShowNewProj] = useState(false);

  const completedJobs = videos.filter((v) => v.status === "completed");
  const recentVideos = videos.slice(0, 6);

  const handleModeSelect = (nextMode: GenerationMode) => {
    onChangeMode(nextMode);
    const spec = getCapabilitySpec(
      settings.model_key,
      nextMode,
      rateLimit.max_outputs_per_request
    );
    const nextRes = spec.resolutions.includes(settings.resolution)
      ? settings.resolution
      : spec.resolutions[0] || "720p";
    const allowedDur =
      spec.resolution_duration_rules?.[nextRes] ?? spec.durations;
    const nextDur =
      allowedDur.length > 0
        ? allowedDur.includes(settings.duration_seconds)
          ? settings.duration_seconds
          : allowedDur[allowedDur.length - 1]
        : settings.duration_seconds;

    onChangeSettings({
      ...settings,
      resolution: nextRes,
      duration_seconds: nextDur,
      number_of_outputs: Math.min(settings.number_of_outputs, spec.max_outputs),
    });
  };

  const handleQuickImageUpload = async (files: FileList | null) => {
    if (!files || !files[0]) return;
    setQuickUploading("img");
    setQuickUploadError(null);
    try {
      const asset = await onUploadImage(files[0]);
      if (mode === "first_frame_to_video") {
        onChangeMedia({ ...media, firstFrameAsset: asset });
      } else if (mode === "first_and_last_frame_to_video") {
        if (!media.firstFrameAsset) {
          onChangeMedia({ ...media, firstFrameAsset: asset });
        } else {
          onChangeMedia({ ...media, lastFrameAsset: asset });
        }
      } else {
        handleModeSelect("image_to_video");
        onChangeMedia({ ...media, imageAsset: asset });
      }
    } catch (err: any) {
      setQuickUploadError(err?.message || "Image upload failed.");
    } finally {
      setQuickUploading(null);
    }
  };

  const handleQuickReferenceUpload = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setQuickUploading("refs");
    setQuickUploadError(null);
    try {
      const picked = Array.from(files).slice(0, 3);
      const uploaded: { asset: MediaAsset; reference_type: "asset" | "style" }[] = [];
      for (const f of picked) {
        const asset = await onUploadImage(f);
        uploaded.push({ asset, reference_type: "asset" });
      }
      handleModeSelect("ingredients_to_video");
      onChangeMedia({
        ...media,
        referenceAssets: [...media.referenceAssets, ...uploaded].slice(0, 3),
      });
    } catch (err: any) {
      setQuickUploadError(err?.message || "Reference image upload failed.");
    } finally {
      setQuickUploading(null);
    }
  };

  const handleExampleSelect = (ex: (typeof EXAMPLE_PROMPTS)[number]) => {
    handleModeSelect(ex.mode);
    onChangePrompt(ex.prompt);
    if (ex.negative_prompt !== undefined) {
      onChangeSettings({ ...settings, negative_prompt: ex.negative_prompt });
    }
  };

  const handleCreateProject = async (e: React.FormEvent) => {
    e.preventDefault();
    setNewProjError(null);
    if (newProjName.trim().length < 2) {
      setNewProjError("Project name must be at least 2 characters.");
      return;
    }
    try {
      const created = await onQuickCreateProject(newProjName.trim());
      onChangeProjectId(created.id);
      setNewProjName("");
      setShowNewProj(false);
    } catch (err: any) {
      setNewProjError(err?.message || "Failed to create project.");
    }
  };

  return (
    <div className="space-y-8">
      {/* Header Row */}
      <div className="flex flex-col justify-between gap-4 border-b border-white/[0.06] pb-6 md:flex-row md:items-end">
        <div className="space-y-1.5">
          <div className="inline-flex items-center gap-2 rounded-full border border-violet-500/30 bg-violet-500/10 px-3 py-1 text-[11px] font-medium text-violet-300">
            <Sparkles className="h-3 w-3" />
            <span>Google Veo 3.1 Production Studio</span>
          </div>
          <h1 className="font-display text-2xl sm:text-3xl lg:text-4xl font-bold tracking-tight text-white">
            Create something{" "}
            <span className="bg-gradient-to-r from-violet-400 via-indigo-300 to-blue-400 bg-clip-text text-transparent">
              extraordinary
            </span>
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Assign generation to project"
            value={selectedProjectId}
            onChange={(e) => onChangeProjectId(e.target.value)}
            className="rounded-xl border border-white/10 bg-[#0d1018] px-3 py-2 text-xs text-zinc-200 focus:border-violet-500 focus:outline-none"
          >
            <option value="">No Project (Workspace Default)</option>
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                Project: {p.name}
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={() => setShowNewProj((v) => !v)}
            className="flex items-center gap-1.5 rounded-xl border border-white/10 bg-white/[0.03] px-3 py-2 text-xs font-medium text-zinc-300 hover:bg-white/[0.08] hover:text-white"
          >
            <FolderPlus className="h-3.5 w-3.5 text-violet-400" />
            <span>New Project</span>
          </button>
        </div>
      </div>

      {showNewProj && (
        <form
          onSubmit={handleCreateProject}
          className="space-y-2 rounded-2xl border border-violet-500/30 bg-[#0c101a] p-3"
        >
          <div className="flex flex-wrap items-center gap-2">
            <input
              type="text"
              value={newProjName}
              onChange={(e) => setNewProjName(e.target.value)}
              placeholder="Enter new project name (e.g., Launch Film 2026)..."
              className="flex-1 min-w-[200px] rounded-xl border border-white/10 bg-black/40 px-3 py-2 text-xs text-white placeholder-zinc-500 focus:border-violet-500 focus:outline-none"
            />
            <button
              type="submit"
              className="rounded-xl bg-violet-600 px-4 py-2 text-xs font-semibold text-white hover:bg-violet-500"
            >
              Create
            </button>
            <button
              type="button"
              onClick={() => {
                setShowNewProj(false);
                setNewProjError(null);
              }}
              className="rounded-xl border border-white/10 px-3 py-2 text-xs text-zinc-400 hover:text-white"
            >
              Cancel
            </button>
          </div>
          {newProjError && <p className="text-xs text-rose-400">{newProjError}</p>}
        </form>
      )}

      {!providerSettings?.provider_configured && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-500/35 bg-amber-500/10 px-4 py-3 text-xs text-amber-100">
          <div className="flex items-center gap-2.5">
            <KeyRound className="h-4 w-4 shrink-0 text-amber-400" />
            <span>
              Google Cloud Vertex AI & Cloud Storage are not configured yet. Set{" "}
              <code className="rounded bg-black/40 px-1.5 py-0.5 font-mono text-amber-300">
                GOOGLE_CLOUD_PROJECT
              </code>
              ,{" "}
              <code className="rounded bg-black/40 px-1.5 py-0.5 font-mono text-amber-300">
                GCS_BUCKET_NAME
              </code>
              , and your Google Cloud credentials in{" "}
              <code className="rounded bg-black/40 px-1.5 py-0.5 font-mono text-amber-300">
                backend/.env
              </code>{" "}
              or Settings before generating videos.
            </span>
          </div>
          <button
            type="button"
            onClick={onOpenSettings}
            className="rounded-lg bg-amber-500 px-3 py-1.5 font-semibold text-black hover:bg-amber-400"
          >
            Open Settings
          </button>
        </div>
      )}

      {/* Main Studio Grid */}
      <div className="grid gap-6 lg:grid-cols-12">
        <div className="space-y-5 lg:col-span-7 xl:col-span-8">
          <ModeSelector selectedMode={mode} onSelectMode={handleModeSelect} />

          {mode !== "video_editing" && (
            <PromptEditor
              prompt={prompt}
              onChangePrompt={onChangePrompt}
              mode={mode}
              onSelectExample={handleExampleSelect}
              onEnhancePrompt={onEnhancePrompt}
              enhancing={enhancingPrompt}
              history={promptHistory}
              onRefreshHistory={onRefreshHistory}
              onDeleteHistoryItem={onDeleteHistoryItem}
              onClearHistory={onClearHistory}
              selectedCamera={selectedCamera}
              onSelectCamera={onSelectCamera}
              onOpenPromptLibrary={onOpenPromptLibrary}
              error={fieldErrors.prompt}
            />
          )}

          <MediaInputs
            mode={mode}
            editOperation={settings.edit_operation}
            onChangeEditOperation={(op) =>
              onChangeSettings({ ...settings, edit_operation: op })
            }
            media={media}
            onChangeMedia={onChangeMedia}
            assets={assets}
            characters={characters}
            completedJobs={completedJobs}
            onUploadImage={onUploadImage}
            onUploadVideo={onUploadVideo}
            onUploadMaskDataUrl={onUploadMaskDataUrl}
            onUseCharacter={onUseCharacter}
            onOpenCharactersView={onOpenCharactersView}
            onOpenVideoEditor={onOpenVideoEditor}
            errors={fieldErrors}
          />

          {quickUploadError && (
            <div
              role="alert"
              className="flex items-start gap-2.5 rounded-xl border border-rose-500/45 bg-rose-500/10 px-4 py-3 text-xs font-medium text-rose-200"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
              <span>{quickUploadError}</span>
            </div>
          )}

          {formError && (
            <div
              role="alert"
              className="flex items-start gap-2.5 rounded-xl border border-rose-500/45 bg-rose-500/10 px-4 py-3 text-xs font-medium text-rose-200"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
              <span>{formError}</span>
            </div>
          )}

          {mode !== "video_editing" && (
            <>
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-white/[0.08] bg-[#0b0e16] p-3.5">
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    ref={quickImageRef}
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    className="hidden"
                    onChange={(e) => {
                      handleQuickImageUpload(e.target.files);
                      e.target.value = "";
                    }}
                  />
                  <button
                    type="button"
                    disabled={quickUploading !== null}
                    onClick={() => quickImageRef.current?.click()}
                    className="flex items-center gap-2 rounded-xl border border-white/10 bg-white/[0.04] px-3.5 py-2.5 text-xs font-medium text-zinc-200 transition hover:border-blue-500/40 hover:bg-blue-500/10 hover:text-white disabled:opacity-50"
                  >
                    {quickUploading === "img" ? (
                      <Loader2 className="h-4 w-4 animate-spin text-blue-400" />
                    ) : (
                      <ImagePlus className="h-4 w-4 text-blue-400" />
                    )}
                    <span>Upload Image</span>
                  </button>

                  <input
                    ref={quickRefsRef}
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    multiple
                    className="hidden"
                    onChange={(e) => {
                      handleQuickReferenceUpload(e.target.files);
                      e.target.value = "";
                    }}
                  />
                  <button
                    type="button"
                    disabled={quickUploading !== null}
                    onClick={() => quickRefsRef.current?.click()}
                    className="flex items-center gap-2 rounded-xl border border-white/10 bg-white/[0.04] px-3.5 py-2.5 text-xs font-medium text-zinc-200 transition hover:border-violet-500/40 hover:bg-violet-500/10 hover:text-white disabled:opacity-50"
                  >
                    {quickUploading === "refs" ? (
                      <Loader2 className="h-4 w-4 animate-spin text-violet-400" />
                    ) : (
                      <Layers className="h-4 w-4 text-violet-400" />
                    )}
                    <span>Upload Reference Images</span>
                  </button>
                </div>

                <button
                  type="button"
                  onClick={onGenerate}
                  disabled={submitting || isBlocked}
                  className={`relative flex min-w-[205px] items-center justify-center gap-2 overflow-hidden rounded-xl px-6 py-3 text-sm font-semibold transition-all duration-200 ${
                    isBlocked
                      ? "cursor-not-allowed border border-amber-500/35 bg-zinc-900 text-amber-300"
                      : submitting
                      ? "cursor-wait bg-gradient-to-r from-violet-600 to-blue-600 text-white opacity-85"
                      : "bg-gradient-to-r from-violet-600 via-indigo-600 to-blue-600 text-white shadow-glow hover:brightness-110 active:scale-[0.99]"
                  }`}
                >
                  {cooldownActive && (
                    <span
                      className="absolute inset-y-0 left-0 bg-amber-500/15 transition-all duration-300"
                      style={{
                        width: `${
                          rateLimit.cooldown_seconds > 0
                            ? Math.min(100, (remainingSeconds / rateLimit.cooldown_seconds) * 100)
                            : 0
                        }%`,
                      }}
                    />
                  )}
                  <span className="relative z-10 flex items-center gap-2">
                    {submitting ? (
                      <>
                        <Loader2 className="h-4 w-4 animate-spin" />
                        <span>Submitting...</span>
                      </>
                    ) : cooldownActive ? (
                      <>
                        <Clock className="h-4 w-4 animate-pulse" />
                        <span>Generate Video ({remainingSeconds}s)</span>
                      </>
                    ) : concurrentLimitReached ? (
                      <>
                        <Clock className="h-4 w-4" />
                        <span>Max 2 Jobs Running</span>
                      </>
                    ) : dailyLimitReached ? (
                      <span>Daily Limit Reached</span>
                    ) : (
                      <>
                        <Sparkles className="h-4 w-4" />
                        <span>Generate Video</span>
                      </>
                    )}
                  </span>
                </button>
              </div>

              <CooldownBanner
                rateLimit={rateLimit}
                remainingSeconds={remainingSeconds}
                cooldownActive={cooldownActive}
                concurrentLimitReached={concurrentLimitReached}
                dailyLimitReached={dailyLimitReached}
              />
            </>
          )}
        </div>

        <div className="lg:col-span-5 xl:col-span-4">
          <SettingsPanel
            mode={mode}
            settings={settings}
            onChange={onChangeSettings}
            maxOutputsCap={rateLimit.max_outputs_per_request}
            errors={fieldErrors}
          />
        </div>
      </div>

      <VideoGallery
        title="Recent Generations"
        subtitle="Live progress updates automatically without affecting your generation cooldown."
        videos={recentVideos}
        loading={loadingVideos}
        onPlay={onPlayVideo}
        onRequestDelete={onRequestDeleteVideo}
        onRegenerate={onRegenerateVideo}
        onCopyLink={onCopyLink}
        cooldownSeconds={remainingSeconds}
        isBlocked={isBlocked}
      />
    </div>
  );
};
