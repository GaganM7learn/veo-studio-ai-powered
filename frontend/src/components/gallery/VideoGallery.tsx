import React from "react";
import { Film } from "lucide-react";
import { GenerationJob } from "../../types";
import { VideoCardSkeletonGrid } from "../ui/Skeletons";
import { VideoCard } from "./VideoCard";

interface VideoGalleryProps {
  title: string;
  subtitle?: string;
  videos: GenerationJob[];
  loading?: boolean;
  onPlay: (job: GenerationJob, index?: number) => void;
  onRequestDelete: (job: GenerationJob) => void;
  onRegenerate: (job: GenerationJob) => Promise<void>;
  onCopyLink?: (url: string) => void;
  selectable?: boolean;
  selectedIds?: string[];
  onToggleSelect?: (jobId: string) => void;
  cooldownSeconds: number;
  isBlocked: boolean;
  emptyText?: string;
}

export const VideoGallery: React.FC<VideoGalleryProps> = ({
  title,
  subtitle,
  videos,
  loading = false,
  onPlay,
  onRequestDelete,
  onRegenerate,
  onCopyLink,
  selectable = false,
  selectedIds = [],
  onToggleSelect,
  cooldownSeconds,
  isBlocked,
  emptyText = "No generations yet. Submit a prompt above to create your first real Veo 3.1 clip.",
}) => {
  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h2 className="font-display text-lg font-semibold text-white">{title}</h2>
          {subtitle && <p className="text-xs text-zinc-400">{subtitle}</p>}
        </div>
        <span className="font-mono text-xs text-zinc-500">
          {videos.length} {videos.length === 1 ? "generation" : "generations"}
        </span>
      </div>

      {loading ? (
        <VideoCardSkeletonGrid count={3} />
      ) : videos.length === 0 ? (
        <div className="flex flex-col items-center justify-center gap-3 rounded-2xl border border-dashed border-white/10 bg-[#0b0e16]/50 px-6 py-12 text-center">
          <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-white/[0.04] text-zinc-500">
            <Film className="h-6 w-6" />
          </div>
          <p className="max-w-md text-xs leading-relaxed text-zinc-400">{emptyText}</p>
        </div>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {videos.map((job) => (
            <VideoCard
              key={job.id}
              job={job}
              onPlay={onPlay}
              onRequestDelete={onRequestDelete}
              onRegenerate={onRegenerate}
              onCopyLink={onCopyLink}
              selectable={selectable}
              selected={selectedIds.includes(job.id)}
              onToggleSelect={onToggleSelect}
              cooldownSeconds={cooldownSeconds}
              isBlocked={isBlocked}
            />
          ))}
        </div>
      )}
    </section>
  );
};
