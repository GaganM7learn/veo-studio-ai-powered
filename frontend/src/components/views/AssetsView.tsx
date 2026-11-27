import React, { useMemo, useRef, useState } from "react";
import { Film, ImagePlus, Images, Loader2, Music, Trash2, Upload } from "lucide-react";
import { MediaAsset } from "../../types";
import { resolveMediaUrl } from "../../api/client";
import { CardSkeletonGrid } from "../ui/Skeletons";

interface AssetsViewProps {
  assets: MediaAsset[];
  loading?: boolean;
  onUploadImage: (file: File) => Promise<MediaAsset>;
  onUploadVideo: (file: File) => Promise<MediaAsset>;
  onRequestDeleteAsset: (asset: MediaAsset) => void;
  onUseImageAsset: (asset: MediaAsset, target: "image" | "first_frame" | "ingredient") => void;
  onUseVideoAsset: (asset: MediaAsset) => void;
}

export const AssetsView: React.FC<AssetsViewProps> = ({
  assets,
  loading = false,
  onUploadImage,
  onUploadVideo,
  onRequestDeleteAsset,
  onUseImageAsset,
  onUseVideoAsset,
}) => {
  const [filter, setFilter] = useState<"all" | "image" | "video" | "audio">("all");
  const [uploading, setUploading] = useState<null | "image" | "video">(null);
  const [error, setError] = useState<string | null>(null);
  const imgInput = useRef<HTMLInputElement | null>(null);
  const vidInput = useRef<HTMLInputElement | null>(null);

  const filtered = useMemo(
    () => (filter === "all" ? assets : assets.filter((a) => a.kind === filter)),
    [assets, filter]
  );

  const handleUpload = async (kind: "image" | "video", files: FileList | null) => {
    if (!files || files.length === 0) return;
    setUploading(kind);
    setError(null);
    try {
      for (const file of Array.from(files)) {
        if (kind === "image") await onUploadImage(file);
        else await onUploadVideo(file);
      }
    } catch (err: any) {
      setError(err?.message || "Upload failed.");
    } finally {
      setUploading(null);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-white/[0.06] pb-6">
        <div className="space-y-1.5">
          <div className="inline-flex items-center gap-2 rounded-full border border-blue-500/30 bg-blue-500/10 px-3 py-1 text-[11px] font-medium text-blue-300">
            <Images className="h-3.5 w-3.5" />
            <span>Media Vault</span>
          </div>
          <h1 className="font-display text-2xl font-bold text-white">Assets</h1>
          <p className="text-xs text-zinc-400">
            Upload and manage starting frames, ingredient references, source videos, and masks for instant reuse.
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <input
            ref={imgInput}
            type="file"
            multiple
            accept="image/png,image/jpeg,image/webp"
            className="hidden"
            onChange={(e) => {
              handleUpload("image", e.target.files);
              e.target.value = "";
            }}
          />
          <button
            type="button"
            disabled={uploading !== null}
            onClick={() => imgInput.current?.click()}
            className="flex items-center gap-2 rounded-xl bg-gradient-to-r from-violet-600 to-blue-600 px-4 py-2.5 text-xs font-semibold text-white hover:brightness-110 disabled:opacity-50"
          >
            {uploading === "image" ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <ImagePlus className="h-4 w-4" />
            )}
            <span>Upload Images</span>
          </button>

          <input
            ref={vidInput}
            type="file"
            accept="video/mp4,video/quicktime,video/webm"
            className="hidden"
            onChange={(e) => {
              handleUpload("video", e.target.files);
              e.target.value = "";
            }}
          />
          <button
            type="button"
            disabled={uploading !== null}
            onClick={() => vidInput.current?.click()}
            className="flex items-center gap-2 rounded-xl border border-white/10 bg-white/[0.04] px-4 py-2.5 text-xs font-semibold text-zinc-200 hover:bg-white/10 disabled:opacity-50"
          >
            {uploading === "video" ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Upload className="h-4 w-4" />
            )}
            <span>Upload Video</span>
          </button>
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-xs text-rose-200">
          {error}
        </div>
      )}

      <div className="flex gap-2">
        {(["all", "image", "video", "audio"] as const).map((tab) => (
          <button
            key={tab}
            type="button"
            onClick={() => setFilter(tab)}
            className={`rounded-xl px-3.5 py-1.5 text-xs font-medium capitalize transition ${
              filter === tab
                ? "bg-violet-600 text-white"
                : "border border-white/[0.08] bg-white/[0.02] text-zinc-400 hover:text-white"
            }`}
          >
            {tab === "all" ? `All (${assets.length})` : `${tab === "audio" ? "Audio" : `${tab}s`}`}
          </button>
        ))}
      </div>

      {loading ? (
        <CardSkeletonGrid count={4} />
      ) : filtered.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-white/10 py-12 text-center text-xs text-zinc-500">
          No assets in this category yet. Upload images or video clips above.
        </div>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {filtered.map((asset) => (
            <div
              key={asset.id}
              className="flex flex-col overflow-hidden rounded-2xl border border-white/[0.08] bg-[#0b0e16]"
            >
              <div className="relative aspect-video bg-black">
                {asset.kind === "video" ? (
                  <video
                    src={`${resolveMediaUrl(asset.file_url, asset.media_token)}#t=0.1`}
                    muted
                    controls
                    preload="metadata"
                    className="h-full w-full object-cover"
                  />
                ) : asset.kind === "audio" ? (
                  <div className="flex h-full flex-col items-center justify-center gap-2 bg-[#0b0f1c] p-3">
                    <Music className="h-7 w-7 text-violet-400" />
                    <audio src={resolveMediaUrl(asset.file_url, asset.media_token)} controls className="w-full h-8" />
                  </div>
                ) : (
                  <img
                    src={resolveMediaUrl(asset.thumbnail_url || asset.file_url, asset.media_token)}
                    alt={asset.original_name}
                    className="h-full w-full object-cover"
                  />
                )}
                <span className="absolute left-2 top-2 rounded-md bg-black/75 px-2 py-0.5 text-[10px] font-medium uppercase text-zinc-200">
                  {asset.kind}
                </span>
              </div>

              <div className="flex flex-1 flex-col justify-between gap-3 p-3.5">
                <div>
                  <div className="truncate text-xs font-semibold text-zinc-100">
                    {asset.original_name}
                  </div>
                  <div className="mt-0.5 font-mono text-[10px] text-zinc-500">
                    {asset.width && asset.height ? `${asset.width}×${asset.height} • ` : ""}
                    {(asset.size_bytes / 1024).toFixed(0)} KB
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-1.5 border-t border-white/[0.06] pt-2.5">
                  {asset.kind === "image" ? (
                    <div className="flex flex-wrap gap-1">
                      <button
                        type="button"
                        onClick={() => onUseImageAsset(asset, "image")}
                        className="rounded-lg bg-violet-500/15 px-2 py-1 text-[10px] font-medium text-violet-300 hover:bg-violet-500/25"
                      >
                        Img2Vid
                      </button>
                      <button
                        type="button"
                        onClick={() => onUseImageAsset(asset, "first_frame")}
                        className="rounded-lg bg-blue-500/15 px-2 py-1 text-[10px] font-medium text-blue-300 hover:bg-blue-500/25"
                      >
                        1st Frame
                      </button>
                      <button
                        type="button"
                        onClick={() => onUseImageAsset(asset, "ingredient")}
                        className="rounded-lg bg-white/[0.06] px-2 py-1 text-[10px] font-medium text-zinc-300 hover:bg-white/15"
                      >
                        +Ingredient
                      </button>
                    </div>
                  ) : asset.kind === "video" ? (
                    <button
                      type="button"
                      onClick={() => onUseVideoAsset(asset)}
                      className="flex items-center gap-1 rounded-lg bg-blue-500/15 px-2.5 py-1 text-[10px] font-medium text-blue-300 hover:bg-blue-500/25"
                    >
                      <Film className="h-3 w-3" /> Extend
                    </button>
                  ) : (
                    <span className="text-[10px] text-zinc-500">Editing Mask</span>
                  )}

                  <button
                    type="button"
                    onClick={() => onRequestDeleteAsset(asset)}
                    className="rounded-lg p-1.5 text-zinc-400 hover:bg-rose-500/15 hover:text-rose-300"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

