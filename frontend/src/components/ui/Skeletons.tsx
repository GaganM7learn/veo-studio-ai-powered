import React from "react";

export const VideoCardSkeletonGrid: React.FC<{ count?: number }> = ({ count = 3 }) => (
  <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
    {Array.from({ length: count }).map((_, idx) => (
      <div
        key={idx}
        className="overflow-hidden rounded-2xl border border-white/[0.07] bg-[#0b0e16]"
      >
        <div className="aspect-video w-full animate-pulse bg-white/[0.05]" />
        <div className="space-y-3 p-4">
          <div className="flex gap-2">
            <div className="h-4 w-20 animate-pulse rounded bg-white/[0.06]" />
            <div className="h-4 w-14 animate-pulse rounded bg-white/[0.05]" />
          </div>
          <div className="h-3 w-full animate-pulse rounded bg-white/[0.06]" />
          <div className="h-3 w-2/3 animate-pulse rounded bg-white/[0.04]" />
          <div className="flex justify-between border-t border-white/[0.05] pt-3">
            <div className="h-4 w-24 animate-pulse rounded bg-white/[0.05]" />
            <div className="h-6 w-28 animate-pulse rounded bg-white/[0.06]" />
          </div>
        </div>
      </div>
    ))}
  </div>
);

export const CardSkeletonGrid: React.FC<{ count?: number }> = ({ count = 3 }) => (
  <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
    {Array.from({ length: count }).map((_, idx) => (
      <div
        key={idx}
        className="space-y-3 rounded-2xl border border-white/[0.07] bg-[#0b0e16] p-5"
      >
        <div className="h-4 w-24 animate-pulse rounded bg-white/[0.06]" />
        <div className="h-5 w-2/3 animate-pulse rounded bg-white/[0.07]" />
        <div className="h-3 w-full animate-pulse rounded bg-white/[0.04]" />
        <div className="h-3 w-1/2 animate-pulse rounded bg-white/[0.04]" />
      </div>
    ))}
  </div>
);

