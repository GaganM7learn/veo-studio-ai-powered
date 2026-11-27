import React, { useEffect, useState } from "react";
import {
  ArrowLeft,
  Check,
  Download,
  Film,
  FolderKanban,
  Layers,
  Loader2,
  Pencil,
  Plus,
  Trash2,
  X,
} from "lucide-react";
import { apiFetch, apiRawFetch } from "../../api/client";
import { GenerationJob, Project, SceneItem } from "../../types";
import { VideoGallery } from "../gallery/VideoGallery";
import { CardSkeletonGrid } from "../ui/Skeletons";

interface ProjectsViewProps {
  projects: Project[];
  videos: GenerationJob[];
  loading?: boolean;
  onCreateProject: (name: string, description: string, color: string) => Promise<Project>;
  onUpdateProject: (id: string, name: string, description: string, color: string) => Promise<void>;
  onRequestDeleteProject: (project: Project) => void;
  onAssignVideoToProject: (jobId: string, projectId: string | null) => Promise<void>;
  onCreateInProject: (projectId: string) => void;
  onOpenSceneBuilder: (projectId: string) => void;
  onPlay: (job: GenerationJob, index?: number) => void;
  onRequestDeleteVideo: (job: GenerationJob) => void;
  onRegenerateVideo: (job: GenerationJob) => Promise<void>;
  onCopyLink: (url: string) => void;
  onNotify: (type: "success" | "error", msg: string) => void;
  cooldownSeconds: number;
  isBlocked: boolean;
}

const COLORS = ["#7c3aed", "#3b82f6", "#06b6d4", "#ec4899", "#10b981", "#f59e0b"];

