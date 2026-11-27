import React, { useCallback, useEffect, useState } from "react";
import {
  AlertCircle,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Film,
  FolderPlus,
  Layers,
  Loader2,
  Plus,
  Save,
  Scissors,
  Sparkles,
  Trash2,
  Users,
} from "lucide-react";
import { apiFetch, ApiError } from "../../api/client";
import { CameraPreset } from "../../data/flowPresets";
import {
  CharacterProfile,
  GenerationJob,
  MediaAsset,
  ModelKey,
  Project,
  RateLimitStatus,
  SceneItem,
} from "../../types";
import { CameraControlsBar } from "../workspace/CameraControlsBar";
import { CooldownBanner } from "../workspace/CooldownBanner";

interface SceneBuilderViewProps {
  projects: Project[];
  characters: CharacterProfile[];
  assets: MediaAsset[];
  preferredProjectId?: string;
  onCreateProject: (name: string, description?: string) => Promise<Project>;
  onUploadImage: (file: File) => Promise<MediaAsset>;
  rateLimit: RateLimitStatus;
  remainingSeconds: number;
  cooldownActive: boolean;
  concurrentLimitReached: boolean;
  dailyLimitReached: boolean;
  isBlocked: boolean;
  onGenerationAccepted: (job: GenerationJob, rateLimit: RateLimitStatus) => void;
  onCooldownRejected: (sec: number, exp?: string | null, rl?: RateLimitStatus) => void;
  onSendScenesToEditor: (jobs: GenerationJob[]) => void;
  onNotify: (type: "success" | "error", msg: string) => void;
}

