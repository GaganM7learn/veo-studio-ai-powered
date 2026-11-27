import React, { useMemo, useState } from "react";
import { ArrowRight, Camera, Compass, Search, Sparkles, Volume2 } from "lucide-react";
import { EXPLORE_BLUEPRINTS } from "../../data/explorePresets";
import { StudioBlueprint } from "../../types";

interface ExploreViewProps {
  onLoadBlueprint: (bp: StudioBlueprint) => void;
}

export const ExploreView: React.FC<ExploreViewProps> = ({ onLoadBlueprint }) => {
  const [query, setQuery] = useState("");
  const [selectedCategory, setSelectedCategory] = useState("All");

  const categories = useMemo(
    () => ["All", ...Array.from(new Set(EXPLORE_BLUEPRINTS.map((b) => b.category)))],
    []
  );

  const filtered = useMemo(() => {
    return EXPLORE_BLUEPRINTS.filter((bp) => {
      const catOk = selectedCategory === "All" || bp.category === selectedCategory;
      const q = query.trim().toLowerCase();
      const qOk =
        !q ||
        bp.title.toLowerCase().includes(q) ||
        bp.prompt.toLowerCase().includes(q) ||
        bp.camera.toLowerCase().includes(q);
      return catOk && qOk;
    });
  }, [query, selectedCategory]);

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4 border-b border-white/[0.06] pb-6 md:flex-row md:items-end">
        <div className="space-y-1.5">
          <div className="inline-flex items-center gap-2 rounded-full border border-blue-500/30 bg-blue-500/10 px-3 py-1 text-[11px] font-medium text-blue-300">
            <Compass className="h-3.5 w-3.5" />
            <span>Curated Prompt Blueprints</span>
          </div>
          <h1 className="font-display text-2xl font-bold text-white">Explore Studio Recipes</h1>
          <p className="text-xs text-zinc-400">
            Production-tested Veo 3.1 prompt blueprints with camera, lens, and synchronized audio cues. Load any recipe into Create Video to run a real generation.
          </p>
        </div>

        <div className="relative w-full md:w-72">
          <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-zinc-500" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search blueprints, cameras, scenes..."
            className="w-full rounded-xl border border-white/10 bg-[#0b0e16] py-2 pl-9 pr-3 text-xs text-zinc-200 placeholder-zinc-500 focus:border-violet-500 focus:outline-none"
          />
        </div>
      </div>

      <div className="flex flex-wrap gap-2">
        {categories.map((cat) => (
          <button
            key={cat}
            type="button"
            onClick={() => setSelectedCategory(cat)}
            className={`rounded-xl px-3 py-1.5 text-xs font-medium transition ${
              selectedCategory === cat
                ? "bg-gradient-to-r from-violet-600 to-blue-600 text-white"
                : "border border-white/[0.08] bg-white/[0.03] text-zinc-400 hover:text-white"
            }`}
          >
            {cat}
          </button>
        ))}
      </div>

      <div className="grid gap-5 md:grid-cols-2 xl:grid-cols-3">
        {filtered.map((bp) => (
          <article
            key={bp.id}
            className="group flex flex-col overflow-hidden rounded-2xl border border-white/[0.08] bg-[#0b0e16] transition hover:border-violet-500/40"
          >
            <div
              className={`relative flex h-36 flex-col justify-between bg-gradient-to-br ${bp.accent} p-4`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="rounded-full bg-black/55 px-2.5 py-0.5 text-[11px] font-medium text-zinc-200 backdrop-blur-md">
                  {bp.category}
                </span>
                <span className="rounded-full bg-black/55 px-2.5 py-0.5 font-mono text-[10px] text-zinc-300 backdrop-blur-md">
                  {bp.aspect_ratio} • {bp.resolution} • {bp.duration_seconds}s
                </span>
              </div>
              <div>
                <div className="text-[11px] font-medium uppercase tracking-wider text-violet-200/80">
                  {bp.mode.replace(/_/g, " ")}
                </div>
                <h3 className="font-display text-base font-bold text-white">{bp.title}</h3>
              </div>
            </div>

            <div className="flex flex-1 flex-col justify-between gap-4 p-4">
              <div className="space-y-3">
                <p className="text-xs leading-relaxed text-zinc-300">{bp.prompt}</p>
                <div className="space-y-1.5 rounded-xl bg-white/[0.02] p-2.5 text-[11px] text-zinc-400">
                  <div className="flex items-center gap-2">
                    <Camera className="h-3.5 w-3.5 text-blue-400" />
                    <span>{bp.camera}</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <Volume2 className="h-3.5 w-3.5 text-violet-400" />
                    <span>{bp.audio_cue}</span>
                  </div>
                </div>
              </div>

              <button
                type="button"
                onClick={() => onLoadBlueprint(bp)}
                className="flex w-full items-center justify-center gap-2 rounded-xl bg-white/[0.06] px-4 py-2.5 text-xs font-semibold text-white transition hover:bg-gradient-to-r hover:from-violet-600 hover:to-blue-600"
              >
                <Sparkles className="h-3.5 w-3.5" />
                <span>Load into Create Studio</span>
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            </div>
          </article>
        ))}
      </div>
    </div>
  );
};

