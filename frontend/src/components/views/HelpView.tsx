import React, { useState } from "react";
import { BookOpen, Check, Copy, HelpCircle, Shield, Sparkles } from "lucide-react";
import { MODE_OPTIONS } from "../../data/capabilities";
import { PublicSettings, RateLimitStatus } from "../../types";
import { copyTextToClipboard } from "../../utils/clipboard";

interface HelpViewProps {
  settings: PublicSettings | null;
  rateLimit: RateLimitStatus;
}

export const HelpView: React.FC<HelpViewProps> = ({ settings, rateLimit }) => {
  const [copied, setCopied] = useState(false);

  const copyDiagnostics = async () => {
    const diag = {
      provider_mode: settings?.provider_mode || "unconfigured",
      quality_model: settings?.veo_quality_model,
      fast_model: settings?.veo_fast_model,
      cooldown_seconds: rateLimit.cooldown_seconds,
      max_simultaneous_jobs: rateLimit.max_simultaneous_jobs,
      daily_limit: rateLimit.daily_limit,
      store_backend: rateLimit.store_backend,
    };
    const ok = await copyTextToClipboard(JSON.stringify(diag, null, 2));
    if (ok) {
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    }
  };

  return (
    <div className="space-y-6 max-w-4xl">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-white/[0.06] pb-6">
        <div className="space-y-1.5">
          <div className="inline-flex items-center gap-2 rounded-full border border-blue-500/30 bg-blue-500/10 px-3 py-1 text-[11px] font-medium text-blue-300">
            <HelpCircle className="h-3.5 w-3.5" />
            <span>Documentation & Support</span>
          </div>
          <h1 className="font-display text-2xl font-bold text-white">Help and Support</h1>
          <p className="text-xs text-zinc-400">
            Reference guide for Google Veo 3.1 modes, parameter compatibility, prompt craft, and cooldown rules.
          </p>
        </div>

        <button
          type="button"
          onClick={copyDiagnostics}
          className="flex items-center gap-2 rounded-xl border border-white/10 bg-white/[0.04] px-3.5 py-2 text-xs font-medium text-zinc-200 hover:bg-white/10"
        >
          {copied ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
          <span>{copied ? "Copied Diagnostics" : "Copy Diagnostics"}</span>
        </button>
      </div>

      {/* Generation Modes Reference */}
      <section className="rounded-2xl border border-white/[0.08] bg-[#0b0e16] p-5 space-y-4">
        <div className="flex items-center gap-2">
          <BookOpen className="h-4 w-4 text-violet-400" />
          <h2 className="font-display text-base font-semibold text-white">
            7 Veo 3.1 Generation Modes
          </h2>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          {MODE_OPTIONS.map((m) => (
            <div
              key={m.key}
              className="rounded-xl border border-white/[0.06] bg-white/[0.02] p-3.5"
            >
              <div className="text-xs font-semibold text-white">{m.label}</div>
              <p className="mt-1 text-[11px] leading-relaxed text-zinc-400">{m.description}</p>
            </div>
          ))}
        </div>
      </section>

      {/* Prompting Tips */}
      <section className="rounded-2xl border border-white/[0.08] bg-[#0b0e16] p-5 space-y-3">
        <div className="flex items-center gap-2">
          <Sparkles className="h-4 w-4 text-blue-400" />
          <h2 className="font-display text-base font-semibold text-white">
            Director Prompt Formula
          </h2>
        </div>
        <ul className="space-y-2 text-xs text-zinc-300 list-disc pl-5">
          <li>
            <strong>Camera & Lens:</strong> Specify focal length and camera rig (e.g., <em>"50mm anamorphic tracking shot"</em>, <em>"locked tripod macro"</em>, <em>"FPV aerial sweep"</em>).
          </li>
          <li>
            <strong>Lighting & Atmosphere:</strong> Anchor light direction and particles (<em>"golden hour rim light"</em>, <em>"volumetric morning mist"</em>, <em>"wet neon asphalt reflections"</em>).
          </li>
          <li>
            <strong>Synchronized Audio Cues:</strong> Include acoustic details when Native Audio is enabled (<em>"soft footsteps on gravel and distant ocean surf"</em>).
          </li>
          <li>
            <strong>1080p & Keyframes:</strong> 1080p output, First & Last Frame interpolation, and Ingredients mode automatically align to 8s duration per Veo 3.1 specifications.
          </li>
        </ul>
      </section>

      {/* Rate Limits & Security */}
      <section className="rounded-2xl border border-white/[0.08] bg-[#0b0e16] p-5 space-y-3">
        <div className="flex items-center gap-2">
          <Shield className="h-4 w-4 text-emerald-400" />
          <h2 className="font-display text-base font-semibold text-white">
            Cooldown, Concurrency & Quota Policy
          </h2>
        </div>
        <p className="text-xs leading-relaxed text-zinc-300">
          VeoStudio AI enforces a strict <strong>{rateLimit.cooldown_seconds}-second</strong> application-level cooldown after each accepted generation request, up to <strong>{rateLimit.max_simultaneous_jobs} simultaneous active jobs</strong>, up to <strong>{rateLimit.max_outputs_per_request} outputs per request</strong>, and a <strong>{rateLimit.daily_limit}/day</strong> request quota. Video status polling, MP4 downloads, and history browsing remain completely unrestricted.
        </p>
      </section>
    </div>
  );
};

