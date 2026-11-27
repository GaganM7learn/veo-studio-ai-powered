import React from "react";
import {
  Dices,
  Info,
  MessageSquare,
  Radio,
  SlidersHorizontal,
  Sparkles,
  Volume2,
  VolumeX,
  Waves,
  Zap,
} from "lucide-react";
import { MODEL_OPTIONS, getCapabilitySpec } from "../../data/capabilities";
import { EditOperation, GenerationMode, ModelKey } from "../../types";

export interface GenerationSettingsState {
  model_key: ModelKey;
  duration_seconds: number;
  aspect_ratio: "16:9" | "9:16";
  resolution: "720p" | "1080p";
  generate_audio: boolean;
  audio_dialogue: string;
  audio_sfx: string;
  audio_ambience: string;
  number_of_outputs: number;
  negative_prompt: string;
  seed: string;
  edit_operation: EditOperation;
}

interface SettingsPanelProps {
  mode: GenerationMode;
  settings: GenerationSettingsState;
  onChange: (next: GenerationSettingsState) => void;
  maxOutputsCap: number;
  errors?: Record<string, string>;
}

const NEGATIVE_PRESETS = [
  { label: "No Blur / Artifacts", value: "blurry, out of focus, artifacts, compression noise" },
  { label: "No Text / Watermark", value: "text, subtitles, watermark, logo, signature" },
  { label: "No Distortion", value: "distorted faces, extra limbs, jitter, flicker" },
];

