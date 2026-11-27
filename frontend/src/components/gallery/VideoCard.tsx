import React, { useState } from "react";
import {
  AlertCircle,
  Calendar,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Download,
  Loader2,
  Play,
  RotateCcw,
  Sparkles,
  Trash2,
} from "lucide-react";
import { GenerationJob } from "../../types";
import { resolveMediaUrl } from "../../api/client";
import { copyTextToClipboard } from "../../utils/clipboard";

interface VideoCardProps {
  job: GenerationJob;
  onPlay: (job: GenerationJob, index?: number) => void;
  onRequestDelete: (job: GenerationJob) => void;
  onRegenerate: (job: GenerationJob) => Promise<void>;
  onCopyLink?: (url: string) => void;
  selectable?: boolean;
  selected?: boolean;
  onToggleSelect?: (jobId: string) => void;
  cooldownSeconds: number;
  isBlocked: boolean;
}

export const VideoCard: React.FC<VideoCardProps> = ({
  job,
  onPlay,
  onRequestDelete,
  onRegenerate,
  onCopyLink,
  selectable = false,
  selected = false,
  onToggleSelect,
  cooldownSeconds,
  isBlocked,
}) => {
  const [regenerating, setRegenerating] = useState(false);
  const [copied, setCopied] = useState(false);

  const isActive =
    job.status === "queued" ||
    job.status === "processing" ||
    job.status === "downloading";

  const primaryOut = job.outputs[0];

  const statusBadge = () => {
    switch (job.status) {
      case "completed":
        return (
          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-[11px] font-medium text-emerald-300 ring-1 ring-emerald-500/30">
            <CheckCircle2 className="h-3 w-3" />
            Completed
          </span>
        );
      case "failed":
        return (
          <span className="inline-flex items-center gap-1 rounded-full bg-rose-500/15 px-2.5 py-0.5 text-[11px] font-medium text-rose-300 ring-1 ring-rose-500/30">
            <AlertCircle className="h-3 w-3" />
            {job.error_code === "REJECTED"
              ? "Rejected"
              : job.error_code === "TIMED_OUT"
              ? "Timed Out"
              : "Failed"}
          </span>
        );
      default:
        return (
          <span className="inline-flex items-center gap-1 rounded-full bg-violet-500/20 px-2.5 py-0.5 text-[11px] font-medium text-violet-200 ring-1 ring-violet-500/30">
            <Loader2 className="h-3 w-3 animate-spin" />
            {job.status.charAt(0).toUpperCase() + job.status.slice(1)}
          </span>
        );
    }
  };

  const handleRegenerate = async () => {
    setRegenerating(true);
    try {
      await onRegenerate(job);
    } finally {
      setRegenerating(false);
    }
  };

  const handleCopy = async () => {
    if (!primaryOut) return;
    const url = resolveMediaUrl(primaryOut.video_url, primaryOut.media_token, true);
    const ok = await copyTextToClipboard(url);
    if (ok) {
      setCopied(true);
      onCopyLink?.(url);
      window.setTimeout(() => setCopied(false), 1800);
    }
  };

  return (
    <article
      className={`group flex flex-col overflow-hidden rounded-2xl border bg-[#0b0e16] transition duration-200 ${
        selected
          ? "border-violet-500 ring-1 ring-violet-500/40"
          : "border-white/[0.08] hover:border-violet-500/35"
      }`}
    >
      <div className="relative aspect-video w-full overflow-hidden bg-[#06080d]">
        {job.status === "completed" && primaryOut ? (
          <>
            {primaryOut.thumbnail_url ? (
              <img
                src={resolveMediaUrl(primaryOut.thumbnail_url, primaryOut.media_token)}
                alt={job.prompt}
                className="h-full w-full object-cover transition duration-300 group-hover:scale-105"
              />
            ) : (
              <video
                src={`${resolveMediaUrl(primaryOut.video_url, primaryOut.media_token)}#t=0.2`}
                muted
                playsInline
                preload="metadata"
                className="h-full w-full object-cover"
              />
            )}
            <button
              type="button"
              onClick={() => onPlay(job, 0)}
              aria-label="Play generated video"
              className="absolute inset-0 flex items-center justify-center bg-black/30 opacity-85 transition group-hover:bg-black/45 group-hover:opacity-100"
            >
              <span className="flex h-12 w-12 items-center justify-center rounded-full bg-white/15 text-white backdrop-blur-md ring-1 ring-white/30 transition group-hover:scale-110 group-hover:bg-violet-600">
                <Play className="ml-0.5 h-5 w-5 fill-current" />
              </span>
            </button>

            {job.outputs.length > 1 && (
              <div className="absolute right-2.5 top-2.5 rounded-full bg-black/75 px-2.5 py-0.5 font-mono text-[11px] font-semibold text-white backdrop-blur-md ring-1 ring-white/15">
                {job.outputs.length} clips
              </div>
            )}
          </>
        ) : isActive ? (
          <div className="flex h-full w-full flex-col items-center justify-center gap-3 p-5 text-center">
            <div className="relative flex h-12 w-12 items-center justify-center rounded-full bg-violet-500/15 ring-1 ring-violet-500/30">
              <Loader2 className="h-6 w-6 animate-spin text-violet-400" />
            </div>
            <div className="w-full max-w-[220px] space-y-1.5">
              <div className="text-xs font-medium text-zinc-200">
                {job.status_message || "Generating video..."}
              </div>
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/10">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-violet-500 to-blue-500 transition-all duration-500"
                  style={{ width: `${Math.max(8, job.progress)}%` }}
                />
              </div>
              <div className="font-mono text-[11px] text-zinc-400">{job.progress}%</div>
            </div>
          </div>
        ) : (
          <div className="flex h-full w-full flex-col items-center justify-center gap-2 bg-rose-950/20 p-5 text-center">
            <AlertCircle className="h-7 w-7 text-rose-400" />
            <p className="line-clamp-3 text-xs leading-relaxed text-rose-200/90">
              {job.error_message || "Generation failed."}
            </p>
          </div>
        )}

        <div className="absolute left-2.5 top-2.5 flex items-center gap-2">
          {selectable && job.status === "completed" && primaryOut && (
            <input
              type="checkbox"
              aria-label={`Select ${job.prompt}`}
              checked={selected}
              onChange={() => onToggleSelect?.(job.id)}
              className="h-4 w-4 cursor-pointer rounded border-white/30 bg-black/70 accent-violet-500"
            />
          )}
          <span className="pointer-events-none">{statusBadge()}</span>
        </div>
      </div>

      <div className="flex flex-1 flex-col justify-between gap-3 p-4">
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-1.5 text-[10px] font-medium text-zinc-400">
            <span className="rounded-md bg-white/[0.06] px-2 py-0.5 text-zinc-200">
              {job.model_key === "veo-3.1-quality" ? "Veo 3.1 Quality" : "Veo 3.1 Fast"}
            </span>
            <span className="rounded-md bg-white/[0.05] px-2 py-0.5">
              {job.mode.replace(/_/g, " ")}
            </span>
            {job.enhanced_prompt && (
              <span className="inline-flex items-center gap-0.5 rounded-md bg-violet-500/15 px-1.5 py-0.5 text-violet-300">
                <Sparkles className="h-2.5 w-2.5" />
                Enhanced
              </span>
            )}
            {job.resolution && (
              <span className="rounded-md bg-white/[0.05] px-1.5 py-0.5 font-mono">
                {job.resolution}
              </span>
            )}
            {job.duration_seconds && (
              <span className="rounded-md bg-white/[0.05] px-1.5 py-0.5 font-mono">
                {job.duration_seconds}s
              </span>
            )}
          </div>

          <p className="line-clamp-2 text-xs leading-relaxed text-zinc-200">
            {job.prompt}
          </p>
        </div>

        <div className="flex items-center justify-between gap-2 border-t border-white/[0.06] pt-3">
          <div className="flex items-center gap-1.5 text-[11px] text-zinc-500">
            <Calendar className="h-3.5 w-3.5" />
            <span>{new Date(job.created_at).toLocaleString()}</span>
          </div>

          <div className="flex items-center gap-1">
            {job.status === "completed" && primaryOut && (
              <>
                <button
                  type="button"
                  onClick={handleCopy}
                  title="Copy playable video link"
                  className="rounded-lg border border-white/10 bg-white/[0.03] p-1.5 text-zinc-300 transition hover:border-violet-500/40 hover:bg-violet-500/15 hover:text-white"
                >
                  {copied ? (
                    <Check className="h-3.5 w-3.5 text-emerald-400" />
                  ) : (
                    <Copy className="h-3.5 w-3.5" />
                  )}
                </button>
                <a
                  href={resolveMediaUrl(primaryOut.download_url, primaryOut.media_token)}
                  download
                  title="Download MP4"
                  className="rounded-lg border border-white/10 bg-white/[0.03] p-1.5 text-zinc-300 transition hover:border-blue-500/40 hover:bg-blue-500/15 hover:text-white"
                >
                  <Download className="h-3.5 w-3.5" />
                </a>
              </>
            )}

            <button
              type="button"
              onClick={handleRegenerate}
              disabled={regenerating || isBlocked}
              title={
                cooldownSeconds > 0
                  ? `Wait ${cooldownSeconds}s before regenerating`
                  : "Regenerate with same prompt & settings"
              }
              className="flex items-center gap-1 rounded-lg border border-white/10 bg-white/[0.03] px-2 py-1.5 text-[11px] font-medium text-zinc-300 transition hover:border-violet-500/40 hover:bg-violet-500/15 hover:text-white disabled:cursor-not-allowed disabled:opacity-45"
            >
              {regenerating ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : cooldownSeconds > 0 ? (
                <Clock className="h-3.5 w-3.5 text-amber-400" />
              ) : (
                <RotateCcw className="h-3.5 w-3.5" />
              )}
              <span>{cooldownSeconds > 0 ? `${cooldownSeconds}s` : "Regenerate"}</span>
            </button>

            {!isActive && (
              <button
                type="button"
                onClick={() => onRequestDelete(job)}
                title="Delete generation"
                className="rounded-lg border border-white/10 bg-white/[0.03] p-1.5 text-zinc-400 transition hover:border-rose-500/40 hover:bg-rose-500/15 hover:text-rose-300"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        </div>
      </div>
    </article>
  );
};
