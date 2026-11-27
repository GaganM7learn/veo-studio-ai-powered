import React, { useState } from "react";
import {
  ArrowRight,
  ArrowRightLeft,
  Film,
  Image as ImageIcon,
  Layers,
  Loader2,
  Plus,
  RefreshCw,
  Scissors,
  Trash2,
  Upload,
  UserCheck,
  Users,
  X,
} from "lucide-react";
import {
  CharacterProfile,
  EditOperation,
  GenerationJob,
  GenerationMode,
  MediaAsset,
} from "../../types";

export interface ModeMediaState {
  imageAsset: MediaAsset | null;
  firstFrameAsset: MediaAsset | null;
  lastFrameAsset: MediaAsset | null;
  referenceAssets: { asset: MediaAsset; reference_type: "asset" | "style" }[];
  sourceVideoAsset: MediaAsset | null;
  sourceGeneration: { job: GenerationJob; outputIndex: number } | null;
  maskAsset: MediaAsset | null;
}

interface MediaInputsProps {
  mode: GenerationMode;
  editOperation: EditOperation;
  onChangeEditOperation: (op: EditOperation) => void;
  media: ModeMediaState;
  onChangeMedia: (next: ModeMediaState) => void;
  assets: MediaAsset[];
  characters: CharacterProfile[];
  completedJobs: GenerationJob[];
  onUploadImage: (file: File) => Promise<MediaAsset>;
  onUploadVideo: (file: File) => Promise<MediaAsset>;
  onUploadMaskDataUrl: (dataUrl: string) => Promise<MediaAsset>;
  onUseCharacter: (character: CharacterProfile) => void;
  onOpenCharactersView: () => void;
  onOpenVideoEditor: () => void;
  errors?: Record<string, string>;
}