export const SettingsPanel: React.FC<SettingsPanelProps> = ({
  mode,
  settings,
  onChange,
  maxOutputsCap,
  errors = {},
}) => {
  const spec = getCapabilitySpec(settings.model_key, mode, maxOutputsCap);

  const showAspectRatio =
    spec.aspect_ratios.length > 0 &&
    (mode !== "video_editing" || settings.edit_operation === "OUTPAINT");

  const allowedDurationsForRes =
    spec.resolution_duration_rules?.[settings.resolution] ?? spec.durations;

  const handleModelChange = (model_key: ModelKey) => {
    const nextSpec = getCapabilitySpec(model_key, mode, maxOutputsCap);
    const nextRes = nextSpec.resolutions.includes(settings.resolution)
      ? settings.resolution
      : nextSpec.resolutions[0] || "720p";
    const allowedDur =
      nextSpec.resolution_duration_rules?.[nextRes] ?? nextSpec.durations;
    const nextDur =
      allowedDur.length > 0
        ? allowedDur.includes(settings.duration_seconds)
          ? settings.duration_seconds
          : allowedDur[allowedDur.length - 1]
        : settings.duration_seconds;

    onChange({
      ...settings,
      model_key,
      resolution: nextRes,
      duration_seconds: nextDur,
      number_of_outputs: Math.min(settings.number_of_outputs, nextSpec.max_outputs),
    });
  };

  const handleResolutionChange = (resolution: "720p" | "1080p") => {
    const ruleDurations = spec.resolution_duration_rules?.[resolution] ?? spec.durations;
    const nextDur =
      ruleDurations.length > 0 && !ruleDurations.includes(settings.duration_seconds)
        ? ruleDurations[ruleDurations.length - 1]
        : settings.duration_seconds;

    onChange({
      ...settings,
      resolution,
      duration_seconds: nextDur,
    });
  };

  const appendNegativePreset = (snippet: string) => {
    const cur = settings.negative_prompt.trim();
    if (!cur) {
      onChange({ ...settings, negative_prompt: snippet });
      return;
    }
    if (!cur.toLowerCase().includes(snippet.toLowerCase())) {
      onChange({ ...settings, negative_prompt: `${cur}, ${snippet}` });
    }
  };

  const randomizeSeed = () => {
    const rand = Math.floor(Math.random() * 2147483647);
    onChange({ ...settings, seed: String(rand) });
  };

  if (mode === "video_editing") {
    return (
      <div className="rounded-2xl border border-white/[0.08] bg-[#0b0e16]/90 p-5 space-y-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <SlidersHorizontal className="h-4 w-4 text-blue-400" />
            <h3 className="font-display text-sm font-semibold text-white">
              FFmpeg Editor Scope
            </h3>
          </div>
          <span className="rounded-full bg-blue-500/15 px-2.5 py-0.5 text-[11px] font-medium text-blue-300">
            Local Processing
          </span>
        </div>

        <div className="space-y-2 text-xs text-zinc-300">
          <div className="rounded-xl border border-emerald-500/20 bg-emerald-500/5 p-3 space-y-1.5">
            <div className="font-semibold text-emerald-300">Supported Editing Tools</div>
            <ul className="list-disc pl-4 space-y-1 text-[11px] text-zinc-300">
              <li>Frame-accurate start/end clip trimming</li>
              <li>Multi-clip timeline arrangement & duplication</li>
              <li>Original audio mute, gain control & soundtrack mixing</li>
              <li>MP4 stitching in 720p/1080p (16:9 or 9:16, 24/30 FPS)</li>
            </ul>
          </div>

          <div className="rounded-xl border border-white/[0.06] bg-white/[0.02] p-3 space-y-1">
            <div className="font-semibold text-zinc-200">Honest Capability Note</div>
            <p className="text-[11px] text-zinc-400 leading-relaxed">
              Local FFmpeg performs deterministic video stitching and audio mixing only. AI object removal, AI inpainting, and AI outpainting are not simulated here.
            </p>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="rounded-2xl border border-white/[0.08] bg-[#0b0e16]/90 p-5 space-y-5">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <SlidersHorizontal className="h-4 w-4 text-violet-400" />
          <h3 className="font-display text-sm font-semibold text-white">
            Generation Settings
          </h3>
        </div>
        <span className="rounded-full bg-white/[0.05] px-2.5 py-0.5 text-[11px] text-zinc-400">
          Model & Mode Filtered
        </span>
      </div>

      {/* Model Selection */}
      <div className="space-y-2">
        <label className="text-xs font-medium text-zinc-300">Model Selection</label>
        <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-1 xl:grid-cols-2">
          {MODEL_OPTIONS.map((model) => {
            const active = settings.model_key === model.key;
            const Icon = model.key === "veo-3.1-quality" ? Sparkles : Zap;
            return (
              <button
                key={model.key}
                type="button"
                onClick={() => handleModelChange(model.key)}
                className={`flex flex-col items-start gap-1.5 rounded-xl border p-3 text-left transition ${
                  active
                    ? "border-violet-500/60 bg-gradient-to-br from-violet-600/20 to-blue-600/10 ring-1 ring-violet-500/30"
                    : "border-white/[0.07] bg-white/[0.02] hover:border-white/20 hover:bg-white/[0.04]"
                }`}
              >
                <div className="flex w-full items-center justify-between gap-2">
                  <span className="flex items-center gap-1.5 text-xs font-semibold text-white">
                    <Icon className={`h-3.5 w-3.5 ${active ? "text-violet-400" : "text-zinc-400"}`} />
                    {model.label}
                  </span>
                  <span
                    className={`rounded-md px-1.5 py-0.5 text-[10px] font-medium ${
                      active
                        ? "bg-violet-500/25 text-violet-200"
                        : "bg-white/[0.06] text-zinc-400"
                    }`}
                  >
                    {model.badge}
                  </span>
                </div>
                <p className="text-[11px] leading-snug text-zinc-400">
                  {model.description}
                </p>
              </button>
            );
          })}
        </div>
      </div>

      {/* Resolution */}
      {spec.resolutions.length > 0 && (
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <label className="text-xs font-medium text-zinc-300">Resolution</label>
            <span className="text-[11px] text-zinc-500">24 FPS Master</span>
          </div>
          <div className="grid grid-cols-2 gap-2">
            {spec.resolutions.map((res) => {
              const active = settings.resolution === res;
              return (
                <button
                  key={res}
                  type="button"
                  onClick={() => handleResolutionChange(res)}
                  className={`rounded-xl border px-3 py-2 text-xs font-semibold transition ${
                    active
                      ? "border-blue-500/60 bg-blue-500/15 text-white"
                      : "border-white/[0.08] bg-white/[0.02] text-zinc-400 hover:bg-white/[0.05] hover:text-zinc-200"
                  }`}
                >
                  {res.toUpperCase()} {res === "1080p" ? "• Full HD" : "• Standard"}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Duration */}
      {spec.durations.length > 0 && (
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <label className="text-xs font-medium text-zinc-300">Duration</label>
            {spec.duration_note && (
              <span className="text-[11px] text-amber-300/90">{spec.duration_note}</span>
            )}
          </div>
          <div className={`grid gap-2 ${spec.durations.length === 1 ? "grid-cols-1" : "grid-cols-3"}`}>
            {spec.durations.map((dur) => {
              const active = settings.duration_seconds === dur;
              const disabledByRes = !allowedDurationsForRes.includes(dur);
              return (
                <button
                  key={dur}
                  type="button"
                  disabled={disabledByRes}
                  onClick={() => onChange({ ...settings, duration_seconds: dur })}
                  title={
                    disabledByRes
                      ? `${settings.resolution} output requires ${allowedDurationsForRes.join("/")}s`
                      : `${dur} seconds`
                  }
                  className={`rounded-xl border px-3 py-2 font-mono text-xs font-semibold transition ${
                    disabledByRes
                      ? "cursor-not-allowed border-white/[0.04] bg-white/[0.01] text-zinc-600"
                      : active
                      ? "border-violet-500/60 bg-violet-500/15 text-white"
                      : "border-white/[0.08] bg-white/[0.02] text-zinc-400 hover:bg-white/[0.05] hover:text-zinc-200"
                  }`}
                >
                  {dur}s
                </button>
              );
            })}
          </div>
          {errors.duration_seconds && (
            <p className="text-[11px] text-rose-400">{errors.duration_seconds}</p>
          )}
        </div>
      )}

      {/* Aspect Ratio */}
      {showAspectRatio && (
        <div className="space-y-2">
          <label className="text-xs font-medium text-zinc-300">Aspect Ratio</label>
          <div className="grid grid-cols-2 gap-2">
            {spec.aspect_ratios.map((ratio) => {
              const active = settings.aspect_ratio === ratio;
              return (
                <button
                  key={ratio}
                  type="button"
                  onClick={() => onChange({ ...settings, aspect_ratio: ratio })}
                  className={`flex items-center justify-center gap-2 rounded-xl border px-3 py-2 text-xs font-semibold transition ${
                    active
                      ? "border-violet-500/60 bg-violet-500/15 text-white"
                      : "border-white/[0.08] bg-white/[0.02] text-zinc-400 hover:bg-white/[0.05] hover:text-zinc-200"
                  }`}
                >
                  <span
                    className={`inline-block rounded-sm border border-current ${
                      ratio === "16:9" ? "h-3 w-5" : "h-4 w-2.5"
                    }`}
                  />
                  <span>{ratio}</span>
                  <span className="text-[10px] font-normal text-zinc-400">
                    {ratio === "16:9" ? "Landscape" : "Portrait"}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Number of Outputs */}
      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <label className="text-xs font-medium text-zinc-300">Number of Outputs</label>
          <span className="font-mono text-[11px] text-zinc-400">
            Max {spec.max_outputs}
          </span>
        </div>
        <div className="grid grid-cols-4 gap-2">
          {[1, 2, 3, 4].map((count) => {
            const supported = count <= spec.max_outputs;
            if (!supported) return null;
            const active = settings.number_of_outputs === count;
            return (
              <button
                key={count}
                type="button"
                onClick={() => onChange({ ...settings, number_of_outputs: count })}
                className={`rounded-xl border py-2 font-mono text-xs font-semibold transition ${
                  active
                    ? "border-blue-500/60 bg-blue-500/15 text-white"
                    : "border-white/[0.08] bg-white/[0.02] text-zinc-400 hover:bg-white/[0.05] hover:text-zinc-200"
                }`}
              >
                {count}
              </button>
            );
          })}
        </div>
        {errors.number_of_outputs && (
          <p className="text-[11px] text-rose-400">{errors.number_of_outputs}</p>
        )}
      </div>

      {/* Audio Controls (Toggle + Dialogue + SFX + Ambience Instructions) */}
      {spec.supports_audio && (
        <div className="rounded-xl border border-white/[0.07] bg-white/[0.02] p-3.5 space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              {settings.generate_audio ? (
                <Volume2 className="h-4 w-4 text-violet-400" />
              ) : (
                <VolumeX className="h-4 w-4 text-zinc-500" />
              )}
              <div>
                <div className="text-xs font-semibold text-zinc-200">Generate Native Audio</div>
                <div className="text-[11px] text-zinc-500">
                  Synchronized dialogue, SFX & ambience
                </div>
              </div>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={settings.generate_audio}
              onClick={() =>
                onChange({ ...settings, generate_audio: !settings.generate_audio })
              }
              className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ${
                settings.generate_audio ? "bg-violet-600" : "bg-zinc-700"
              }`}
            >
              <span
                className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow transition duration-200 ${
                  settings.generate_audio ? "translate-x-5" : "translate-x-0"
                }`}
              />
            </button>
          </div>

          {settings.generate_audio && (
            <div className="space-y-2.5 border-t border-white/[0.06] pt-3">
              <div className="space-y-1">
                <label className="flex items-center gap-1.5 text-[11px] font-medium text-zinc-300">
                  <MessageSquare className="h-3 w-3 text-violet-400" />
                  Dialogue Instructions <span className="text-zinc-500">(optional)</span>
                </label>
                <input
                  type="text"
                  maxLength={400}
                  value={settings.audio_dialogue}
                  onChange={(e) => onChange({ ...settings, audio_dialogue: e.target.value })}
                  placeholder="e.g., Calm whisper: 'We move at first light'"
                  className="w-full rounded-lg border border-white/[0.08] bg-black/35 px-2.5 py-1.5 text-[11px] text-zinc-200 placeholder-zinc-500 focus:border-violet-500/60 focus:outline-none"
                />
                {errors.audio_dialogue && (
                  <p className="text-[11px] text-rose-400">{errors.audio_dialogue}</p>
                )}
              </div>

              <div className="space-y-1">
                <label className="flex items-center gap-1.5 text-[11px] font-medium text-zinc-300">
                  <Radio className="h-3 w-3 text-blue-400" />
                  Sound Effect Instructions <span className="text-zinc-500">(optional)</span>
                </label>
                <input
                  type="text"
                  maxLength={400}
                  value={settings.audio_sfx}
                  onChange={(e) => onChange({ ...settings, audio_sfx: e.target.value })}
                  placeholder="e.g., Crisp gravel footsteps, heavy door latch click"
                  className="w-full rounded-lg border border-white/[0.08] bg-black/35 px-2.5 py-1.5 text-[11px] text-zinc-200 placeholder-zinc-500 focus:border-violet-500/60 focus:outline-none"
                />
                {errors.audio_sfx && (
                  <p className="text-[11px] text-rose-400">{errors.audio_sfx}</p>
                )}
              </div>

              <div className="space-y-1">
                <label className="flex items-center gap-1.5 text-[11px] font-medium text-zinc-300">
                  <Waves className="h-3 w-3 text-emerald-400" />
                  Background Ambience Instructions <span className="text-zinc-500">(optional)</span>
                </label>
                <input
                  type="text"
                  maxLength={400}
                  value={settings.audio_ambience}
                  onChange={(e) => onChange({ ...settings, audio_ambience: e.target.value })}
                  placeholder="e.g., Gentle midnight rain and distant muffled traffic"
                  className="w-full rounded-lg border border-white/[0.08] bg-black/35 px-2.5 py-1.5 text-[11px] text-zinc-200 placeholder-zinc-500 focus:border-violet-500/60 focus:outline-none"
                />
                {errors.audio_ambience && (
                  <p className="text-[11px] text-rose-400">{errors.audio_ambience}</p>
                )}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Negative Prompt + Quick Presets */}
      {spec.supports_negative_prompt && (
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <label className="text-xs font-medium text-zinc-300">
              Negative Prompt <span className="text-zinc-500">(optional)</span>
            </label>
            {settings.negative_prompt && (
              <button
                type="button"
                onClick={() => onChange({ ...settings, negative_prompt: "" })}
                className="text-[11px] text-zinc-400 hover:text-white"
              >
                Clear
              </button>
            )}
          </div>
          <input
            type="text"
            value={settings.negative_prompt}
            onChange={(e) => onChange({ ...settings, negative_prompt: e.target.value })}
            placeholder="blurry, distorted hands, watermark, jitter, low quality..."
            maxLength={1000}
            className="w-full rounded-xl border border-white/[0.08] bg-black/30 px-3 py-2 text-xs text-zinc-200 placeholder-zinc-500 focus:border-violet-500/60 focus:outline-none"
          />
          <div className="flex flex-wrap gap-1.5">
            {NEGATIVE_PRESETS.map((np) => (
              <button
                key={np.label}
                type="button"
                onClick={() => appendNegativePreset(np.value)}
                className="rounded-md border border-white/[0.07] bg-white/[0.02] px-2 py-0.5 text-[10px] text-zinc-400 hover:border-violet-500/40 hover:text-zinc-200"
              >
                + {np.label}
              </button>
            ))}
          </div>
          {errors.negative_prompt && (
            <p className="text-[11px] text-rose-400">{errors.negative_prompt}</p>
          )}
        </div>
      )}

      {/* Seed */}
      {spec.supports_seed && (
        <div className="space-y-1.5">
          <div className="flex items-center justify-between">
            <label className="text-xs font-medium text-zinc-300">
              Seed <span className="text-zinc-500">(optional, 0–4294967295)</span>
            </label>
            {settings.seed && (
              <button
                type="button"
                onClick={() => onChange({ ...settings, seed: "" })}
                className="text-[11px] text-zinc-400 hover:text-white"
              >
                Clear
              </button>
            )}
          </div>
          <div className="flex gap-2">
            <input
              type="number"
              min={0}
              max={4294967295}
              value={settings.seed}
              onChange={(e) => onChange({ ...settings, seed: e.target.value })}
              placeholder="Random seed"
              className="w-full rounded-xl border border-white/[0.08] bg-black/30 px-3 py-2 font-mono text-xs text-zinc-200 placeholder-zinc-500 focus:border-violet-500/60 focus:outline-none"
            />
            <button
              type="button"
              onClick={randomizeSeed}
              title="Generate random seed"
              className="flex items-center gap-1.5 rounded-xl border border-white/[0.08] bg-white/[0.03] px-3 py-2 text-xs text-zinc-300 hover:bg-white/[0.08] hover:text-white"
            >
              <Dices className="h-3.5 w-3.5 text-violet-400" />
            </button>
          </div>
          {errors.seed && <p className="text-[11px] text-rose-400">{errors.seed}</p>}
        </div>
      )}

      {/* Notes */}
      {spec.notes.length > 0 && (
        <div className="rounded-xl border border-white/[0.06] bg-white/[0.02] p-3 space-y-1">
          {spec.notes.map((note, idx) => (
            <div key={idx} className="flex items-start gap-2 text-[11px] text-zinc-400">
              <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-blue-400" />
              <span>{note}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
