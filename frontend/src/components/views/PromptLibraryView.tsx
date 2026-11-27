import React, { useMemo, useState } from "react";
import {
  ArrowRight,
  BookMarked,
  Camera,
  Plus,
  Search,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import {
  BUILT_IN_PROMPT_TEMPLATES,
  CAMERA_PRESETS,
  PROMPT_CATEGORIES,
} from "../../data/flowPresets";
import { PromptTemplate } from "../../types";

interface PromptLibraryViewProps {
  customTemplates: PromptTemplate[];
  onCreateTemplate: (payload: {
    title: string;
    category: string;
    mode: string;
    aspect_ratio: string;
    camera_preset: string;
    prompt: string;
    negative_prompt: string;
  }) => Promise<void>;
  onDeleteTemplate: (id: string) => Promise<void>;
  onUseTemplate: (template: PromptTemplate) => void;
}

export const PromptLibraryView: React.FC<PromptLibraryViewProps> = ({
  customTemplates,
  onCreateTemplate,
  onDeleteTemplate,
  onUseTemplate,
}) => {
  const [selectedCategory, setSelectedCategory] = useState<string>("All");
  const [search, setSearch] = useState("");
  const [showCreate, setShowCreate] = useState(false);

  const [title, setTitle] = useState("");
  const [category, setCategory] = useState<string>(PROMPT_CATEGORIES[1]);
  const [aspectRatio, setAspectRatio] = useState<"16:9" | "9:16">("16:9");
  const [cameraPreset, setCameraPreset] = useState(CAMERA_PRESETS[0].label);
  const [prompt, setPrompt] = useState("");
  const [negativePrompt, setNegativePrompt] = useState("");
  const [error, setError] = useState<string | null>(null);

  const allTemplates = useMemo(
    () => [...customTemplates, ...BUILT_IN_PROMPT_TEMPLATES],
    [customTemplates]
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return allTemplates.filter((t) => {
      const catOk = selectedCategory === "All" || t.category === selectedCategory;
      const qOk =
        !q ||
        t.title.toLowerCase().includes(q) ||
        t.prompt.toLowerCase().includes(q) ||
        t.category.toLowerCase().includes(q);
      return catOk && qOk;
    });
  }, [allTemplates, selectedCategory, search]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (title.trim().length < 2) {
      setError("Template title must be at least 2 characters.");
      return;
    }
    if (prompt.trim().length < 5) {
      setError("Template prompt must be at least 5 characters.");
      return;
    }
    try {
      await onCreateTemplate({
        title: title.trim(),
        category,
        mode: "text_to_video",
        aspect_ratio: aspectRatio,
        camera_preset: cameraPreset,
        prompt: prompt.trim(),
        negative_prompt: negativePrompt.trim(),
      });
      setSelectedCategory((cur) => (cur !== "All" && cur !== category ? category : cur));
      setTitle("");
      setPrompt("");
      setNegativePrompt("");
      setShowCreate(false);
    } catch (err: any) {
      setError(err?.message || "Failed to save template.");
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-white/[0.06] pb-6">
        <div className="space-y-1.5">
          <div className="inline-flex items-center gap-2 rounded-full border border-violet-500/30 bg-violet-500/10 px-3 py-1 text-[11px] font-medium text-violet-300">
            <BookMarked className="h-3.5 w-3.5" />
            <span>Reusable Director Templates</span>
          </div>
          <h1 className="font-display text-2xl font-bold text-white">Prompt Library</h1>
          <p className="text-xs text-zinc-400">
            Browse curated prompt templates across 10 cinematic genres or save your own custom presets for instant reuse.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative w-64">
            <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-zinc-500" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search templates..."
              className="w-full rounded-xl border border-white/10 bg-[#0b0e16] py-2 pl-9 pr-3 text-xs text-zinc-200 placeholder-zinc-500 focus:border-violet-500 focus:outline-none"
            />
          </div>
          <button
            type="button"
            onClick={() => {
              if (!showCreate && selectedCategory !== "All") {
                setCategory(selectedCategory);
              }
              setShowCreate((v) => !v);
            }}
            className="flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-violet-600 to-blue-600 px-4 py-2 text-xs font-semibold text-white"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>Save Custom Template</span>
          </button>
        </div>
      </div>

      {showCreate && (
        <form
          onSubmit={handleSave}
          className="rounded-2xl border border-violet-500/30 bg-[#0b0e16] p-5 space-y-3"
        >
          <div className="flex items-center justify-between">
            <h3 className="font-display text-sm font-semibold text-white">
              Create Custom Prompt Template
            </h3>
            <button
              type="button"
              onClick={() => setShowCreate(false)}
              className="text-zinc-400 hover:text-white"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
          {error && (
            <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-200">
              {error}
            </div>
          )}
          <div className="grid gap-3 sm:grid-cols-4">
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Template title..."
              className="rounded-xl border border-white/10 bg-black/35 px-3 py-2 text-xs text-white sm:col-span-2"
            />
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              className="rounded-xl border border-white/10 bg-[#121622] px-3 py-2 text-xs text-zinc-200"
            >
              {PROMPT_CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
            <select
              value={cameraPreset}
              onChange={(e) => setCameraPreset(e.target.value)}
              className="rounded-xl border border-white/10 bg-[#121622] px-3 py-2 text-xs text-zinc-200"
            >
              {CAMERA_PRESETS.map((cam) => (
                <option key={cam.id} value={cam.label}>
                  {cam.label}
                </option>
              ))}
            </select>
          </div>
          <textarea
            rows={3}
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            placeholder="Template prompt..."
            className="w-full rounded-xl border border-white/10 bg-black/35 p-3 text-xs text-white"
          />
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <select
                value={aspectRatio}
                onChange={(e) => setAspectRatio(e.target.value as "16:9" | "9:16")}
                className="rounded-xl border border-white/10 bg-[#121622] px-3 py-2 text-xs text-zinc-200"
              >
                <option value="16:9">16:9</option>
                <option value="9:16">9:16</option>
              </select>
              <input
                type="text"
                value={negativePrompt}
                onChange={(e) => setNegativePrompt(e.target.value)}
                placeholder="Negative prompt (optional)"
                className="w-64 rounded-xl border border-white/10 bg-black/35 px-3 py-2 text-xs text-white"
              />
            </div>
            <button
              type="submit"
              className="rounded-xl bg-violet-600 px-5 py-2 text-xs font-semibold text-white hover:bg-violet-500"
            >
              Save Template
            </button>
          </div>
        </form>
      )}

      {/* 10 Genre Category Pills */}
      <div className="flex flex-wrap gap-2">
        {["All", ...PROMPT_CATEGORIES].map((cat) => (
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

      {/* Templates Grid */}
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {filtered.map((tpl) => (
          <article
            key={tpl.id}
            className="flex flex-col justify-between rounded-2xl border border-white/[0.08] bg-[#0b0e16] p-4 space-y-3 transition hover:border-violet-500/40"
          >
            <div className="space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="rounded-full bg-violet-500/15 px-2.5 py-0.5 text-[11px] font-medium text-violet-300">
                  {tpl.category}
                </span>
                <div className="flex items-center gap-1.5 font-mono text-[10px] text-zinc-400">
                  <span>{tpl.aspect_ratio}</span>
                  {!tpl.is_builtin && (
                    <button
                      type="button"
                      onClick={() => onDeleteTemplate(tpl.id)}
                      className="rounded p-1 text-zinc-400 hover:bg-rose-500/15 hover:text-rose-300"
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  )}
                </div>
              </div>
              <h3 className="font-display text-sm font-bold text-white">{tpl.title}</h3>
              <p className="text-xs leading-relaxed text-zinc-300">{tpl.prompt}</p>
              {tpl.camera_preset && (
                <div className="flex items-center gap-1.5 text-[11px] text-blue-300">
                  <Camera className="h-3.5 w-3.5" />
                  <span>{tpl.camera_preset}</span>
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={() => onUseTemplate(tpl)}
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-white/[0.06] px-4 py-2 text-xs font-semibold text-white transition hover:bg-gradient-to-r hover:from-violet-600 hover:to-blue-600"
            >
              <Sparkles className="h-3.5 w-3.5" />
              <span>Use Template</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </article>
        ))}
      </div>
    </div>
  );
};

