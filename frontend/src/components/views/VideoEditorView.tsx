import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  Film,
  Info,
  Loader2,
  Music,
  Pause,
  Play,
  Plus,
  Scissors,
  Trash2,
  Upload,
  Volume2,
  VolumeX,
} from "lucide-react";
import { apiFetch } from "../../api/client";
import { copyTextToClipboard } from "../../utils/clipboard";
import {
  EditorCapabilities,
  EditorClip,
  EditorExport,
  GenerationJob,
  MediaAsset,
} from "../../types";

interface VideoEditorViewProps {
  timelineClips: EditorClip[];
  onChangeTimelineClips: React.Dispatch<React.SetStateAction<EditorClip[]>>;
  completedJobs: GenerationJob[];
  assets: MediaAsset[];
  onUploadVideo: (file: File) => Promise<MediaAsset>;
  onUploadAudio: (file: File) => Promise<MediaAsset>;
  onNotify: (type: "success" | "error", msg: string) => void;
}

export const VideoEditorView: React.FC<VideoEditorViewProps> = ({
  timelineClips,
  onChangeTimelineClips,
  completedJobs,
  assets,
  onUploadVideo,
  onUploadAudio,
  onNotify,
}) => {
  const [capabilities, setCapabilities] = useState<EditorCapabilities | null>(null);
  const [exportsList, setExportsList] = useState<EditorExport[]>([]);
  const [selectedUid, setSelectedUid] = useState<string | null>(
    timelineClips[0]?.uid || null
  );

  // Audio track state
  const [audioAsset, setAudioAsset] = useState<MediaAsset | null>(null);
  const [audioVolume, setAudioVolume] = useState(0.85);
  const [audioOffset, setAudioOffset] = useState(0);
  const [replaceOriginalAudio, setReplaceOriginalAudio] = useState(false);

  // Export configuration
  const [exportTitle, setExportTitle] = useState("VeoStudio Cut");
  const [resolutionPreset, setResolutionPreset] = useState("720p_landscape");
  const [fps, setFps] = useState<24 | 30>(24);
  const [exporting, setExporting] = useState(false);
  const [uploadingAudio, setUploadingAudio] = useState(false);
  const [uploadingVideo, setUploadingVideo] = useState(false);

  // Real sequence preview playback state
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [isPlayingSequence, setIsPlayingSequence] = useState(false);
  const [playheadSec, setPlayheadSec] = useState(0);

  const videoAssets = assets.filter((a) => a.kind === "video");
  const audioAssets = assets.filter((a) => a.kind === "audio");

  const loadEditorData = useCallback(async () => {
    try {
      const [caps, exps] = await Promise.all([
        apiFetch<EditorCapabilities>("/api/editor/capabilities"),
        apiFetch<{ exports: EditorExport[] }>("/api/editor/exports"),
      ]);
      setCapabilities(caps);
      setExportsList(exps.exports);
    } catch {
      // Ignore
    }
  }, []);

  useEffect(() => {
    loadEditorData();
  }, [loadEditorData]);

  useEffect(() => {
    if (timelineClips.length === 0) {
      setIsPlayingSequence(false);
      setPlayheadSec(0);
      setSelectedUid(null);
      return;
    }
    if (!selectedUid || !timelineClips.some((c) => c.uid === selectedUid)) {
      setSelectedUid(timelineClips[0].uid);
    }
  }, [timelineClips, selectedUid]);

  const selectedClip =
    timelineClips.find((c) => c.uid === selectedUid) || timelineClips[0] || null;
  const selectedIdx = selectedClip
    ? timelineClips.findIndex((c) => c.uid === selectedClip.uid)
    : -1;

  // Enforce trim_start / trim_end bounds during preview playback
  useEffect(() => {
    const el = videoRef.current;
    if (!el || !selectedClip) return;
    if (el.currentTime < selectedClip.trim_start || el.currentTime > selectedClip.trim_end) {
      el.currentTime = selectedClip.trim_start;
    }
  }, [selectedClip]);

  const handleTimeUpdate = () => {
    const el = videoRef.current;
    if (!el || !selectedClip) return;
    setPlayheadSec(el.currentTime);
    if (el.currentTime >= selectedClip.trim_end) {
      if (isPlayingSequence && selectedIdx >= 0 && selectedIdx < timelineClips.length - 1) {
        const next = timelineClips[selectedIdx + 1];
        setSelectedUid(next.uid);
        window.setTimeout(() => {
          if (videoRef.current) {
            videoRef.current.currentTime = next.trim_start;
            videoRef.current.play().catch(() => {});
          }
        }, 60);
      } else {
        el.pause();
        setIsPlayingSequence(false);
        el.currentTime = selectedClip.trim_start;
      }
    }
  };

  const togglePlay = () => {
    const el = videoRef.current;
    if (!el || !selectedClip) return;
    if (el.paused) {
      if (el.currentTime < selectedClip.trim_start || el.currentTime >= selectedClip.trim_end) {
        el.currentTime = selectedClip.trim_start;
      }
      el.play().catch(() => {});
      setIsPlayingSequence(true);
    } else {
      el.pause();
      setIsPlayingSequence(false);
    }
  };

  const addGenerationToTimeline = (job: GenerationJob, outputIndex = 0) => {
    const out = job.outputs[outputIndex];
    if (!out) return;
    const dur = Number(out.duration_seconds || job.duration_seconds || 8);
    const clip: EditorClip = {
      uid: `${job.id}_${outputIndex}_${Date.now()}`,
      title: job.prompt.slice(0, 36) || "Generated Clip",
      source_type: "generation",
      source_id: job.id,
      output_index: outputIndex,
      video_url: out.video_url,
      thumbnail_url: out.thumbnail_url,
      source_duration: dur,
      trim_start: 0,
      trim_end: dur,
      volume: 1,
      mute_audio: false,
    };
    onChangeTimelineClips((prev) => [...prev, clip]);
    setSelectedUid(clip.uid);
  };

  const addVideoAssetToTimeline = (asset: MediaAsset) => {
    const dur = Number(asset.duration_seconds || 8);
    const clip: EditorClip = {
      uid: `${asset.id}_${Date.now()}`,
      title: asset.original_name,
      source_type: "asset",
      source_id: asset.id,
      output_index: 0,
      video_url: asset.file_url,
      thumbnail_url: asset.thumbnail_url,
      source_duration: dur,
      trim_start: 0,
      trim_end: dur,
      volume: 1,
      mute_audio: false,
    };
    onChangeTimelineClips((prev) => [...prev, clip]);
    setSelectedUid(clip.uid);
  };

  const updateSelectedClip = (patch: Partial<EditorClip>) => {
    if (!selectedClip) return;
    onChangeTimelineClips((prev) =>
      prev.map((c) => (c.uid === selectedClip.uid ? { ...c, ...patch } : c))
    );
  };

  const moveClip = (idx: number, dir: -1 | 1) => {
    const target = idx + dir;
    if (target < 0 || target >= timelineClips.length) return;
    const next = [...timelineClips];
    const [moved] = next.splice(idx, 1);
    next.splice(target, 0, moved);
    onChangeTimelineClips(next);
  };

  const totalDuration = timelineClips.reduce(
    (sum, c) => sum + Math.max(0.1, c.trim_end - c.trim_start),
    0
  );

  const handleExport = async () => {
    if (timelineClips.length === 0) {
      onNotify("error", "Add at least one clip to the timeline before exporting.");
      return;
    }
    setExporting(true);
    try {
      const res = await apiFetch<{ export: EditorExport }>("/api/editor/export", {
        method: "POST",
        body: JSON.stringify({
          title: exportTitle.trim() || "VeoStudio Cut",
          resolution_preset: resolutionPreset,
          fps,
          clips: timelineClips.map((c) => ({
            source_type: c.source_type,
            source_id: c.source_id,
            output_index: c.output_index,
            trim_start: c.trim_start,
            trim_end: c.trim_end,
            volume: c.volume,
            mute_audio: c.mute_audio,
          })),
          audio_track: audioAsset
            ? {
                asset_id: audioAsset.id,
                start_offset: audioOffset,
                volume: audioVolume,
                replace_original: replaceOriginalAudio,
              }
            : null,
        }),
      });
      setExportsList((prev) => [res.export, ...prev]);
      onNotify("success", `Exported "${res.export.title}" via FFmpeg!`);
    } catch (err: any) {
      onNotify("error", err?.message || "FFmpeg export failed.");
    } finally {
      setExporting(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-white/[0.06] pb-6">
        <div className="space-y-1.5">
          <div className="inline-flex items-center gap-2 rounded-full border border-blue-500/30 bg-blue-500/10 px-3 py-1 text-[11px] font-medium text-blue-300">
            <Scissors className="h-3.5 w-3.5" />
            <span>FFmpeg Local Timeline Studio</span>
          </div>
          <h1 className="font-display text-2xl font-bold text-white">Video Editor</h1>
          <p className="text-xs text-zinc-400">
            Arrange scenes on a multi-clip timeline, trim start/end points, mix or replace audio tracks, and render stitched MP4 exports with FFmpeg.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <span
            className={`rounded-full px-3 py-1 text-[11px] font-medium ${
              capabilities?.ffmpeg_available
                ? "bg-emerald-500/15 text-emerald-300 ring-1 ring-emerald-500/30"
                : "bg-rose-500/15 text-rose-300 ring-1 ring-rose-500/30"
            }`}
          >
            {capabilities?.ffmpeg_available
              ? "FFmpeg Engine Ready"
              : "FFmpeg Unavailable"}
          </span>
        </div>
      </div>

      {/* Honest Scope Notice */}
      <div className="flex items-start gap-2.5 rounded-xl border border-blue-500/20 bg-blue-500/5 px-4 py-2.5 text-[11px] text-blue-200/90">
        <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-blue-400" />
        <span>
          Real local editing powered by FFmpeg (preview, scene arrangement, trimming, audio mixing/replacement, and MP4 stitching). AI object removal and AI outpainting are intentionally omitted here because FFmpeg performs deterministic timeline editing.
        </span>
      </div>

      {/* Top Split: Video Preview + Trim / Audio / Export Controls */}
      <div className="grid gap-6 lg:grid-cols-12">
        {/* Preview Monitor */}
        <div className="rounded-2xl border border-white/[0.08] bg-[#0b0e16] p-4 space-y-3 lg:col-span-7">
          <div className="flex items-center justify-between text-xs">
            <span className="font-semibold text-white">
              {selectedClip ? `Preview: ${selectedClip.title}` : "Timeline Preview"}
            </span>
            <span className="font-mono text-zinc-400">
              Total Cut: {totalDuration.toFixed(1)}s • {timelineClips.length} clip(s)
            </span>
          </div>

          <div className="relative aspect-video overflow-hidden rounded-xl bg-black">
            {selectedClip ? (
              <video
                ref={videoRef}
                key={selectedClip.uid}
                src={selectedClip.video_url}
                muted={selectedClip.mute_audio || replaceOriginalAudio}
                onTimeUpdate={handleTimeUpdate}
                onLoadedMetadata={(e) => {
                  const dur = e.currentTarget.duration;
                  if (Number.isFinite(dur) && dur > 0 && selectedClip.source_duration !== dur) {
                    updateSelectedClip({
                      source_duration: Number(dur.toFixed(2)),
                      trim_end: Math.min(selectedClip.trim_end, Number(dur.toFixed(2))),
                    });
                  }
                }}
                controls
                className="h-full w-full object-contain"
              />
            ) : (
              <div className="flex h-full flex-col items-center justify-center gap-2 text-xs text-zinc-500">
                <Film className="h-7 w-7 text-zinc-600" />
                <span>Add clips below from My Videos or upload a video file to start editing.</span>
              </div>
            )}
          </div>

          {selectedClip && (
            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <button
                type="button"
                onClick={togglePlay}
                className="flex items-center gap-2 rounded-xl bg-violet-600 px-4 py-2 text-xs font-semibold text-white hover:bg-violet-500"
              >
                {isPlayingSequence ? (
                  <>
                    <Pause className="h-3.5 w-3.5" />
                    <span>Pause Sequence</span>
                  </>
                ) : (
                  <>
                    <Play className="h-3.5 w-3.5" />
                    <span>Play Trimmed Sequence</span>
                  </>
                )}
              </button>
              <span className="font-mono text-xs text-zinc-400">
                Playhead: {playheadSec.toFixed(2)}s (Trim {selectedClip.trim_start.toFixed(1)}s –{" "}
                {selectedClip.trim_end.toFixed(1)}s)
              </span>
            </div>
          )}
        </div>

        {/* Inspector: Trim Controls + Audio Track + Export */}
        <div className="space-y-4 lg:col-span-5">
          {/* Trim Controls */}
          <div className="rounded-2xl border border-white/[0.08] bg-[#0b0e16] p-4 space-y-3">
            <h3 className="font-display text-sm font-semibold text-white">
              Clip Trim & Audio
            </h3>
            {!selectedClip ? (
              <p className="text-xs text-zinc-500">Select a clip on the timeline to trim it.</p>
            ) : (
              <div className="space-y-3 text-xs">
                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <label className="text-zinc-400">Start (s)</label>
                    <input
                      type="number"
                      step={0.1}
                      min={0}
                      max={Math.max(0, selectedClip.trim_end - 0.1)}
                      value={selectedClip.trim_start}
                      onChange={(e) => {
                        const parsed = Number(e.target.value);
                        if (!Number.isFinite(parsed)) return;
                        const v = Math.max(0, Math.min(parsed, selectedClip.trim_end - 0.1));
                        updateSelectedClip({ trim_start: Number(v.toFixed(1)) });
                      }}
                      className="w-full rounded-xl border border-white/10 bg-black/35 px-2.5 py-1.5 font-mono text-white"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-zinc-400">End (s)</label>
                    <input
                      type="number"
                      step={0.1}
                      min={selectedClip.trim_start + 0.1}
                      max={selectedClip.source_duration}
                      value={selectedClip.trim_end}
                      onChange={(e) => {
                        const parsed = Number(e.target.value);
                        if (!Number.isFinite(parsed)) return;
                        const v = Math.min(
                          selectedClip.source_duration,
                          Math.max(parsed, selectedClip.trim_start + 0.1)
                        );
                        updateSelectedClip({ trim_end: Number(v.toFixed(1)) });
                      }}
                      className="w-full rounded-xl border border-white/10 bg-black/35 px-2.5 py-1.5 font-mono text-white"
                    />
                  </div>
                </div>

                <div className="flex items-center justify-between gap-3 pt-1">
                  <button
                    type="button"
                    onClick={() =>
                      updateSelectedClip({ mute_audio: !selectedClip.mute_audio })
                    }
                    className={`flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 ${
                      selectedClip.mute_audio
                        ? "border-rose-500/40 bg-rose-500/15 text-rose-200"
                        : "border-white/10 bg-white/[0.03] text-zinc-200"
                    }`}
                  >
                    {selectedClip.mute_audio ? (
                      <VolumeX className="h-3.5 w-3.5" />
                    ) : (
                      <Volume2 className="h-3.5 w-3.5" />
                    )}
                    <span>{selectedClip.mute_audio ? "Clip Muted" : "Clip Audio On"}</span>
                  </button>

                  <div className="flex items-center gap-2 flex-1">
                    <span className="text-zinc-400">Vol</span>
                    <input
                      type="range"
                      min={0}
                      max={1.5}
                      step={0.05}
                      value={selectedClip.volume}
                      onChange={(e) =>
                        updateSelectedClip({ volume: Number(e.target.value) })
                      }
                      className="w-full accent-violet-500"
                    />
                    <span className="font-mono w-10 text-right">
                      {Math.round(selectedClip.volume * 100)}%
                    </span>
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Background Audio Track */}
          <div className="rounded-2xl border border-white/[0.08] bg-[#0b0e16] p-4 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-sm font-semibold text-white flex items-center gap-2">
                <Music className="h-4 w-4 text-violet-400" />
                Audio Track
              </h3>
              <label className="flex cursor-pointer items-center gap-1.5 rounded-lg border border-white/10 bg-white/[0.04] px-2.5 py-1 text-[11px] font-medium text-zinc-200 hover:bg-white/10">
                {uploadingAudio ? (
                  <Loader2 className="h-3 w-3 animate-spin" />
                ) : (
                  <Upload className="h-3 w-3" />
                )}
                <span>Upload Audio</span>
                <input
                  type="file"
                  accept="audio/mpeg,audio/wav,audio/aac,audio/mp4,audio/ogg"
                  className="hidden"
                  onChange={async (e) => {
                    const f = e.target.files?.[0];
                    if (!f) return;
                    setUploadingAudio(true);
                    try {
                      const a = await onUploadAudio(f);
                      setAudioAsset(a);
                    } catch (err: any) {
                      onNotify("error", err?.message || "Audio upload failed.");
                    } finally {
                      setUploadingAudio(false);
                      e.target.value = "";
                    }
                  }}
                />
              </label>
            </div>

            {audioAssets.length > 0 && !audioAsset && (
              <select
                value=""
                onChange={(e) => {
                  const found = audioAssets.find((a) => a.id === e.target.value);
                  if (found) setAudioAsset(found);
                }}
                className="w-full rounded-xl border border-white/10 bg-[#121622] px-3 py-2 text-xs text-zinc-200"
              >
                <option value="">Select uploaded audio track...</option>
                {audioAssets.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.original_name}
                  </option>
                ))}
              </select>
            )}

            {audioAsset ? (
              <div className="space-y-2.5 rounded-xl border border-violet-500/25 bg-black/35 p-3 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="truncate font-medium text-zinc-100">
                    {audioAsset.original_name}
                  </span>
                  <button
                    type="button"
                    onClick={() => setAudioAsset(null)}
                    className="text-rose-300 hover:text-rose-200"
                  >
                    Remove
                  </button>
                </div>
                <audio src={audioAsset.file_url} controls className="h-8 w-full" />
                <div className="flex items-center gap-2">
                  <span className="text-zinc-400">Level</span>
                  <input
                    type="range"
                    min={0}
                    max={1.5}
                    step={0.05}
                    value={audioVolume}
                    onChange={(e) => setAudioVolume(Number(e.target.value))}
                    className="flex-1 accent-violet-500"
                  />
                  <span className="font-mono">{Math.round(audioVolume * 100)}%</span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <label className="text-zinc-400">Offset (s)</label>
                  <input
                    type="number"
                    min={0}
                    step={0.5}
                    value={audioOffset}
                    onChange={(e) => setAudioOffset(Math.max(0, Number(e.target.value)))}
                    className="w-20 rounded-lg border border-white/10 bg-black/50 px-2 py-1 font-mono"
                  />
                  <label className="flex items-center gap-1.5 text-zinc-300">
                    <input
                      type="checkbox"
                      checked={replaceOriginalAudio}
                      onChange={(e) => setReplaceOriginalAudio(e.target.checked)}
                      className="accent-violet-500"
                    />
                    Replace clip audio
                  </label>
                </div>
              </div>
            ) : (
              <p className="text-[11px] text-zinc-500">
                Optional: upload an MP3, WAV, AAC, M4A, or OGG soundtrack to mix or replace clip audio during FFmpeg export.
              </p>
            )}
          </div>

          {/* Export Controls */}
          <div className="rounded-2xl border border-white/[0.08] bg-[#0b0e16] p-4 space-y-3">
            <h3 className="font-display text-sm font-semibold text-white">
              Export with FFmpeg
            </h3>
            <input
              type="text"
              value={exportTitle}
              onChange={(e) => setExportTitle(e.target.value)}
              placeholder="Export file title..."
              className="w-full rounded-xl border border-white/10 bg-black/35 px-3 py-2 text-xs text-white"
            />
            <div className="grid grid-cols-2 gap-2">
              <select
                value={resolutionPreset}
                onChange={(e) => setResolutionPreset(e.target.value)}
                className="rounded-xl border border-white/10 bg-[#121622] px-2.5 py-2 text-xs text-zinc-200"
              >
                {(capabilities?.export_resolutions || [
                  { key: "720p_landscape", label: "720p (16:9)" },
                  { key: "1080p_landscape", label: "1080p (16:9)" },
                ]).map((r) => (
                  <option key={r.key} value={r.key}>
                    {r.label}
                  </option>
                ))}
              </select>
              <select
                value={fps}
                onChange={(e) => setFps(Number(e.target.value) as 24 | 30)}
                className="rounded-xl border border-white/10 bg-[#121622] px-2.5 py-2 text-xs text-zinc-200"
              >
                <option value={24}>24 FPS</option>
                <option value={30}>30 FPS</option>
              </select>
            </div>
            <button
              type="button"
              disabled={
                exporting ||
                timelineClips.length === 0 ||
                !capabilities?.ffmpeg_available
              }
              onClick={handleExport}
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-violet-600 to-blue-600 py-2.5 text-xs font-semibold text-white hover:brightness-110 disabled:opacity-45"
            >
              {exporting ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  <span>Stitching & Rendering MP4...</span>
                </>
              ) : (
                <>
                  <Download className="h-4 w-4" />
                  <span>Export Stitched MP4</span>
                </>
              )}
            </button>
          </div>
        </div>
      </div>

      {/* Horizontal Timeline Track */}
      <div className="rounded-2xl border border-white/[0.08] bg-[#0b0e16] p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="font-display text-sm font-semibold text-white">
            Timeline Sequence ({timelineClips.length} clips)
          </h3>
          <label className="flex cursor-pointer items-center gap-1.5 rounded-xl border border-white/10 bg-white/[0.04] px-3 py-1.5 text-xs font-medium text-zinc-200 hover:bg-white/10">
            {uploadingVideo ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Upload className="h-3.5 w-3.5" />
            )}
            <span>Upload Video Clip</span>
            <input
              type="file"
              accept="video/mp4,video/quicktime,video/webm"
              className="hidden"
              onChange={async (e) => {
                const f = e.target.files?.[0];
                if (!f) return;
                setUploadingVideo(true);
                try {
                  const asset = await onUploadVideo(f);
                  addVideoAssetToTimeline(asset);
                } catch (err: any) {
                  onNotify("error", err?.message || "Video clip upload failed.");
                } finally {
                  setUploadingVideo(false);
                  e.target.value = "";
                }
              }}
            />
          </label>
        </div>

        {timelineClips.length === 0 ? (
          <div className="rounded-xl border border-dashed border-white/10 py-6 text-center text-xs text-zinc-500">
            Timeline is empty. Click clips below to add them to the timeline.
          </div>
        ) : (
          <div className="flex gap-2.5 overflow-x-auto pb-2">
            {timelineClips.map((clip, idx) => {
              const active = clip.uid === selectedClip?.uid;
              const dur = Math.max(0.1, clip.trim_end - clip.trim_start);
              return (
                <div
                  key={clip.uid}
                  onClick={() => setSelectedUid(clip.uid)}
                  style={{ minWidth: `${Math.max(175, Math.round(dur * 28))}px` }}
                  className={`cursor-pointer rounded-xl border p-2.5 transition ${
                    active
                      ? "border-violet-500 bg-violet-500/15 ring-1 ring-violet-500/40"
                      : "border-white/10 bg-black/40 hover:border-white/25"
                  }`}
                >
                  <div className="mb-1.5 flex items-center justify-between gap-2 text-[11px]">
                    <span className="truncate font-semibold text-white">
                      {idx + 1}. {clip.title}
                    </span>
                    <span className="font-mono text-violet-300">{dur.toFixed(1)}s</span>
                  </div>
                  <div className="flex items-center justify-between pt-1">
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        disabled={idx === 0}
                        onClick={(e) => {
                          e.stopPropagation();
                          moveClip(idx, -1);
                        }}
                        className="rounded border border-white/10 p-1 text-zinc-300 hover:bg-white/10 disabled:opacity-30"
                      >
                        <ChevronLeft className="h-3 w-3" />
                      </button>
                      <button
                        type="button"
                        disabled={idx === timelineClips.length - 1}
                        onClick={(e) => {
                          e.stopPropagation();
                          moveClip(idx, 1);
                        }}
                        className="rounded border border-white/10 p-1 text-zinc-300 hover:bg-white/10 disabled:opacity-30"
                      >
                        <ChevronRight className="h-3 w-3" />
                      </button>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onChangeTimelineClips((prev) => [
                            ...prev,
                            { ...clip, uid: `${clip.uid}_copy_${Date.now()}` },
                          ]);
                        }}
                        title="Duplicate clip"
                        className="rounded border border-white/10 p-1 text-zinc-300 hover:bg-white/10"
                      >
                        <Copy className="h-3 w-3" />
                      </button>
                    </div>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onChangeTimelineClips((prev) =>
                          prev.filter((c) => c.uid !== clip.uid)
                        );
                      }}
                      className="rounded p-1 text-zinc-400 hover:bg-rose-500/15 hover:text-rose-300"
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Source Clips Bin + Exported Cuts */}
      <div className="grid gap-6 lg:grid-cols-2">
        <div className="rounded-2xl border border-white/[0.08] bg-[#0b0e16] p-4 space-y-3">
          <h3 className="font-display text-sm font-semibold text-white">
            Available Source Clips
          </h3>
          <div className="max-h-64 space-y-2 overflow-y-auto pr-1">
            {completedJobs.flatMap((job) =>
              job.outputs.map((out) => (
                <div
                  key={`${job.id}-${out.index}`}
                  className="flex items-center justify-between gap-3 rounded-xl border border-white/[0.06] bg-black/30 p-2.5"
                >
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-xs font-medium text-zinc-200">
                      {job.prompt}
                    </div>
                    <div className="text-[10px] text-zinc-500">
                      Veo Clip • {out.duration_seconds || job.duration_seconds || 8}s
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => addGenerationToTimeline(job, out.index)}
                    className="flex items-center gap-1 rounded-lg bg-violet-600/20 px-2.5 py-1.5 text-[11px] font-medium text-violet-200 hover:bg-violet-600/40"
                  >
                    <Plus className="h-3 w-3" /> Add
                  </button>
                </div>
              ))
            )}
            {videoAssets.map((a) => (
              <div
                key={a.id}
                className="flex items-center justify-between gap-3 rounded-xl border border-white/[0.06] bg-black/30 p-2.5"
              >
                <div className="min-w-0 flex-1">
                  <div className="truncate text-xs font-medium text-zinc-200">
                    {a.original_name}
                  </div>
                  <div className="text-[10px] text-zinc-500">
                    Uploaded Video • {a.duration_seconds ? `${a.duration_seconds}s` : "MP4/MOV"}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => addVideoAssetToTimeline(a)}
                  className="flex items-center gap-1 rounded-lg bg-blue-600/20 px-2.5 py-1.5 text-[11px] font-medium text-blue-200 hover:bg-blue-600/40"
                >
                  <Plus className="h-3 w-3" /> Add
                </button>
              </div>
            ))}
            {completedJobs.length === 0 && videoAssets.length === 0 && (
              <p className="py-6 text-center text-xs text-zinc-500">
                No source clips yet. Generate videos or upload an MP4 clip.
              </p>
            )}
          </div>
        </div>

        {/* Rendered Exports */}
        <div className="rounded-2xl border border-white/[0.08] bg-[#0b0e16] p-4 space-y-3">
          <h3 className="font-display text-sm font-semibold text-white">
            Exported Videos ({exportsList.length})
          </h3>
          <div className="max-h-64 space-y-2.5 overflow-y-auto pr-1">
            {exportsList.map((exp) => (
              <div
                key={exp.id}
                className="rounded-xl border border-white/[0.07] bg-black/35 p-3 space-y-2"
              >
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <div className="text-xs font-semibold text-white">{exp.title}</div>
                    <div className="font-mono text-[10px] text-zinc-400">
                      {exp.width}×{exp.height} • {exp.duration_seconds?.toFixed(1)}s •{" "}
                      {exp.clip_count} clip(s)
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={async () => {
                        const url = `${window.location.origin}${exp.video_url}`;
                        if (await copyTextToClipboard(url)) {
                          onNotify("success", "Exported video link copied to clipboard.");
                        } else {
                          onNotify("error", "Could not copy link to clipboard.");
                        }
                      }}
                      title="Copy video link"
                      className="rounded-lg border border-white/10 p-1.5 text-zinc-300 hover:bg-white/10"
                    >
                      <Copy className="h-3 w-3" />
                    </button>
                    <a
                      href={exp.download_url}
                      download
                      className="flex items-center gap-1 rounded-lg bg-blue-600/25 px-2.5 py-1.5 text-[11px] font-medium text-blue-200 hover:bg-blue-600/45"
                    >
                      <Download className="h-3 w-3" /> Download
                    </a>
                    <button
                      type="button"
                      onClick={async () => {
                        try {
                          await apiFetch(`/api/editor/exports/${exp.id}`, {
                            method: "DELETE",
                          });
                          setExportsList((prev) => prev.filter((x) => x.id !== exp.id));
                          onNotify("success", "Export deleted.");
                        } catch (err: any) {
                          onNotify("error", err?.message || "Failed to delete export.");
                        }
                      }}
                      className="rounded-lg p-1.5 text-zinc-400 hover:bg-rose-500/15 hover:text-rose-300"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
                <video
                  src={exp.video_url}
                  controls
                  className="max-h-40 w-full rounded-lg bg-black"
                />
              </div>
            ))}
            {exportsList.length === 0 && (
              <p className="py-6 text-center text-xs text-zinc-500">
                No rendered exports yet. Arrange clips and click Export Stitched MP4.
              </p>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