export const MediaInputs: React.FC<MediaInputsProps> = ({
  mode,
  media,
  onChangeMedia,
  assets,
  characters,
  completedJobs,
  onUploadImage,
  onUploadVideo,
  onUseCharacter,
  onOpenCharactersView,
  onOpenVideoEditor,
  errors = {},
}) => {
  const [uploadingSlot, setUploadingSlot] = useState<string | null>(null);
  const [uploadErr, setUploadErr] = useState<string | null>(null);
  const [pickerTarget, setPickerTarget] = useState<
    null | "image" | "first_frame" | "last_frame" | "reference" | "source_video"
  >(null);

  const imageAssets = assets.filter((a) => a.kind === "image");
  const videoAssets = assets.filter((a) => a.kind === "video");

  const activeVideoSrc = media.sourceGeneration
    ? media.sourceGeneration.job.outputs[media.sourceGeneration.outputIndex]?.video_url || null
    : media.sourceVideoAsset?.file_url || null;

  const handleFileUpload = async (
    slot: "image" | "first_frame" | "last_frame" | "reference" | "source_video",
    files: FileList | null
  ) => {
    if (!files || files.length === 0) return;
    setUploadingSlot(slot);
    setUploadErr(null);
    try {
      if (slot === "source_video") {
        const asset = await onUploadVideo(files[0]);
        onChangeMedia({
          ...media,
          sourceVideoAsset: asset,
          sourceGeneration: null,
        });
      } else if (slot === "reference") {
        const remaining = Math.max(0, 3 - media.referenceAssets.length);
        const picked = Array.from(files).slice(0, remaining);
        const uploaded: { asset: MediaAsset; reference_type: "asset" | "style" }[] = [];
        for (const f of picked) {
          const a = await onUploadImage(f);
          uploaded.push({ asset: a, reference_type: "asset" });
        }
        onChangeMedia({
          ...media,
          referenceAssets: [...media.referenceAssets, ...uploaded].slice(0, 3),
        });
      } else {
        const asset = await onUploadImage(files[0]);
        if (slot === "image") onChangeMedia({ ...media, imageAsset: asset });
        if (slot === "first_frame") onChangeMedia({ ...media, firstFrameAsset: asset });
        if (slot === "last_frame") onChangeMedia({ ...media, lastFrameAsset: asset });
      }
    } catch (err: any) {
      setUploadErr(err?.message || "Upload failed.");
    } finally {
      setUploadingSlot(null);
    }
  };

  const renderImageSlot = (
    label: string,
    slot: "image" | "first_frame" | "last_frame",
    asset: MediaAsset | null,
    errorText?: string
  ) => (
    <div className="space-y-2">
      <div className="flex items-center justify-between">
        <span className="text-xs font-medium text-zinc-300">{label}</span>
        {imageAssets.length > 0 && (
          <button
            type="button"
            onClick={() => setPickerTarget(slot)}
            className="text-[11px] font-medium text-violet-400 hover:text-violet-300"
          >
            Choose from Assets
          </button>
        )}
      </div>

      {asset ? (
        <div className="group relative overflow-hidden rounded-xl border border-white/15 bg-black/40">
          <img
            src={asset.thumbnail_url || asset.file_url}
            alt={asset.original_name}
            className="h-44 w-full object-cover"
          />
          <div className="absolute inset-x-0 bottom-0 flex items-center justify-between gap-2 bg-gradient-to-t from-black/95 via-black/70 to-transparent px-3 py-2 text-xs">
            <span className="truncate font-medium text-zinc-100">{asset.original_name}</span>
            <div className="flex items-center gap-1.5">
              <label className="flex cursor-pointer items-center gap-1 rounded-lg bg-white/15 px-2 py-1 text-[11px] text-white hover:bg-violet-600">
                <RefreshCw className="h-3 w-3" />
                Replace
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  className="hidden"
                  onChange={(e) => {
                    handleFileUpload(slot, e.target.files);
                    e.target.value = "";
                  }}
                />
              </label>
              <button
                type="button"
                onClick={() => {
                  if (slot === "image") onChangeMedia({ ...media, imageAsset: null });
                  if (slot === "first_frame") onChangeMedia({ ...media, firstFrameAsset: null });
                  if (slot === "last_frame") onChangeMedia({ ...media, lastFrameAsset: null });
                }}
                aria-label={`Remove ${label}`}
                className="rounded-lg bg-rose-500/20 p-1.5 text-rose-300 hover:bg-rose-500/40"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        </div>
      ) : (
        <label className="flex h-44 cursor-pointer flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-white/15 bg-white/[0.02] px-4 text-center transition hover:border-violet-500/50 hover:bg-violet-500/5">
          {uploadingSlot === slot ? (
            <Loader2 className="h-6 w-6 animate-spin text-violet-400" />
          ) : (
            <Upload className="h-6 w-6 text-zinc-400" />
          )}
          <div className="text-xs font-medium text-zinc-300">
            {uploadingSlot === slot ? "Uploading & validating..." : `Upload ${label}`}
          </div>
          <div className="text-[11px] text-zinc-500">PNG, JPG, WEBP up to 20 MB</div>
          <input
            type="file"
            accept="image/png,image/jpeg,image/webp"
            className="hidden"
            onChange={(e) => {
              handleFileUpload(slot, e.target.files);
              e.target.value = "";
            }}
          />
        </label>
      )}
      {errorText && <p className="text-xs text-rose-400">{errorText}</p>}
    </div>
  );

  if (mode === "text_to_video") {
    return null;
  }

  // Honest FFmpeg Video Editor launch panel when Video Editing mode is selected
  if (mode === "video_editing") {
    return (
      <div className="rounded-2xl border border-blue-500/30 bg-[#0b0e16] p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-1">
            <h4 className="font-display text-sm font-semibold text-white flex items-center gap-2">
              <Scissors className="h-4 w-4 text-blue-400" />
              Local Video Editing & Stitching (FFmpeg)
            </h4>
            <p className="text-xs text-zinc-400">
              VeoStudio AI provides real local timeline editing, scene arrangement, trimming, audio mixing, and MP4 stitching using FFmpeg. AI object removal and AI outpainting are not simulated.
            </p>
          </div>
          <button
            type="button"
            onClick={onOpenVideoEditor}
            className="flex items-center gap-2 rounded-xl bg-gradient-to-r from-violet-600 to-blue-600 px-4 py-2.5 text-xs font-semibold text-white hover:brightness-110"
          >
            <Scissors className="h-4 w-4" />
            <span>Open Video Editor Workspace</span>
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="rounded-2xl border border-white/[0.08] bg-[#0b0e16]/85 p-4 space-y-4">
      {uploadErr && (
        <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-300">
          {uploadErr}
        </div>
      )}

      {mode === "image_to_video" &&
        renderImageSlot("Source Image", "image", media.imageAsset, errors.image_asset_id)}

      {mode === "first_frame_to_video" &&
        renderImageSlot(
          "Opening First Frame",
          "first_frame",
          media.firstFrameAsset,
          errors.first_frame_asset_id
        )}

      {mode === "first_and_last_frame_to_video" && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <span className="text-xs font-semibold text-zinc-200">
                First & Last Frame Keyframe Transition
              </span>
              <p className="text-[11px] text-zinc-400">
                Upload starting and ending frames side by side to generate an 8s Veo 3.1 interpolation transition.
              </p>
            </div>
            <button
              type="button"
              disabled={!media.firstFrameAsset && !media.lastFrameAsset}
              onClick={() =>
                onChangeMedia({
                  ...media,
                  firstFrameAsset: media.lastFrameAsset,
                  lastFrameAsset: media.firstFrameAsset,
                })
              }
              className="flex items-center gap-1.5 rounded-lg border border-white/10 bg-white/[0.03] px-2.5 py-1 text-[11px] text-zinc-300 hover:bg-white/10 disabled:opacity-40"
            >
              <ArrowRightLeft className="h-3 w-3" />
              Swap Frames
            </button>
          </div>
          <div className="grid gap-4 md:grid-cols-2 items-start">
            {renderImageSlot(
              "Starting Frame (First Frame)",
              "first_frame",
              media.firstFrameAsset,
              errors.first_frame_asset_id
            )}
            {renderImageSlot(
              "Ending Frame (Last Frame)",
              "last_frame",
              media.lastFrameAsset,
              errors.last_frame_asset_id
            )}
          </div>
          {media.firstFrameAsset && media.lastFrameAsset && (
            <div className="flex items-center justify-center gap-2 rounded-xl border border-violet-500/25 bg-violet-500/5 py-2 text-[11px] text-violet-200">
              <span>{media.firstFrameAsset.original_name}</span>
              <ArrowRight className="h-3.5 w-3.5 text-violet-400" />
              <span>Veo 3.1 Transition</span>
              <ArrowRight className="h-3.5 w-3.5 text-violet-400" />
              <span>{media.lastFrameAsset.original_name}</span>
            </div>
          )}
        </div>
      )}

      {mode === "ingredients_to_video" && (
        <div className="space-y-4">
          {/* Saved Character Consistency Quick-Load */}
          <div className="rounded-xl border border-white/[0.07] bg-black/25 p-3 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="flex items-center gap-1.5 text-xs font-semibold text-zinc-200">
                <Users className="h-3.5 w-3.5 text-violet-400" />
                Saved Character Profiles
              </span>
              <button
                type="button"
                onClick={onOpenCharactersView}
                className="text-[11px] font-medium text-violet-400 hover:text-violet-300"
              >
                Manage Characters →
              </button>
            </div>
            {characters.length === 0 ? (
              <p className="text-[11px] text-zinc-500">
                No saved characters yet. Create reusable profiles in the Characters tab or upload up to 3 references below.
              </p>
            ) : (
              <div className="flex flex-wrap gap-2">
                {characters.map((ch) => (
                  <button
                    key={ch.id}
                    type="button"
                    onClick={() => onUseCharacter(ch)}
                    className="flex items-center gap-2 rounded-xl border border-white/10 bg-white/[0.03] px-2.5 py-1.5 text-xs text-zinc-200 hover:border-violet-500/50 hover:bg-violet-500/15"
                  >
                    {ch.reference_assets[0] ? (
                      <img
                        src={ch.reference_assets[0].thumbnail_url || ch.reference_assets[0].file_url}
                        alt={ch.name}
                        className="h-5 w-5 rounded-full object-cover"
                      />
                    ) : (
                      <UserCheck className="h-3.5 w-3.5 text-violet-400" />
                    )}
                    <span>{ch.name}</span>
                    <span className="text-[10px] text-zinc-400">
                      ({ch.reference_assets.length})
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="flex items-center gap-2 text-xs font-semibold text-zinc-200">
                <Layers className="h-4 w-4 text-violet-400" />
                <span>Reference Ingredients ({media.referenceAssets.length} / 3)</span>
              </div>
              <p className="text-[11px] text-zinc-400">
                Upload up to 3 reference images (characters, objects, or scene styles) for Veo 3.1 consistency.
              </p>
            </div>
            {imageAssets.length > 0 && media.referenceAssets.length < 3 && (
              <button
                type="button"
                onClick={() => setPickerTarget("reference")}
                className="text-xs font-medium text-violet-400 hover:text-violet-300"
              >
                Pick from Assets
              </button>
            )}
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            {media.referenceAssets.map((item, idx) => (
              <div
                key={`${item.asset.id}-${idx}`}
                className="overflow-hidden rounded-xl border border-white/15 bg-black/40"
              >
                <div className="relative h-28">
                  <img
                    src={item.asset.thumbnail_url || item.asset.file_url}
                    alt={item.asset.original_name}
                    className="h-full w-full object-cover"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      const next = [...media.referenceAssets];
                      next.splice(idx, 1);
                      onChangeMedia({ ...media, referenceAssets: next });
                    }}
                    className="absolute right-2 top-2 rounded-lg bg-black/70 p-1 text-rose-300 hover:bg-rose-600 hover:text-white"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
                <div className="flex items-center justify-between gap-1 px-2.5 py-2 text-[11px]">
                  <span className="truncate text-zinc-300">{item.asset.original_name}</span>
                  <select
                    value={item.reference_type}
                    onChange={(e) => {
                      const next = [...media.referenceAssets];
                      next[idx] = {
                        ...next[idx],
                        reference_type: e.target.value as "asset" | "style",
                      };
                      onChangeMedia({ ...media, referenceAssets: next });
                    }}
                    className="rounded-md border border-white/10 bg-[#131722] px-1.5 py-0.5 text-[10px] text-violet-300"
                  >
                    <option value="asset">Subject / Object</option>
                    <option value="style">Scene / Style</option>
                  </select>
                </div>
              </div>
            ))}

            {media.referenceAssets.length < 3 && (
              <label className="flex h-36 cursor-pointer flex-col items-center justify-center gap-1.5 rounded-xl border border-dashed border-white/15 bg-white/[0.02] p-3 text-center transition hover:border-violet-500/50 hover:bg-violet-500/5">
                {uploadingSlot === "reference" ? (
                  <Loader2 className="h-5 w-5 animate-spin text-violet-400" />
                ) : (
                  <Plus className="h-5 w-5 text-zinc-400" />
                )}
                <span className="text-xs font-medium text-zinc-300">Add Ingredient</span>
                <span className="text-[10px] text-zinc-500">
                  Up to {3 - media.referenceAssets.length} more
                </span>
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  multiple
                  className="hidden"
                  onChange={(e) => {
                    handleFileUpload("reference", e.target.files);
                    e.target.value = "";
                  }}
                />
              </label>
            )}
          </div>
          {errors.reference_asset_ids && (
            <p className="text-xs text-rose-400">{errors.reference_asset_ids}</p>
          )}
        </div>
      )}

      {mode === "video_extension" && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <span className="text-xs font-semibold text-zinc-200">
                Source Video for Extension
              </span>
              <p className="text-[11px] text-zinc-400">
                Select a previously generated Veo clip or upload an MP4 video. Aspect ratio and framing are maintained automatically.
              </p>
            </div>
            {(completedJobs.length > 0 || videoAssets.length > 0) && (
              <button
                type="button"
                onClick={() => setPickerTarget("source_video")}
                className="text-xs font-medium text-violet-400 hover:text-violet-300"
              >
                Browse All Clips
              </button>
            )}
          </div>

          {activeVideoSrc ? (
            <div className="overflow-hidden rounded-xl border border-white/15 bg-black">
              <video
                src={activeVideoSrc}
                controls
                muted
                className="max-h-56 w-full object-contain bg-black"
              />
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/10 bg-[#0d1018] px-3 py-2 text-xs">
                <div className="min-w-0">
                  <div className="truncate font-medium text-zinc-200">
                    {media.sourceGeneration
                      ? `Veo Clip: ${media.sourceGeneration.job.prompt.slice(0, 60)}`
                      : media.sourceVideoAsset?.original_name}
                  </div>
                  {media.sourceGeneration && (
                    <div className="text-[10px] text-blue-300">
                      Maintained settings: {media.sourceGeneration.job.aspect_ratio || "source"} •{" "}
                      {media.sourceGeneration.job.resolution || "720p"} •{" "}
                      {media.sourceGeneration.job.model_key === "veo-3.1-quality"
                        ? "Veo 3.1 Quality"
                        : "Veo 3.1 Fast"}
                    </div>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() =>
                    onChangeMedia({
                      ...media,
                      sourceVideoAsset: null,
                      sourceGeneration: null,
                    })
                  }
                  className="flex items-center gap-1 rounded-lg bg-rose-500/15 px-2 py-1 text-rose-300 hover:bg-rose-500/30"
                >
                  <Trash2 className="h-3 w-3" />
                  Remove
                </button>
              </div>
            </div>
          ) : (
            <div className="space-y-3">
              {completedJobs.length > 0 && (
                <div className="grid gap-2 sm:grid-cols-2">
                  {completedJobs.slice(0, 4).map((job) => {
                    const out = job.outputs[0];
                    if (!out) return null;
                    return (
                      <button
                        key={job.id}
                        type="button"
                        onClick={() =>
                          onChangeMedia({
                            ...media,
                            sourceGeneration: { job, outputIndex: 0 },
                            sourceVideoAsset: null,
                          })
                        }
                        className="flex items-center gap-2.5 rounded-xl border border-white/10 bg-white/[0.02] p-2 text-left hover:border-violet-500/50 hover:bg-violet-500/10"
                      >
                        <div className="h-12 w-20 shrink-0 overflow-hidden rounded-lg bg-black">
                          {out.thumbnail_url ? (
                            <img
                              src={out.thumbnail_url}
                              alt={job.prompt}
                              className="h-full w-full object-cover"
                            />
                          ) : (
                            <video
                              src={`${out.video_url}#t=0.2`}
                              muted
                              preload="metadata"
                              className="h-full w-full object-cover"
                            />
                          )}
                        </div>
                        <div className="min-w-0">
                          <div className="line-clamp-1 text-xs font-medium text-zinc-200">
                            {job.prompt}
                          </div>
                          <div className="text-[10px] text-zinc-400">
                            {job.aspect_ratio || "16:9"} • {job.resolution || "720p"}
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}

              <label className="flex h-32 cursor-pointer flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-white/15 bg-white/[0.02] px-4 text-center transition hover:border-blue-500/50 hover:bg-blue-500/5">
                {uploadingSlot === "source_video" ? (
                  <Loader2 className="h-6 w-6 animate-spin text-blue-400" />
                ) : (
                  <Film className="h-6 w-6 text-zinc-400" />
                )}
                <div className="text-xs font-medium text-zinc-300">
                  {uploadingSlot === "source_video"
                    ? "Uploading video..."
                    : "Or Upload Source Video (MP4, MOV, WEBM)"}
                </div>
                <input
                  type="file"
                  accept="video/mp4,video/quicktime,video/webm"
                  className="hidden"
                  onChange={(e) => {
                    handleFileUpload("source_video", e.target.files);
                    e.target.value = "";
                  }}
                />
              </label>
            </div>
          )}
          {errors.source_video && <p className="text-xs text-rose-400">{errors.source_video}</p>}
        </div>
      )}

      {/* Asset / Clip Picker Modal */}
      {pickerTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm">
          <div className="w-full max-w-2xl rounded-2xl border border-white/15 bg-[#0c0f18] p-5 shadow-2xl">
            <div className="mb-4 flex items-center justify-between">
              <h4 className="font-display text-sm font-semibold text-white">
                Select {pickerTarget === "source_video" ? "Video Clip" : "Image Asset"}
              </h4>
              <button
                type="button"
                onClick={() => setPickerTarget(null)}
                className="rounded-lg p-1 text-zinc-400 hover:bg-white/10 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {pickerTarget === "source_video" ? (
              <div className="max-h-96 space-y-4 overflow-y-auto pr-1">
                {completedJobs.length > 0 && (
                  <div className="space-y-2">
                    <div className="text-[11px] font-semibold uppercase tracking-wider text-violet-300">
                      Completed Veo Generations
                    </div>
                    <div className="grid gap-2.5 sm:grid-cols-2">
                      {completedJobs.flatMap((job) =>
                        job.outputs.map((out) => (
                          <button
                            key={`${job.id}-${out.index}`}
                            type="button"
                            onClick={() => {
                              onChangeMedia({
                                ...media,
                                sourceGeneration: { job, outputIndex: out.index },
                                sourceVideoAsset: null,
                              });
                              setPickerTarget(null);
                            }}
                            className="flex items-center gap-3 rounded-xl border border-white/10 bg-white/[0.02] p-2.5 text-left hover:border-violet-500/50 hover:bg-violet-500/10"
                          >
                            <div className="h-14 w-24 shrink-0 overflow-hidden rounded-lg bg-black">
                              {out.thumbnail_url ? (
                                <img
                                  src={out.thumbnail_url}
                                  alt={job.prompt}
                                  className="h-full w-full object-cover"
                                />
                              ) : (
                                <video
                                  src={out.video_url}
                                  muted
                                  preload="metadata"
                                  className="h-full w-full object-cover"
                                />
                              )}
                            </div>
                            <div className="min-w-0 flex-1">
                              <div className="line-clamp-2 text-xs font-medium text-zinc-200">
                                {job.prompt}
                              </div>
                              <div className="mt-1 text-[10px] text-zinc-500">
                                {job.resolution} • {job.aspect_ratio || "auto"}
                              </div>
                            </div>
                          </button>
                        ))
                      )}
                    </div>
                  </div>
                )}

                {videoAssets.length > 0 && (
                  <div className="space-y-2">
                    <div className="text-[11px] font-semibold uppercase tracking-wider text-blue-300">
                      Uploaded Videos
                    </div>
                    <div className="grid gap-2.5 sm:grid-cols-2">
                      {videoAssets.map((a) => (
                        <button
                          key={a.id}
                          type="button"
                          onClick={() => {
                            onChangeMedia({
                              ...media,
                              sourceVideoAsset: a,
                              sourceGeneration: null,
                            });
                            setPickerTarget(null);
                          }}
                          className="flex items-center gap-3 rounded-xl border border-white/10 bg-white/[0.02] p-2.5 text-left hover:border-blue-500/50 hover:bg-blue-500/10"
                        >
                          <Film className="h-6 w-6 shrink-0 text-blue-400" />
                          <div className="min-w-0">
                            <div className="truncate text-xs font-medium text-zinc-200">
                              {a.original_name}
                            </div>
                            <div className="text-[10px] text-zinc-500">
                              {(a.size_bytes / (1024 * 1024)).toFixed(1)} MB
                            </div>
                          </div>
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            ) : (
              <div className="grid max-h-96 grid-cols-2 gap-3 overflow-y-auto sm:grid-cols-3">
                {imageAssets.map((a) => (
                  <button
                    key={a.id}
                    type="button"
                    onClick={() => {
                      if (pickerTarget === "image") onChangeMedia({ ...media, imageAsset: a });
                      if (pickerTarget === "first_frame")
                        onChangeMedia({ ...media, firstFrameAsset: a });
                      if (pickerTarget === "last_frame")
                        onChangeMedia({ ...media, lastFrameAsset: a });
                      if (pickerTarget === "reference" && media.referenceAssets.length < 3) {
                        onChangeMedia({
                          ...media,
                          referenceAssets: [
                            ...media.referenceAssets,
                            { asset: a, reference_type: "asset" },
                          ],
                        });
                      }
                      setPickerTarget(null);
                    }}
                    className="group overflow-hidden rounded-xl border border-white/10 bg-white/[0.02] text-left hover:border-violet-500/50"
                  >
                    <img
                      src={a.thumbnail_url || a.file_url}
                      alt={a.original_name}
                      className="h-24 w-full object-cover transition group-hover:scale-105"
                    />
                    <div className="truncate px-2 py-1.5 text-[11px] text-zinc-300">
                      {a.original_name}
                    </div>
                  </button>
                ))}
                {imageAssets.length === 0 && (
                  <div className="col-span-full py-8 text-center text-xs text-zinc-500">
                    <ImageIcon className="mx-auto mb-2 h-6 w-6 text-zinc-600" />
                    No uploaded images in your Assets yet.
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
