import React from "react";
import { AlertTriangle, Clock, Cpu, ShieldAlert } from "lucide-react";
import { RateLimitStatus } from "../../types";

interface CooldownBannerProps {
  rateLimit: RateLimitStatus;
  remainingSeconds: number;
  cooldownActive: boolean;
  concurrentLimitReached: boolean;
  dailyLimitReached: boolean;
}

export const CooldownBanner: React.FC<CooldownBannerProps> = ({
  rateLimit,
  remainingSeconds,
  cooldownActive,
  concurrentLimitReached,
  dailyLimitReached,
}) => {
  const unit = remainingSeconds === 1 ? "second" : "seconds";
  const pct =
    rateLimit.cooldown_seconds > 0
      ? Math.min(100, Math.round((remainingSeconds / rateLimit.cooldown_seconds) * 100))
      : 0;

  if (!cooldownActive && !concurrentLimitReached && !dailyLimitReached) {
    return (
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/[0.06] bg-[#0b0e16]/80 px-4 py-2.5 text-xs text-zinc-400">
        <div className="flex items-center gap-2">
          <span className="h-2 w-2 rounded-full bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.8)]" />
          <span>Ready to generate • {rateLimit.cooldown_seconds}s cooldown applies after each accepted request</span>
        </div>
        <div className="flex items-center gap-4 font-mono text-[11px] text-zinc-300">
          <span>
            Active: {rateLimit.active_jobs}/{rateLimit.max_simultaneous_jobs}
          </span>
          <span>
            Daily: {rateLimit.daily_used}/{rateLimit.daily_limit}
          </span>
        </div>
      </div>
    );
  }

  return (
    <div
      role="status"
      aria-live="polite"
      className={`overflow-hidden rounded-xl border p-3.5 transition-all ${
        dailyLimitReached
          ? "border-rose-500/40 bg-rose-500/10 text-rose-200"
          : "border-amber-500/40 bg-amber-500/10 text-amber-100"
      }`}
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 text-xs sm:text-sm font-medium">
          {dailyLimitReached ? (
            <ShieldAlert className="h-4 w-4 shrink-0 text-rose-400" />
          ) : concurrentLimitReached && !cooldownActive ? (
            <Cpu className="h-4 w-4 shrink-0 text-amber-400" />
          ) : (
            <Clock className="h-4 w-4 shrink-0 text-amber-400 animate-pulse" />
          )}

          <span>
            {cooldownActive
              ? `Please wait ${remainingSeconds} ${unit} before generating another video.`
              : concurrentLimitReached
              ? `Maximum ${rateLimit.max_simultaneous_jobs} simultaneous generation jobs reached. Waiting for an active job to finish.`
              : `Daily generation limit (${rateLimit.daily_limit}) reached for today UTC.`}
          </span>
        </div>

        <div className="flex items-center gap-3 font-mono text-xs">
          {cooldownActive && (
            <span className="rounded-lg bg-black/40 px-2.5 py-1 font-semibold text-amber-300">
              {remainingSeconds}s
            </span>
          )}
          <span className="text-[11px] text-zinc-300">
            Active {rateLimit.active_jobs}/{rateLimit.max_simultaneous_jobs}
          </span>
          <span className="text-[11px] text-zinc-300">
            Daily {rateLimit.daily_used}/{rateLimit.daily_limit}
          </span>
        </div>
      </div>

      {cooldownActive && (
        <div className="mt-2.5 h-1.5 w-full overflow-hidden rounded-full bg-black/40">
          <div
            className="h-full rounded-full bg-gradient-to-r from-amber-400 via-violet-500 to-blue-500 transition-all duration-300"
            style={{ width: `${pct}%` }}
          />
        </div>
      )}
      {!cooldownActive && concurrentLimitReached && (
        <div className="mt-1.5 flex items-center gap-1.5 text-[11px] text-amber-200/80">
          <AlertTriangle className="h-3 w-3" />
          <span>Status polling, downloads, and browsing history remain active during limits.</span>
        </div>
      )}
    </div>
  );
};

