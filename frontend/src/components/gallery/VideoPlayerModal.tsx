import React, { useEffect, useState } from "react";
import {
  Brush,
  Calendar,
  Check,
  Copy,
  Download,
  FastForward,
  RotateCcw,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import { GenerationJob, Project } from "../../types";
import { resolveMediaUrl } from "../../api/client";
import { copyTextToClipboard } from "../../utils/clipboard";

interface VideoPlayerModalProps {
  job: GenerationJob | null;
  initialIndex?: number;
  projects: Project[];
  onClose: () => void;
  onAssignProject: (jobId: string, projectId: string | null) => Promise<void>;
  onRequestDelete: (job: GenerationJob) => void;
  onRegenerate: (job: GenerationJob) => Promise<void>;
  onUseForExtension: (job: GenerationJob, index: number) => void;
  onUseForEditing: (job: GenerationJob, index: number) => void;
  onCopyLink?: (url: string) => void;
  cooldownSeconds: number;
  isBlocked: boolean;
}

export const VideoPlayerModal: React.FC<VideoPlayerModalProps> = ({
  job,
  initialIndex = 0,
  projects,
  onClose,
  onAssignProject,
  onRequestDelete,
  onRegenerate,
  onUseForExtension,
  onUseForEditing,
  onCopyLink,
  cooldownSeconds,
  isBlocked,
}) => {
  const [activeIndex, setActiveIndex] = useState(initialIndex);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    setActiveIndex(initialIndex);
    setCopied(false);
  }, [job?.id, initialIndex]);

  if (!job) return null;

  const activeOutput = job.outputs[activeIndex] || job.outputs[0];

  const handleCopy = async () => {
    if (!activeOutput) return;
    const url = resolveMediaUrl(activeOutput.video_url, activeOutput.media_token, true);
    const ok = await copyTextToClipboard(url);
    if (ok) {
      setCopied(true);
      onCopyLink?.(url);
      window.setTimeout(() => setCopied(false), 1800);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 p-4 backdrop-blur-md">
      <div className="relative flex max-h-[92vh] w-full max-w-5xl flex-col overflow-y-auto rounded-2xl border border-white/15 bg-[#090c14] shadow-2xl lg:flex-row lg:overflow-hidden">
        <div className="flex shrink-0 flex-col bg-black lg:flex-1">
          <div className="relative flex flex-1 items-center justify-center bg-black">
            {activeOutput ? (
              <video
                key={activeOutput.video_url}
                src={resolveMediaUrl(activeOutput.video_url, activeOutput.media_token)}
                controls
                autoPlay
                playsInline
                className="max-h-[65vh] w-full object-contain"
              />
            ) : (
              <div className="p-10 text-sm text-zinc-500">No playable video output.</div>
            )}
          </div>

          {job.outputs.length > 1 && (
            <div className="flex items-center gap-2 overflow-x-auto border-t border-white/10 bg-[#0d1019] px-4 py-2.5">
              <span className="text-xs text-zinc-400">Outputs:</span>
              {job.outputs.map((out, idx) => (
                <button
                  key={out.filename}
                  type="button"
                  onClick={() => setActiveIndex(idx)}
                  className={`rounded-lg px-3 py-1 text-xs font-medium transition ${
                    idx === activeIndex
                      ? "bg-violet-600 text-white"
                      : "bg-white/[0.06] text-zinc-300 hover:bg-white/15"
                  }`}
                >
                  Clip {idx + 1}
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="flex w-full flex-col justify-between border-t border-white/10 bg-[#0b0e16] p-5 lg:w-96 lg:border-l lg:border-t-0 overflow-y-auto">
          <div className="space-y-3.5">
            <div className="flex items-center justify-between">
              <span className="font-display text-sm font-semibold text-white">
                Clip Inspector
              </span>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close player"
                className="rounded-lg p-1.5 text-zinc-400 hover:bg-white/10 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {job.original_prompt && job.enhanced_prompt && job.original_prompt !== job.enhanced_prompt && (
              <div className="space-y-1 rounded-xl border border-white/[0.06] bg-white/[0.02] p-2.5 text-[11px]">
                <div className="font-semibold text-zinc-400">Original Prompt</div>
                <p className="text-zinc-300">{job.original_prompt}</p>
              </div>
            )}

            <div className="space-y-1 rounded-xl border border-white/[0.07] bg-black/30 p-3 text-xs leading-relaxed text-zinc-200">
              {job.enhanced_prompt && (
                <div className="mb-1 flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wider text-violet-300">
                  <Sparkles className="h-3 w-3" />
                  AI Enhanced Prompt
                </div>
              )}
              <p>{job.prompt}</p>
            </div>

            {job.negative_prompt && (
              <div className="text-[11px] text-zinc-400">
                <span className="font-semibold text-zinc-300">Negative:</span>{" "}
                {job.negative_prompt}
              </div>
            )}

            {(job.audio_dialogue || job.audio_sfx || job.audio_ambience) && (
              <div className="space-y-1 rounded-xl border border-white/[0.06] bg-white/[0.02] p-2.5 text-[11px] text-zinc-300">
                <div className="font-semibold text-zinc-200">Audio Directions</div>
                {job.audio_dialogue && <div>Dialogue: {job.audio_dialogue}</div>}
                {job.audio_sfx && <div>SFX: {job.audio_sfx}</div>}
                {job.audio_ambience && <div>Ambience: {job.audio_ambience}</div>}
              </div>
            )}

            <div className="grid grid-cols-2 gap-2 text-xs">
              <div className="rounded-xl bg-white/[0.03] p-2.5">
                <div className="text-[10px] text-zinc-500">Model</div>
                <div className="font-mono text-[11px] font-medium text-zinc-200">
                  {job.model_id}
                </div>
              </div>
              <div className="rounded-xl bg-white/[0.03] p-2.5">
                <div className="text-[10px] text-zinc-500">Mode</div>
                <div className="font-medium text-zinc-200">
                  {job.mode.replace(/_/g, " ")}
                </div>
              </div>
              <div className="rounded-xl bg-white/[0.03] p-2.5">
                <div className="text-[10px] text-zinc-500">Format</div>
                <div className="font-mono text-zinc-200">
                  {job.resolution || "auto"} • {job.aspect_ratio || "source"} •{" "}
                  {job.duration_seconds ? `${job.duration_seconds}s` : "auto"}
                </div>
              </div>
              <div className="rounded-xl bg-white/[0.03] p-2.5">
                <div className="text-[10px] text-zinc-500">Audio / Seed</div>
                <div className="font-mono text-zinc-200">
                  {job.generate_audio ? "Audio On" : "Muted"}{" "}
                  {job.seed !== null ? `• #${job.seed}` : ""}
                </div>
              </div>
            </div>

            <div className="space-y-1.5">
              <label className="text-[11px] font-medium text-zinc-400">
                Assigned Project
              </label>
              <select
                value={job.project_id || ""}
                onChange={(e) => onAssignProject(job.id, e.target.value || null)}
                className="w-full rounded-xl border border-white/10 bg-[#121622] px-3 py-2 text-xs text-zinc-200 focus:border-violet-500 focus:outline-none"
              >
                <option value="">Unassigned</option>
                {projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex items-center gap-2 text-[11px] text-zinc-500">
              <Calendar className="h-3.5 w-3.5" />
              <span>Generated {new Date(job.created_at).toLocaleString()}</span>
            </div>

            {activeOutput?.gcs_uri && (
              <div className="rounded-xl border border-blue-500/20 bg-blue-500/5 p-2.5 text-[11px]">
                <div className="font-semibold text-blue-300">Google Cloud Storage</div>
                <div className="mt-0.5 break-all font-mono text-[10px] text-zinc-400">
                  {activeOutput.gcs_uri}
                </div>
              </div>
            )}
          </div>

          <div className="mt-5 space-y-2 border-t border-white/10 pt-4">
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => {
                  onUseForExtension(job, activeIndex);
                  onClose();
                }}
                className="flex items-center justify-center gap-1.5 rounded-xl border border-white/10 bg-white/[0.04] px-3 py-2 text-xs font-medium text-zinc-200 hover:border-blue-500/40 hover:bg-blue-500/15"
              >
                <FastForward className="h-3.5 w-3.5 text-blue-400" />
                Extend
              </button>
              <button
                type="button"
                onClick={() => {
                  onUseForEditing(job, activeIndex);
                  onClose();
                }}
                className="flex items-center justify-center gap-1.5 rounded-xl border border-white/10 bg-white/[0.04] px-3 py-2 text-xs font-medium text-zinc-200 hover:border-violet-500/40 hover:bg-violet-500/15"
              >
                <Brush className="h-3.5 w-3.5 text-violet-400" />
                Open in Editor
              </button>
            </div>

            {activeOutput && (
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={handleCopy}
                  className="flex items-center justify-center gap-1.5 rounded-xl border border-white/10 bg-white/[0.04] px-3 py-2.5 text-xs font-semibold text-zinc-200 hover:bg-white/10"
                >
                  {copied ? (
                    <>
                      <Check className="h-3.5 w-3.5 text-emerald-400" />
                      <span>Copied</span>
                    </>
                  ) : (
                    <>
                      <Copy className="h-3.5 w-3.5" />
                      <span>Copy Link</span>
                    </>
                  )}
                </button>
                <a
                  href={resolveMediaUrl(activeOutput.download_url, activeOutput.media_token)}
                  download
                  className="flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-violet-600 to-blue-600 px-4 py-2.5 text-xs font-semibold text-white transition hover:brightness-110"
                >
                  <Download className="h-4 w-4" />
                  MP4
                </a>
              </div>
            )}

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                disabled={isBlocked}
                onClick={() => onRegenerate(job)}
                className="flex items-center justify-center gap-1.5 rounded-xl border border-white/10 bg-white/[0.03] px-3 py-2 text-xs font-medium text-zinc-200 hover:bg-white/10 disabled:opacity-45"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                {cooldownSeconds > 0 ? `Wait ${cooldownSeconds}s` : "Regenerate"}
              </button>

              <button
                type="button"
                onClick={() => {
                  onClose();
                  onRequestDelete(job);
                }}
                className="flex items-center justify-center gap-1.5 rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs font-medium text-rose-300 hover:bg-rose-500/20"
              >
                <Trash2 className="h-3.5 w-3.5" />
                Delete
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