export const SceneBuilderView: React.FC<SceneBuilderViewProps> = ({
  projects,
  characters,
  assets,
  preferredProjectId,
  onCreateProject,
  onUploadImage,
  rateLimit,
  remainingSeconds,
  cooldownActive,
  concurrentLimitReached,
  dailyLimitReached,
  isBlocked,
  onGenerationAccepted,
  onCooldownRejected,
  onSendScenesToEditor,
  onNotify,
}) => {
  const [selectedProjectId, setSelectedProjectId] = useState<string>(
    preferredProjectId || projects[0]?.id || ""
  );
  const [scenes, setScenes] = useState<SceneItem[]>([]);
  const [activeSceneId, setActiveSceneId] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [uploadingRef, setUploadingRef] = useState(false);
  const [newProjName, setNewProjName] = useState("");
  const [showNewProj, setShowNewProj] = useState(false);

  const imageAssets = assets.filter((a) => a.kind === "image");

  useEffect(() => {
    if (preferredProjectId && projects.some((p) => p.id === preferredProjectId)) {
      setSelectedProjectId(preferredProjectId);
    }
  }, [preferredProjectId, projects]);

  useEffect(() => {
    if (projects.length === 0) {
      if (selectedProjectId) setSelectedProjectId("");
      return;
    }
    if (!selectedProjectId || !projects.some((p) => p.id === selectedProjectId)) {
      setSelectedProjectId(projects[0].id);
    }
  }, [projects, selectedProjectId]);

  const loadScenes = useCallback(async (projectId: string) => {
    if (!projectId) {
      setScenes([]);
      return;
    }
    setLoading(true);
    try {
      const res = await apiFetch<{ scenes: SceneItem[] }>(
        `/api/projects/${projectId}/scenes`
      );
      setScenes(res.scenes);
      setActiveSceneId((prev) =>
        res.scenes.some((s) => s.id === prev) ? prev : res.scenes[0]?.id || null
      );
    } catch (err: any) {
      onNotify("error", err?.message || "Failed to load project scenes.");
    } finally {
      setLoading(false);
    }
  }, [onNotify]);

  useEffect(() => {
    loadScenes(selectedProjectId);
  }, [selectedProjectId, loadScenes]);

  // Poll scenes whose linked generation is active
  const activeSceneJobsKey = scenes
    .filter(
      (s) =>
        s.generation &&
        ["queued", "processing", "downloading"].includes(s.generation.status)
    )
    .map((s) => s.id)
    .join(",");

  useEffect(() => {
    if (!activeSceneJobsKey || !selectedProjectId) return;
    const id = window.setInterval(() => {
      loadScenes(selectedProjectId);
    }, 3500);
    return () => window.clearInterval(id);
  }, [activeSceneJobsKey, selectedProjectId, loadScenes]);

  const activeScene = scenes.find((s) => s.id === activeSceneId) || null;

  const updateLocalScene = (patch: Partial<SceneItem>) => {
    if (!activeScene) return;
    setScenes((prev) =>
      prev.map((s) => (s.id === activeScene.id ? { ...s, ...patch } : s))
    );
  };

  const handleAddScene = async () => {
    if (!selectedProjectId) return;
    try {
      const res = await apiFetch<{ scene: SceneItem }>(
        `/api/projects/${selectedProjectId}/scenes`,
        {
          method: "POST",
          body: JSON.stringify({
            title: `Scene ${scenes.length + 1}`,
            prompt: "",
            mode: "text_to_video",
            model_key: "veo-3.1-quality",
            aspect_ratio: "16:9",
            resolution: "720p",
            duration_seconds: 8,
            generate_audio: true,
          }),
        }
      );
      setScenes((prev) => [...prev, res.scene]);
      setActiveSceneId(res.scene.id);
    } catch (err: any) {
      onNotify("error", err?.message || "Could not create scene.");
    }
  };

  const handleSaveScene = async (scene: SceneItem) => {
    setSaving(true);
    try {
      const res = await apiFetch<{ scene: SceneItem }>(
        `/api/projects/${scene.project_id}/scenes/${scene.id}`,
        {
          method: "PATCH",
          body: JSON.stringify({
            title: scene.title,
            prompt: scene.prompt,
            negative_prompt: scene.negative_prompt,
            mode: scene.mode,
            model_key: scene.model_key,
            aspect_ratio: scene.aspect_ratio,
            resolution: scene.resolution,
            duration_seconds: scene.duration_seconds,
            generate_audio: scene.generate_audio,
            camera_preset: scene.camera_preset,
            character_ids: scene.character_ids,
            reference_asset_ids: scene.reference_asset_ids,
          }),
        }
      );
      setScenes((prev) => prev.map((s) => (s.id === scene.id ? res.scene : s)));
      onNotify("success", `Saved "${res.scene.title}".`);
    } catch (err: any) {
      onNotify("error", err?.message || "Could not save scene.");
    } finally {
      setSaving(false);
    }
  };

  const handleReorder = async (index: number, direction: -1 | 1) => {
    const target = index + direction;
    if (target < 0 || target >= scenes.length || !selectedProjectId) return;
    const next = [...scenes];
    const [moved] = next.splice(index, 1);
    next.splice(target, 0, moved);
    setScenes(next);
    try {
      await apiFetch(`/api/projects/${selectedProjectId}/scenes/reorder`, {
        method: "POST",
        body: JSON.stringify({ scene_ids: next.map((s) => s.id) }),
      });
    } catch (err: any) {
      onNotify("error", err?.message || "Reorder failed.");
      loadScenes(selectedProjectId);
    }
  };

  const handleDeleteScene = async (sceneId: string) => {
    if (!selectedProjectId) return;
    try {
      await apiFetch(`/api/projects/${selectedProjectId}/scenes/${sceneId}`, {
        method: "DELETE",
      });
      const remaining = scenes.filter((s) => s.id !== sceneId);
      setScenes(remaining);
      if (activeSceneId === sceneId) {
        setActiveSceneId(remaining[0]?.id || null);
      }
      onNotify("success", "Scene removed.");
    } catch (err: any) {
      onNotify("error", err?.message || "Could not delete scene.");
    }
  };

  const handleGenerateScene = async (scene: SceneItem) => {
    if (!scene.prompt.trim()) {
      onNotify("error", "Enter a prompt for this scene before generating.");
      return;
    }
    setGenerating(true);
    try {
      // Persist latest edits first
      await apiFetch(`/api/projects/${scene.project_id}/scenes/${scene.id}`, {
        method: "PATCH",
        body: JSON.stringify({
          title: scene.title,
          prompt: scene.prompt,
          negative_prompt: scene.negative_prompt,
          mode: scene.mode,
          model_key: scene.model_key,
          aspect_ratio: scene.aspect_ratio,
          resolution: scene.resolution,
          duration_seconds: scene.duration_seconds,
          generate_audio: scene.generate_audio,
          camera_preset: scene.camera_preset,
          character_ids: scene.character_ids,
          reference_asset_ids: scene.reference_asset_ids,
        }),
      });

      const res = await apiFetch<{
        job: GenerationJob;
        rate_limit: RateLimitStatus;
        scene: SceneItem;
      }>(`/api/projects/${scene.project_id}/scenes/${scene.id}/generate`, {
        method: "POST",
        body: JSON.stringify({}),
      });
      onGenerationAccepted(res.job, res.rate_limit);
      setScenes((prev) =>
        prev.map((s) => (s.id === scene.id ? res.scene : s))
      );
      onNotify("success", `Generating "${scene.title}"!`);
    } catch (err) {
      if (err instanceof ApiError && err.status === 429) {
        onCooldownRejected(
          err.remainingSeconds || 30,
          err.cooldownExpiresAt,
          err.rateLimit
        );
      }
      onNotify("error", (err as Error)?.message || "Scene generation failed.");
    } finally {
      setGenerating(false);
    }
  };

  const handleSelectCamera = (preset: CameraPreset) => {
    if (!activeScene) return;
    const base = activeScene.prompt.trim();
    const nextPrompt = base
      ? `${base}${base.endsWith(".") ? "" : "."} ${preset.directive}.`
      : `${preset.directive}.`;
    updateLocalScene({ camera_preset: preset.label, prompt: nextPrompt });
  };

  const completedSceneJobs = scenes
    .map((s) => s.generation)
    .filter((g): g is GenerationJob => Boolean(g && g.status === "completed"));

  // Count how many reference images are attached to the active scene
  const resolvedCharacterRefsCount = activeScene
    ? activeScene.character_ids.reduce((acc, cid) => {
        const ch = characters.find((c) => c.id === cid);
        return acc + (ch ? ch.reference_assets.length : 0);
      }, 0) + activeScene.reference_asset_ids.length
    : 0;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-white/[0.06] pb-6">
        <div className="space-y-1.5">
          <div className="inline-flex items-center gap-2 rounded-full border border-violet-500/30 bg-violet-500/10 px-3 py-1 text-[11px] font-medium text-violet-300">
            <Film className="h-3.5 w-3.5" />
            <span>Google Flow Storyboard</span>
          </div>
          <h1 className="font-display text-2xl font-bold text-white">Scene Builder</h1>
          <p className="text-xs text-zinc-400">
            Arrange multi-scene narratives, assign consistent characters & camera moves, generate each shot individually, and stitch completed clips in the Video Editor.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Select project"
            value={selectedProjectId}
            onChange={(e) => setSelectedProjectId(e.target.value)}
            className="rounded-xl border border-white/10 bg-[#0d1018] px-3 py-2 text-xs text-zinc-200 focus:border-violet-500 focus:outline-none"
          >
            {projects.length === 0 && <option value="">No Projects Yet</option>}
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                Project: {p.name}
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={() => setShowNewProj((v) => !v)}
            className="flex items-center gap-1.5 rounded-xl border border-white/10 bg-white/[0.03] px-3 py-2 text-xs font-medium text-zinc-200 hover:bg-white/10"
          >
            <FolderPlus className="h-3.5 w-3.5 text-violet-400" />
            <span>New Project</span>
          </button>

          {completedSceneJobs.length > 0 && (
            <button
              type="button"
              onClick={() => onSendScenesToEditor(completedSceneJobs)}
              className="flex items-center gap-1.5 rounded-xl bg-blue-600/20 px-3.5 py-2 text-xs font-semibold text-blue-200 ring-1 ring-blue-500/40 hover:bg-blue-600/35"
            >
              <Scissors className="h-3.5 w-3.5" />
              <span>Open {completedSceneJobs.length} Clip(s) in Editor</span>
            </button>
          )}
        </div>
      </div>

      {showNewProj && (
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            if (newProjName.trim().length < 2) {
              onNotify("error", "Project name must be at least 2 characters.");
              return;
            }
            try {
              const created = await onCreateProject(newProjName.trim(), "Scene Builder Project");
              setSelectedProjectId(created.id);
              setNewProjName("");
              setShowNewProj(false);
            } catch (err: any) {
              onNotify("error", err?.message || "Could not create project.");
            }
          }}
          className="flex flex-wrap items-center gap-2 rounded-2xl border border-violet-500/30 bg-[#0c101a] p-3"
        >
          <input
            type="text"
            value={newProjName}
            onChange={(e) => setNewProjName(e.target.value)}
            placeholder="Project name..."
            className="flex-1 min-w-[200px] rounded-xl border border-white/10 bg-black/40 px-3 py-2 text-xs text-white focus:border-violet-500 focus:outline-none"
          />
          <button
            type="submit"
            className="rounded-xl bg-violet-600 px-4 py-2 text-xs font-semibold text-white"
          >
            Create
          </button>
        </form>
      )}

      <CooldownBanner
        rateLimit={rateLimit}
        remainingSeconds={remainingSeconds}
        cooldownActive={cooldownActive}
        concurrentLimitReached={concurrentLimitReached}
        dailyLimitReached={dailyLimitReached}
      />

      {!selectedProjectId ? (
        <div className="rounded-2xl border border-dashed border-white/10 py-12 text-center text-xs text-zinc-400">
          Create a project above to start building a multi-scene storyboard.
        </div>
      ) : (
        <>
          {/* Visual Storyboard Timeline */}
          <div className="rounded-2xl border border-white/[0.08] bg-[#0b0e16] p-4 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-sm font-semibold text-white">
                Scene Timeline ({scenes.length})
              </h2>
              <button
                type="button"
                onClick={handleAddScene}
                className="flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-violet-600 to-blue-600 px-3.5 py-2 text-xs font-semibold text-white hover:brightness-110"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>Add Scene</span>
              </button>
            </div>

            {loading ? (
              <div className="flex items-center gap-2 py-8 text-xs text-zinc-400">
                <Loader2 className="h-4 w-4 animate-spin" />
                Loading storyboard...
              </div>
            ) : scenes.length === 0 ? (
              <div className="rounded-xl border border-dashed border-white/10 py-8 text-center text-xs text-zinc-500">
                No scenes in this project yet. Click <strong>Add Scene</strong> to start your timeline.
              </div>
            ) : (
              <div className="flex gap-3 overflow-x-auto pb-2">
                {scenes.map((scene, idx) => {
                  const selected = scene.id === activeSceneId;
                  const gen = scene.generation;
                  const out = gen?.outputs?.[0];
                  return (
                    <div
                      key={scene.id}
                      onClick={() => setActiveSceneId(scene.id)}
                      className={`w-60 shrink-0 cursor-pointer overflow-hidden rounded-xl border transition ${
                        selected
                          ? "border-violet-500 bg-violet-500/10 ring-1 ring-violet-500/40"
                          : "border-white/[0.08] bg-black/35 hover:border-white/25"
                      }`}
                    >
                      <div className="relative h-28 bg-black">
                        {gen?.status === "completed" && out ? (
                          out.thumbnail_url ? (
                            <img
                              src={out.thumbnail_url}
                              alt={scene.title}
                              className="h-full w-full object-cover"
                            />
                          ) : (
                            <video
                              src={`${out.video_url}#t=0.2`}
                              muted
                              preload="metadata"
                              className="h-full w-full object-cover"
                            />
                          )
                        ) : (
                          <div className="flex h-full items-center justify-center text-[11px] text-zinc-500">
                            {gen && ["queued", "processing", "downloading"].includes(gen.status) ? (
                              <span className="flex items-center gap-1.5 text-violet-300">
                                <Loader2 className="h-4 w-4 animate-spin" />
                                {gen.progress}%
                              </span>
                            ) : gen?.status === "failed" ? (
                              <span className="flex items-center gap-1 text-rose-400">
                                <AlertCircle className="h-4 w-4" />
                                Failed
                              </span>
                            ) : (
                              "Draft Scene"
                            )}
                          </div>
                        )}
                        <span className="absolute left-2 top-2 rounded-md bg-black/75 px-2 py-0.5 font-mono text-[10px] font-semibold text-white">
                          #{idx + 1}
                        </span>
                        {gen?.status === "completed" && (
                          <CheckCircle2 className="absolute right-2 top-2 h-4 w-4 text-emerald-400" />
                        )}
                      </div>

                      <div className="space-y-2 p-2.5">
                        <div className="truncate text-xs font-semibold text-white">
                          {scene.title}
                        </div>
                        <p className="line-clamp-1 text-[11px] text-zinc-400">
                          {scene.prompt || "Empty prompt"}
                        </p>
                        <div className="flex items-center justify-between pt-1">
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              disabled={idx === 0}
                              onClick={(e) => {
                                e.stopPropagation();
                                handleReorder(idx, -1);
                              }}
                              aria-label="Move scene earlier"
                              className="rounded border border-white/10 p-1 text-zinc-300 hover:bg-white/10 disabled:opacity-30"
                            >
                              <ChevronLeft className="h-3 w-3" />
                            </button>
                            <button
                              type="button"
                              disabled={idx === scenes.length - 1}
                              onClick={(e) => {
                                e.stopPropagation();
                                handleReorder(idx, 1);
                              }}
                              aria-label="Move scene later"
                              className="rounded border border-white/10 p-1 text-zinc-300 hover:bg-white/10 disabled:opacity-30"
                            >
                              <ChevronRight className="h-3 w-3" />
                            </button>
                          </div>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              handleDeleteScene(scene.id);
                            }}
                            aria-label="Delete scene"
                            className="rounded p-1 text-zinc-500 hover:bg-rose-500/15 hover:text-rose-300"
                          >
                            <Trash2 className="h-3 w-3" />
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Active Scene Editor & Preview */}
          {activeScene && (
            <div className="grid gap-6 lg:grid-cols-12">
              <div className="rounded-2xl border border-white/[0.08] bg-[#0b0e16] p-5 space-y-4 lg:col-span-7">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <input
                    type="text"
                    value={activeScene.title}
                    onChange={(e) => updateLocalScene({ title: e.target.value })}
                    className="rounded-xl border border-white/10 bg-black/35 px-3 py-1.5 font-display text-sm font-semibold text-white focus:border-violet-500 focus:outline-none"
                  />
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() => handleSaveScene(activeScene)}
                      className="flex items-center gap-1.5 rounded-xl border border-white/10 bg-white/[0.04] px-3 py-2 text-xs font-medium text-zinc-200 hover:bg-white/10"
                    >
                      {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
                      <span>Save Scene</span>
                    </button>

                    <button
                      type="button"
                      disabled={generating || isBlocked}
                      onClick={() => handleGenerateScene(activeScene)}
                      className={`flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold transition ${
                        isBlocked
                          ? "cursor-not-allowed border border-amber-500/35 bg-zinc-900 text-amber-300"
                          : "bg-gradient-to-r from-violet-600 to-blue-600 text-white hover:brightness-110"
                      }`}
                    >
                      {generating ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : cooldownActive ? (
                        <Clock className="h-3.5 w-3.5" />
                      ) : (
                        <Sparkles className="h-3.5 w-3.5" />
                      )}
                      <span>
                        {cooldownActive ? `Wait ${remainingSeconds}s` : "Generate Scene"}
                      </span>
                    </button>
                  </div>
                </div>

                <textarea
                  rows={4}
                  value={activeScene.prompt}
                  onChange={(e) => updateLocalScene({ prompt: e.target.value })}
                  placeholder="Describe what happens in this scene..."
                  className="w-full rounded-xl border border-white/10 bg-black/35 p-3 text-xs leading-relaxed text-zinc-100 placeholder-zinc-500 focus:border-violet-500 focus:outline-none"
                />

                <CameraControlsBar
                  selectedCamera={activeScene.camera_preset}
                  onSelectCamera={handleSelectCamera}
                  compact
                />

                {/* Character Assignment */}
                <div className="space-y-2 border-t border-white/[0.06] pt-3">
                  <div className="flex items-center justify-between text-xs">
                    <span className="flex items-center gap-1.5 font-semibold text-zinc-200">
                      <Users className="h-3.5 w-3.5 text-violet-400" />
                      Assign Characters
                    </span>
                    <span className="font-mono text-[11px] text-zinc-400">
                      {Math.min(3, resolvedCharacterRefsCount)}/3 Veo refs active
                    </span>
                  </div>
                  {characters.length === 0 ? (
                    <p className="text-[11px] text-zinc-500">
                      No saved characters yet. Create character profiles in the Characters tab.
                    </p>
                  ) : (
                    <div className="flex flex-wrap gap-2">
                      {characters.map((c) => {
                        const checked = activeScene.character_ids.includes(c.id);
                        return (
                          <button
                            key={c.id}
                            type="button"
                            onClick={() => {
                              const next = checked
                                ? activeScene.character_ids.filter((id) => id !== c.id)
                                : [...activeScene.character_ids, c.id];
                              updateLocalScene({ character_ids: next });
                            }}
                            className={`flex items-center gap-2 rounded-xl border px-2.5 py-1.5 text-xs transition ${
                              checked
                                ? "border-violet-500/60 bg-violet-500/15 text-white"
                                : "border-white/10 bg-white/[0.02] text-zinc-300 hover:bg-white/[0.06]"
                            }`}
                          >
                            {c.reference_assets[0] && (
                              <img
                                src={
                                  c.reference_assets[0].thumbnail_url ||
                                  c.reference_assets[0].file_url
                                }
                                alt={c.name}
                                className="h-5 w-5 rounded-full object-cover"
                              />
                            )}
                            <span>{c.name}</span>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>

                {/* Extra Reference Images */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between text-xs">
                    <span className="flex items-center gap-1.5 font-semibold text-zinc-200">
                      <Layers className="h-3.5 w-3.5 text-blue-400" />
                      Extra Scene References
                    </span>
                    <label className="cursor-pointer text-[11px] text-blue-400 hover:text-blue-300">
                      {uploadingRef ? "Uploading..." : "+ Upload Image"}
                      <input
                        type="file"
                        disabled={uploadingRef}
                        accept="image/png,image/jpeg,image/webp"
                        className="hidden"
                        onChange={async (e) => {
                          const file = e.target.files?.[0];
                          if (!file) return;
                          setUploadingRef(true);
                          try {
                            const asset = await onUploadImage(file);
                            updateLocalScene({
                              reference_asset_ids: [
                                ...activeScene.reference_asset_ids,
                                asset.id,
                              ].slice(0, 3),
                            });
                          } catch (err: any) {
                            onNotify("error", err?.message || "Reference image upload failed.");
                          } finally {
                            setUploadingRef(false);
                            e.target.value = "";
                          }
                        }}
                      />
                    </label>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {activeScene.reference_asset_ids.map((aid) => {
                      const a = imageAssets.find((img) => img.id === aid);
                      if (!a) return null;
                      return (
                        <div
                          key={aid}
                          className="relative h-14 w-20 overflow-hidden rounded-lg border border-white/15"
                        >
                          <img
                            src={a.thumbnail_url || a.file_url}
                            alt={a.original_name}
                            className="h-full w-full object-cover"
                          />
                          <button
                            type="button"
                            onClick={() =>
                              updateLocalScene({
                                reference_asset_ids: activeScene.reference_asset_ids.filter(
                                  (x) => x !== aid
                                ),
                              })
                            }
                            className="absolute right-0.5 top-0.5 rounded bg-black/75 px-1 text-[10px] text-rose-300"
                          >
                            ×
                          </button>
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* Scene Parameters */}
                <div className="grid grid-cols-2 gap-3 border-t border-white/[0.06] pt-3 sm:grid-cols-4">
                  <select
                    value={activeScene.model_key}
                    onChange={(e) =>
                      updateLocalScene({ model_key: e.target.value as ModelKey })
                    }
                    className="rounded-xl border border-white/10 bg-[#121622] px-2.5 py-1.5 text-xs text-zinc-200"
                  >
                    <option value="veo-3.1-quality">Veo 3.1 Quality</option>
                    <option value="veo-3.1-fast">Veo 3.1 Fast</option>
                  </select>
                  <select
                    value={activeScene.aspect_ratio}
                    onChange={(e) =>
                      updateLocalScene({
                        aspect_ratio: e.target.value as "16:9" | "9:16",
                      })
                    }
                    className="rounded-xl border border-white/10 bg-[#121622] px-2.5 py-1.5 text-xs text-zinc-200"
                  >
                    <option value="16:9">16:9</option>
                    <option value="9:16">9:16</option>
                  </select>
                  <select
                    aria-label="Scene resolution"
                    value={activeScene.resolution}
                    onChange={(e) => {
                      const nextRes = e.target.value as "720p" | "1080p";
                      updateLocalScene({
                        resolution: nextRes,
                        duration_seconds: nextRes === "1080p" ? 8 : activeScene.duration_seconds,
                      });
                    }}
                    className="rounded-xl border border-white/10 bg-[#121622] px-2.5 py-1.5 text-xs text-zinc-200"
                  >
                    <option value="720p">720p</option>
                    <option value="1080p">1080p</option>
                  </select>
                  <select
                    aria-label="Scene duration"
                    value={activeScene.duration_seconds}
                    onChange={(e) =>
                      updateLocalScene({
                        duration_seconds: Number(e.target.value),
                      })
                    }
                    className="rounded-xl border border-white/10 bg-[#121622] px-2.5 py-1.5 text-xs text-zinc-200"
                  >
                    {activeScene.resolution !== "1080p" && <option value={4}>4s</option>}
                    {activeScene.resolution !== "1080p" && <option value={6}>6s</option>}
                    <option value={8}>8s</option>
                  </select>
                </div>

                <div className="flex flex-wrap items-center gap-3">
                  <input
                    type="text"
                    value={activeScene.negative_prompt}
                    onChange={(e) => updateLocalScene({ negative_prompt: e.target.value })}
                    placeholder="Negative prompt for this scene (optional)..."
                    className="flex-1 min-w-[180px] rounded-xl border border-white/10 bg-black/35 px-3 py-1.5 text-xs text-zinc-200 placeholder-zinc-500"
                  />
                  <label className="flex items-center gap-2 rounded-xl border border-white/10 bg-white/[0.02] px-3 py-1.5 text-xs text-zinc-300">
                    <input
                      type="checkbox"
                      checked={activeScene.generate_audio}
                      onChange={(e) => updateLocalScene({ generate_audio: e.target.checked })}
                      className="accent-violet-500"
                    />
                    Native Audio
                  </label>
                </div>
              </div>

              {/* Scene Output Preview */}
              <div className="rounded-2xl border border-white/[0.08] bg-[#0b0e16] p-5 space-y-3 lg:col-span-5">
                <h3 className="font-display text-sm font-semibold text-white">
                  Scene Preview
                </h3>
                {activeScene.generation?.status === "completed" &&
                activeScene.generation.outputs[0] ? (
                  <div className="space-y-3">
                    <video
                      key={activeScene.generation.outputs[0].video_url}
                      src={activeScene.generation.outputs[0].video_url}
                      controls
                      className="aspect-video w-full rounded-xl bg-black"
                    />
                    <div className="text-[11px] text-zinc-400">
                      Model: {activeScene.generation.model_id}
                    </div>
                  </div>
                ) : activeScene.generation &&
                  ["queued", "processing", "downloading"].includes(
                    activeScene.generation.status
                  ) ? (
                  <div className="flex aspect-video flex-col items-center justify-center gap-2 rounded-xl bg-black/50 p-4 text-center">
                    <Loader2 className="h-7 w-7 animate-spin text-violet-400" />
                    <div className="text-xs text-zinc-200">
                      {activeScene.generation.status_message}
                    </div>
                    <div className="font-mono text-xs text-zinc-400">
                      {activeScene.generation.progress}%
                    </div>
                  </div>
                ) : activeScene.generation?.status === "failed" ? (
                  <div className="flex aspect-video flex-col items-center justify-center gap-2 rounded-xl border border-rose-500/30 bg-rose-950/20 p-4 text-center text-xs text-rose-200">
                    <AlertCircle className="h-6 w-6 text-rose-400" />
                    <span>{activeScene.generation.error_message}</span>
                  </div>
                ) : (
                  <div className="flex aspect-video items-center justify-center rounded-xl border border-dashed border-white/10 bg-black/30 p-6 text-center text-xs text-zinc-500">
                    Generate this scene to preview its video right here in the storyboard.
                  </div>
                )}
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
};