export const ProjectsView: React.FC<ProjectsViewProps> = ({
  projects,
  videos,
  loading = false,
  onCreateProject,
  onUpdateProject,
  onRequestDeleteProject,
  onAssignVideoToProject,
  onCreateInProject,
  onOpenSceneBuilder,
  onPlay,
  onRequestDeleteVideo,
  onRegenerateVideo,
  onCopyLink,
  onNotify,
  cooldownSeconds,
  isBlocked,
}) => {
  const [selectedProjectId, setSelectedProjectId] = useState<string | null>(null);
  const [projectScenes, setProjectScenes] = useState<SceneItem[]>([]);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [color, setColor] = useState(COLORS[0]);
  const [error, setError] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState("");
  const [editDesc, setEditDesc] = useState("");
  const [assignJobId, setAssignJobId] = useState("");
  const [exportingZip, setExportingZip] = useState(false);

  const activeProject = projects.find((p) => p.id === selectedProjectId) || null;
  const projectVideos = activeProject
    ? videos.filter((v) => v.project_id === activeProject.id)
    : [];
  const unassignedVideos = videos.filter((v) => v.project_id !== activeProject?.id);

  useEffect(() => {
    if (!activeProject) {
      setProjectScenes([]);
      return;
    }
    apiFetch<{ scenes: SceneItem[] }>(`/api/projects/${activeProject.id}/scenes`)
      .then((res) => setProjectScenes(res.scenes))
      .catch(() => setProjectScenes([]));
  }, [activeProject, videos]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (name.trim().length < 2) {
      setError("Project name must be at least 2 characters.");
      return;
    }
    try {
      await onCreateProject(name.trim(), description.trim(), color);
      setName("");
      setDescription("");
    } catch (err: any) {
      setError(err?.message || "Failed to create project.");
    }
  };

  const handleDownloadProjectZip = async () => {
    const items = projectVideos
      .filter((v) => v.status === "completed")
      .flatMap((v) => v.outputs.map((o) => ({ job_id: v.id, output_index: o.index })));
    if (items.length === 0) {
      onNotify("error", "No completed clips in this project to download.");
      return;
    }
    setExportingZip(true);
    try {
      const resp = await apiRawFetch("/api/videos/download-batch", {
        method: "POST",
        body: JSON.stringify({ items }),
      });
      if (!resp.ok) throw new Error("Failed to download project archive.");
      const blob = await resp.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `${activeProject?.name || "project"}_clips.zip`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      onNotify("success", `Downloaded ${items.length} clip(s) from "${activeProject?.name}".`);
    } catch (err: any) {
      onNotify("error", err?.message || "Export failed.");
    } finally {
      setExportingZip(false);
    }
  };

  if (activeProject) {
    const sceneLinkedGenIds = new Set(
      projectScenes.map((s) => s.generation_id).filter(Boolean)
    );
    const unlinkedProjectVideos = projectVideos.filter(
      (v) => !sceneLinkedGenIds.has(v.id)
    );

    return (
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-white/[0.06] pb-5">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setSelectedProjectId(null)}
              className="rounded-xl border border-white/10 bg-white/[0.03] p-2 text-zinc-300 hover:bg-white/10 hover:text-white"
            >
              <ArrowLeft className="h-4 w-4" />
            </button>
            <div>
              <div className="flex items-center gap-2">
                <span
                  className="h-3 w-3 rounded-full"
                  style={{ backgroundColor: activeProject.color }}
                />
                <h1 className="font-display text-2xl font-bold text-white">
                  {activeProject.name}
                </h1>
              </div>
              {activeProject.description && (
                <p className="text-xs text-zinc-400">{activeProject.description}</p>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleDownloadProjectZip}
              disabled={exportingZip || projectVideos.length === 0}
              className="flex items-center gap-1.5 rounded-xl border border-white/10 bg-white/[0.04] px-3.5 py-2 text-xs font-medium text-zinc-200 hover:bg-white/10 disabled:opacity-40"
            >
              {exportingZip ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Download className="h-3.5 w-3.5" />
              )}
              <span>Download Project ZIP</span>
            </button>
            <button
              type="button"
              onClick={() => onOpenSceneBuilder(activeProject.id)}
              className="flex items-center gap-1.5 rounded-xl border border-white/10 bg-white/[0.04] px-3.5 py-2 text-xs font-medium text-zinc-200 hover:bg-white/10"
            >
              <Layers className="h-3.5 w-3.5 text-blue-400" />
              <span>Scene Builder</span>
            </button>
            <button
              type="button"
              onClick={() => onCreateInProject(activeProject.id)}
              className="flex items-center gap-2 rounded-xl bg-gradient-to-r from-violet-600 to-blue-600 px-4 py-2 text-xs font-semibold text-white"
            >
              <Film className="h-4 w-4" />
              <span>Generate Clip in Project</span>
            </button>
          </div>
        </div>

        {/* Save Existing Video into Project */}
        {unassignedVideos.length > 0 && (
          <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-white/[0.08] bg-[#0b0e16] p-3.5 text-xs">
            <span className="font-medium text-zinc-300">Add existing video to project:</span>
            <select
              value={assignJobId}
              onChange={(e) => setAssignJobId(e.target.value)}
              className="flex-1 min-w-[220px] rounded-xl border border-white/10 bg-[#121622] px-3 py-1.5 text-zinc-200"
            >
              <option value="">Choose a generation...</option>
              {unassignedVideos.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.prompt.slice(0, 70)} ({v.status})
                </option>
              ))}
            </select>
            <button
              type="button"
              disabled={!assignJobId}
              onClick={async () => {
                if (!assignJobId) return;
                await onAssignVideoToProject(assignJobId, activeProject.id);
                setAssignJobId("");
              }}
              className="rounded-xl bg-violet-600 px-3.5 py-1.5 font-semibold text-white hover:bg-violet-500 disabled:opacity-40"
            >
              Save to Project
            </button>
          </div>
        )}

        {/* Organized by Scenes */}
        {projectScenes.length > 0 && (
          <div className="space-y-4">
            <h2 className="font-display text-base font-semibold text-white">
              Videos Organized by Scene ({projectScenes.length} scenes)
            </h2>
            <div className="space-y-4">
              {projectScenes.map((scene, idx) => (
                <div
                  key={scene.id}
                  className="rounded-2xl border border-white/[0.07] bg-[#0b0e16] p-4 space-y-3"
                >
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <span className="rounded-md bg-violet-500/15 px-2 py-0.5 font-mono text-[11px] font-semibold text-violet-300">
                        Scene {idx + 1}
                      </span>
                      <span className="text-sm font-semibold text-white">{scene.title}</span>
                    </div>
                    <span className="text-xs text-zinc-500">
                      {scene.generation ? scene.generation.status : "No clip generated"}
                    </span>
                  </div>
                  {scene.generation ? (
                    <VideoGallery
                      title=""
                      videos={[scene.generation]}
                      onPlay={onPlay}
                      onRequestDelete={onRequestDeleteVideo}
                      onRegenerate={onRegenerateVideo}
                      onCopyLink={onCopyLink}
                      cooldownSeconds={cooldownSeconds}
                      isBlocked={isBlocked}
                    />
                  ) : (
                    <p className="text-xs text-zinc-500">
                      Prompt: {scene.prompt || "Draft"} — generate this scene in Scene Builder.
                    </p>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}

        <VideoGallery
          title={projectScenes.length > 0 ? "Additional Project Clips" : "Project Clips"}
          videos={projectScenes.length > 0 ? unlinkedProjectVideos : projectVideos}
          onPlay={onPlay}
          onRequestDelete={onRequestDeleteVideo}
          onRegenerate={onRegenerateVideo}
          onCopyLink={onCopyLink}
          cooldownSeconds={cooldownSeconds}
          isBlocked={isBlocked}
          emptyText="No clips assigned to this project yet."
        />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="border-b border-white/[0.06] pb-6 space-y-1.5">
        <div className="inline-flex items-center gap-2 rounded-full border border-violet-500/30 bg-violet-500/10 px-3 py-1 text-[11px] font-medium text-violet-300">
          <FolderKanban className="h-3.5 w-3.5" />
          <span>Flow Project Management</span>
        </div>
        <h1 className="font-display text-2xl font-bold text-white">Projects</h1>
        <p className="text-xs text-zinc-400">
          Create, rename, and delete projects, save generated videos into projects, and organize clips by scenes.
        </p>
      </div>

      {/* Create Project Form */}
      <form
        onSubmit={handleCreate}
        className="rounded-2xl border border-white/[0.08] bg-[#0b0e16] p-5 space-y-4"
      >
        <h2 className="font-display text-sm font-semibold text-white">Create New Project</h2>
        {error && (
          <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-300">
            {error}
          </div>
        )}
        <div className="grid gap-3 md:grid-cols-3">
          <input
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Project title (e.g., Dune Short Film)"
            maxLength={80}
            className="rounded-xl border border-white/10 bg-black/30 px-3 py-2 text-xs text-white placeholder-zinc-500 focus:border-violet-500 focus:outline-none"
          />
          <input
            type="text"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Optional description or visual brief..."
            maxLength={300}
            className="rounded-xl border border-white/10 bg-black/30 px-3 py-2 text-xs text-white placeholder-zinc-500 focus:border-violet-500 focus:outline-none"
          />
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              {COLORS.map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => setColor(c)}
                  aria-label={`Select color ${c}`}
                  className={`h-6 w-6 rounded-full transition ${
                    color === c ? "ring-2 ring-white ring-offset-2 ring-offset-[#0b0e16]" : "opacity-65 hover:opacity-100"
                  }`}
                  style={{ backgroundColor: c }}
                />
              ))}
            </div>
            <button
              type="submit"
              className="flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-violet-600 to-blue-600 px-4 py-2 text-xs font-semibold text-white hover:brightness-110"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Create</span>
            </button>
          </div>
        </div>
      </form>

      {loading ? (
        <CardSkeletonGrid count={3} />
      ) : projects.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-white/10 py-12 text-center text-xs text-zinc-500">
          No projects created yet. Create a project above to start organizing scenes and clips.
        </div>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {projects.map((p) => {
            const isEditing = editingId === p.id;
            const liveCount = videos.filter((v) => v.project_id === p.id).length;
            return (
              <div
                key={p.id}
                className="flex flex-col justify-between rounded-2xl border border-white/[0.08] bg-[#0b0e16] p-5 transition hover:border-violet-500/40"
              >
                {isEditing ? (
                  <div className="space-y-3">
                    <input
                      type="text"
                      value={editName}
                      onChange={(e) => setEditName(e.target.value)}
                      className="w-full rounded-xl border border-white/15 bg-black/40 px-3 py-1.5 text-xs text-white"
                    />
                    <input
                      type="text"
                      value={editDesc}
                      onChange={(e) => setEditDesc(e.target.value)}
                      placeholder="Description"
                      className="w-full rounded-xl border border-white/15 bg-black/40 px-3 py-1.5 text-xs text-white"
                    />
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={async () => {
                          if (editName.trim().length < 2) {
                            onNotify("error", "Project name must be at least 2 characters.");
                            return;
                          }
                          try {
                            await onUpdateProject(p.id, editName.trim(), editDesc.trim(), p.color);
                            setEditingId(null);
                          } catch (err: any) {
                            onNotify("error", err?.message || "Failed to rename project.");
                          }
                        }}
                        className="flex items-center gap-1 rounded-lg bg-violet-600 px-3 py-1 text-xs font-medium text-white"
                      >
                        <Check className="h-3 w-3" /> Save
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditingId(null)}
                        className="flex items-center gap-1 rounded-lg border border-white/10 px-3 py-1 text-xs text-zinc-400"
                      >
                        <X className="h-3 w-3" /> Cancel
                      </button>
                    </div>
                  </div>
                ) : (
                  <>
                    <div
                      onClick={() => setSelectedProjectId(p.id)}
                      className="cursor-pointer space-y-2"
                    >
                      <div className="flex items-center justify-between">
                        <span
                          className="h-3 w-8 rounded-full"
                          style={{ backgroundColor: p.color }}
                        />
                        <span className="font-mono text-xs text-zinc-400">
                          {liveCount} {liveCount === 1 ? "clip" : "clips"}
                        </span>
                      </div>
                      <h3 className="font-display text-base font-semibold text-white">
                        {p.name}
                      </h3>
                      <p className="line-clamp-2 text-xs text-zinc-400">
                        {p.description || "No description provided."}
                      </p>
                    </div>

                    <div className="mt-4 flex items-center justify-between border-t border-white/[0.06] pt-3">
                      <button
                        type="button"
                        onClick={() => setSelectedProjectId(p.id)}
                        className="text-xs font-medium text-violet-400 hover:text-violet-300"
                      >
                        Open Project & Scenes →
                      </button>
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => {
                            setEditingId(p.id);
                            setEditName(p.name);
                            setEditDesc(p.description);
                          }}
                          title="Rename project"
                          className="rounded-lg p-1.5 text-zinc-400 hover:bg-white/10 hover:text-white"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onRequestDeleteProject(p)}
                          title="Delete project"
                          className="rounded-lg p-1.5 text-zinc-400 hover:bg-rose-500/15 hover:text-rose-300"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  </>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
