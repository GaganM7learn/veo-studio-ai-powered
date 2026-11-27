import React, { useMemo, useState } from "react";
import {
  CheckSquare,
  Copy,
  Download,
  LayoutGrid,
  List,
  Loader2,
  Play,
  RefreshCw,
  Search,
  Sparkles,
  Trash2,
  Video,
} from "lucide-react";
import { MODE_OPTIONS } from "../../data/capabilities";
import { GenerationJob, Project } from "../../types";
import { copyTextToClipboard } from "../../utils/clipboard";
import { VideoGallery } from "../gallery/VideoGallery";

interface MyVideosViewProps {
  videos: GenerationJob[];
  projects: Project[];
  loading?: boolean;
  onRefresh: () => void;
  onPlay: (job: GenerationJob, index?: number) => void;
  onRequestDelete: (job: GenerationJob) => void;
  onRegenerate: (job: GenerationJob) => Promise<void>;
  onCopyLink: (url: string) => void;
  onNotify: (type: "success" | "error", msg: string) => void;
  cooldownSeconds: number;
  isBlocked: boolean;
}

export const MyVideosView: React.FC<MyVideosViewProps> = ({
  videos,
  projects,
  loading = false,
  onRefresh,
  onPlay,
  onRequestDelete,
  onRegenerate,
  onCopyLink,
  onNotify,
  cooldownSeconds,
  isBlocked,
}) => {
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [modeFilter, setModeFilter] = useState("all");
  const [projectFilter, setProjectFilter] = useState("all");
  const [viewMode, setViewMode] = useState<"grid" | "table">("grid");
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [downloadingBatch, setDownloadingBatch] = useState(false);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return videos.filter((v) => {
      if (statusFilter !== "all") {
        if (statusFilter === "active") {
          if (!["queued", "processing", "downloading"].includes(v.status)) return false;
        } else if (v.status !== statusFilter) {
          return false;
        }
      }
      if (modeFilter !== "all" && v.mode !== modeFilter) return false;
      if (projectFilter !== "all") {
        if (projectFilter === "unassigned" && v.project_id !== null) return false;
        if (projectFilter !== "unassigned" && v.project_id !== projectFilter) return false;
      }
      if (
        q &&
        !v.prompt.toLowerCase().includes(q) &&
        !(v.original_prompt || "").toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [videos, search, statusFilter, modeFilter, projectFilter]);

  const completedFiltered = useMemo(
    () => filtered.filter((v) => v.status === "completed" && v.outputs.length > 0),
    [filtered]
  );

  const toggleSelect = (jobId: string) => {
    setSelectedIds((prev) =>
      prev.includes(jobId) ? prev.filter((id) => id !== jobId) : [...prev, jobId]
    );
  };

  const handleSelectAllCompleted = () => {
    const allIds = completedFiltered.map((v) => v.id);
    if (selectedIds.length === allIds.length && allIds.length > 0) {
      setSelectedIds([]);
    } else {
      setSelectedIds(allIds);
    }
  };

  const handleBatchDownload = async () => {
    const items = selectedIds.flatMap((id) => {
      const job = videos.find((v) => v.id === id);
      if (!job || job.status !== "completed") return [];
      return job.outputs.map((o) => ({ job_id: job.id, output_index: o.index }));
    });
    if (items.length === 0) {
      onNotify("error", "Select at least one completed video to download.");
      return;
    }

    setDownloadingBatch(true);
    try {
      const resp = await fetch("/api/videos/download-batch", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ items }),
      });
      if (!resp.ok) {
        const err = await resp.json().catch(() => ({}));
        throw new Error(err?.error || "Batch download failed.");
      }
      const blob = await resp.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `veostudio_export_${Date.now()}.zip`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      onNotify("success", `Downloaded ${items.length} video(s) as ZIP archive.`);
    } catch (err: any) {
      onNotify("error", err?.message || "Batch download failed.");
    } finally {
      setDownloadingBatch(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-white/[0.06] pb-6">
        <div className="space-y-1.5">
          <div className="inline-flex items-center gap-2 rounded-full border border-violet-500/30 bg-violet-500/10 px-3 py-1 text-[11px] font-medium text-violet-300">
            <Video className="h-3.5 w-3.5" />
            <span>Generation History & Export</span>
          </div>
          <h1 className="font-display text-2xl font-bold text-white">My Videos</h1>
          <p className="text-xs text-zinc-400">
            Browse every generation with original/enhanced prompts, model & settings metadata, copyable links, and single or batch ZIP MP4 downloads.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex rounded-xl border border-white/10 bg-[#0b0e16] p-1">
            <button
              type="button"
              onClick={() => setViewMode("grid")}
              className={`flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium ${
                viewMode === "grid" ? "bg-violet-600 text-white" : "text-zinc-400 hover:text-white"
              }`}
            >
              <LayoutGrid className="h-3.5 w-3.5" />
              Grid
            </button>
            <button
              type="button"
              onClick={() => setViewMode("table")}
              className={`flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium ${
                viewMode === "table" ? "bg-violet-600 text-white" : "text-zinc-400 hover:text-white"
              }`}
            >
              <List className="h-3.5 w-3.5" />
              History Table
            </button>
          </div>

          <button
            type="button"
            onClick={onRefresh}
            className="flex items-center gap-2 rounded-xl border border-white/10 bg-white/[0.03] px-3.5 py-2 text-xs font-medium text-zinc-200 hover:bg-white/[0.08]"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            <span>Refresh</span>
          </button>
        </div>
      </div>

      {/* Filters & Batch Export Bar */}
      <div className="space-y-3 rounded-2xl border border-white/[0.08] bg-[#0b0e16] p-4">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-zinc-500" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search original or enhanced prompts..."
              className="w-full rounded-xl border border-white/10 bg-black/30 py-2 pl-9 pr-3 text-xs text-zinc-200 placeholder-zinc-500 focus:border-violet-500 focus:outline-none"
            />
          </div>

          <select
            aria-label="Filter by status"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="rounded-xl border border-white/10 bg-[#121622] px-3 py-2 text-xs text-zinc-200 focus:border-violet-500 focus:outline-none"
          >
            <option value="all">All Statuses</option>
            <option value="completed">Completed</option>
            <option value="active">Active / Processing</option>
            <option value="failed">Failed</option>
          </select>

          <select
            aria-label="Filter by mode"
            value={modeFilter}
            onChange={(e) => setModeFilter(e.target.value)}
            className="rounded-xl border border-white/10 bg-[#121622] px-3 py-2 text-xs text-zinc-200 focus:border-violet-500 focus:outline-none"
          >
            <option value="all">All Modes</option>
            {MODE_OPTIONS.map((m) => (
              <option key={m.key} value={m.key}>
                {m.label}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter by project"
            value={projectFilter}
            onChange={(e) => setProjectFilter(e.target.value)}
            className="rounded-xl border border-white/10 bg-[#121622] px-3 py-2 text-xs text-zinc-200 focus:border-violet-500 focus:outline-none"
          >
            <option value="all">All Projects</option>
            <option value="unassigned">Unassigned</option>
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </div>

        {completedFiltered.length > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/[0.06] pt-3 text-xs">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleSelectAllCompleted}
                className="flex items-center gap-1.5 rounded-lg border border-white/10 bg-white/[0.03] px-2.5 py-1.5 text-zinc-200 hover:bg-white/10"
              >
                <CheckSquare className="h-3.5 w-3.5 text-violet-400" />
                <span>
                  {selectedIds.length === completedFiltered.length && completedFiltered.length > 0
                    ? "Deselect All"
                    : `Select All Completed (${completedFiltered.length})`}
                </span>
              </button>
              {selectedIds.length > 0 && (
                <span className="font-mono text-[11px] text-zinc-400">
                  {selectedIds.length} selected
                </span>
              )}
            </div>

            <button
              type="button"
              disabled={selectedIds.length === 0 || downloadingBatch}
              onClick={handleBatchDownload}
              className="flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-violet-600 to-blue-600 px-3.5 py-2 font-semibold text-white hover:brightness-110 disabled:opacity-40"
            >
              {downloadingBatch ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Download className="h-3.5 w-3.5" />
              )}
              <span>Download Selected (.zip)</span>
            </button>
          </div>
        )}
      </div>

      {viewMode === "grid" ? (
        <VideoGallery
          title="Library Results"
          videos={filtered}
          loading={loading}
          onPlay={onPlay}
          onRequestDelete={onRequestDelete}
          onRegenerate={onRegenerate}
          onCopyLink={onCopyLink}
          selectable
          selectedIds={selectedIds}
          onToggleSelect={toggleSelect}
          cooldownSeconds={cooldownSeconds}
          isBlocked={isBlocked}
          emptyText="No videos match your current filters."
        />
      ) : (
        <div className="overflow-x-auto rounded-2xl border border-white/[0.08] bg-[#0b0e16]">
          <table className="w-full min-w-[960px] text-left text-xs">
            <thead className="border-b border-white/[0.08] bg-black/40 text-[11px] uppercase tracking-wider text-zinc-400">
              <tr>
                <th className="p-3">Select</th>
                <th className="p-3">Original / Enhanced Prompt</th>
                <th className="p-3">Model</th>
                <th className="p-3">Settings</th>
                <th className="p-3">Video URL</th>
                <th className="p-3">Date & Time</th>
                <th className="p-3">Status</th>
                <th className="p-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/[0.05]">
              {filtered.map((job) => {
                const primaryOut = job.outputs[0];
                const fullUrl = primaryOut ? `${window.location.origin}${primaryOut.video_url}` : "";
                return (
                  <tr key={job.id} className="hover:bg-white/[0.02]">
                    <td className="p-3">
                      {job.status === "completed" && primaryOut && (
                        <input
                          type="checkbox"
                          checked={selectedIds.includes(job.id)}
                          onChange={() => toggleSelect(job.id)}
                          className="h-4 w-4 accent-violet-500"
                        />
                      )}
                    </td>
                    <td className="max-w-xs p-3 space-y-1">
                      <div className="text-zinc-200 line-clamp-2">
                        {job.original_prompt || job.prompt}
                      </div>
                      {job.enhanced_prompt && (
                        <div className="rounded bg-violet-500/10 px-2 py-1 text-[11px] text-violet-200 line-clamp-2">
                          <Sparkles className="mr-1 inline h-3 w-3" />
                          {job.enhanced_prompt}
                        </div>
                      )}
                    </td>
                    <td className="p-3 font-mono text-[11px] text-zinc-300">{job.model_id}</td>
                    <td className="p-3 font-mono text-[11px] text-zinc-400">
                      <div>
                        {job.resolution || "auto"} • {job.aspect_ratio || "source"} •{" "}
                        {job.duration_seconds ? `${job.duration_seconds}s` : "auto"}
                      </div>
                      <div>{job.generate_audio ? "Audio On" : "Muted"}</div>
                    </td>
                    <td className="p-3">
                      {primaryOut ? (
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => onPlay(job, 0)}
                            className="flex items-center gap-1 rounded bg-white/[0.06] px-2 py-1 text-[11px] text-zinc-200 hover:bg-violet-600"
                          >
                            <Play className="h-3 w-3" /> Preview
                          </button>
                          <button
                            type="button"
                            onClick={async () => {
                              if (await copyTextToClipboard(fullUrl)) {
                                onCopyLink(fullUrl);
                              } else {
                                onNotify("error", "Could not copy link to clipboard.");
                              }
                            }}
                            className="rounded bg-white/[0.05] p-1 text-zinc-300 hover:text-white"
                            title="Copy video URL"
                          >
                            <Copy className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      ) : (
                        <span className="text-zinc-600">—</span>
                      )}
                    </td>
                    <td className="p-3 text-[11px] text-zinc-400">
                      {new Date(job.created_at).toLocaleString()}
                    </td>
                    <td className="p-3">
                      <span
                        className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${
                          job.status === "completed"
                            ? "bg-emerald-500/15 text-emerald-300"
                            : job.status === "failed"
                            ? "bg-rose-500/15 text-rose-300"
                            : "bg-violet-500/15 text-violet-300"
                        }`}
                      >
                        {job.status}
                      </span>
                    </td>
                    <td className="p-3 text-right">
                      <div className="flex items-center justify-end gap-1.5">
                        {primaryOut && (
                          <a
                            href={primaryOut.download_url}
                            download
                            className="rounded-lg border border-white/10 p-1.5 text-zinc-300 hover:bg-blue-500/20"
                          >
                            <Download className="h-3.5 w-3.5" />
                          </a>
                        )}
                        <button
                          type="button"
                          onClick={() => onRequestDelete(job)}
                          className="rounded-lg border border-white/10 p-1.5 text-zinc-400 hover:bg-rose-500/20 hover:text-rose-300"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
              {filtered.length === 0 && (
                <tr>
                  <td colSpan={8} className="py-10 text-center text-zinc-500">
                    No generation history entries match your filters.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
};
