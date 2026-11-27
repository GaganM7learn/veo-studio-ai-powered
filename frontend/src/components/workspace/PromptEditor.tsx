import React, { useState } from "react";
import {
  BookMarked,
  Eraser,
  History,
  Lightbulb,
  Loader2,
  RotateCcw,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import { EXAMPLE_PROMPTS } from "../../data/capabilities";
import { CameraPreset } from "../../data/flowPresets";
import { GenerationMode, PromptHistoryItem } from "../../types";
import { CameraControlsBar } from "./CameraControlsBar";

interface PromptEditorProps {
  prompt: string;
  onChangePrompt: (value: string) => void;
  mode: GenerationMode;
  onSelectExample: (example: (typeof EXAMPLE_PROMPTS)[number]) => void;
  onEnhancePrompt: () => Promise<string | null>;
  enhancing: boolean;
  history: PromptHistoryItem[];
  onRefreshHistory: () => void;
  onDeleteHistoryItem: (id: string) => void;
  onClearHistory: () => void;
  selectedCamera: string;
  onSelectCamera: (preset: CameraPreset) => void;
  onOpenPromptLibrary: () => void;
  error?: string;
}

const MAX_CHARS = 2000;

export const PromptEditor: React.FC<PromptEditorProps> = ({
  prompt,
  onChangePrompt,
  mode,
  onSelectExample,
  onEnhancePrompt,
  enhancing,
  history,
  onRefreshHistory,
  onDeleteHistoryItem,
  onClearHistory,
  selectedCamera,
  onSelectCamera,
  onOpenPromptLibrary,
  error,
}) => {
  const [showExamples, setShowExamples] = useState(false);
  const [showHistory, setShowHistory] = useState(false);
  const [previousBeforeEnhance, setPreviousBeforeEnhance] = useState<string | null>(null);

  const handleEnhance = async () => {
    const original = prompt;
    const enhanced = await onEnhancePrompt();
    if (enhanced) {
      setPreviousBeforeEnhance(original);
    }
  };

  const handleUndoEnhance = () => {
    if (previousBeforeEnhance !== null) {
      onChangePrompt(previousBeforeEnhance);
      setPreviousBeforeEnhance(null);
    }
  };

  const handleClear = () => {
    onChangePrompt("");
    setPreviousBeforeEnhance(null);
  };

  const charCount = prompt.length;
  const nearLimit = charCount > MAX_CHARS * 0.85;
  const overLimit = charCount > MAX_CHARS;

  const sortedExamples = [...EXAMPLE_PROMPTS].sort((a, b) =>
    a.mode === mode && b.mode !== mode ? -1 : a.mode !== mode && b.mode === mode ? 1 : 0
  );

  return (
    <div className="space-y-3">
      <div
        className={`relative rounded-2xl border bg-[#0b0e16] transition-all duration-200 ${
          error || overLimit
            ? "border-rose-500/60 ring-2 ring-rose-500/20"
            : "border-white/[0.09] focus-within:border-violet-500/60 focus-within:ring-2 focus-within:ring-violet-500/20"
        }`}
      >
        <textarea
          value={prompt}
          onChange={(e) => {
            onChangePrompt(e.target.value);
            if (previousBeforeEnhance !== null && e.target.value === "") {
              setPreviousBeforeEnhance(null);
            }
          }}
          rows={5}
          placeholder="Describe your scene, camera movement, subject motion, lighting, lens texture, and synchronized audio cues (e.g., 'Slow anamorphic dolly through mist-covered pine redwoods at dawn, volumetric sunbeams, crunching footsteps and birdsong')..."
          className="w-full resize-y bg-transparent px-4 pt-4 pb-10 text-sm sm:text-base leading-relaxed text-zinc-100 placeholder-zinc-500 focus:outline-none min-h-[144px]"
        />

        {/* Camera Controls Strip */}
        <div className="border-t border-white/[0.05] bg-black/20 px-4 py-2.5">
          <CameraControlsBar
            selectedCamera={selectedCamera}
            onSelectCamera={onSelectCamera}
          />
        </div>

        {/* Prompt Toolbar Footer */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/[0.06] bg-black/30 px-3.5 py-2.5 rounded-b-2xl">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleEnhance}
              disabled={enhancing || !prompt.trim()}
              className="flex items-center gap-1.5 rounded-lg bg-violet-500/15 px-3 py-1.5 text-xs font-medium text-violet-300 ring-1 ring-violet-500/30 transition hover:bg-violet-500/25 hover:text-white disabled:cursor-not-allowed disabled:opacity-45"
            >
              {enhancing ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Sparkles className="h-3.5 w-3.5" />
              )}
              <span>{enhancing ? "Enhancing..." : "Enhance Prompt"}</span>
            </button>

            {previousBeforeEnhance !== null && (
              <button
                type="button"
                onClick={handleUndoEnhance}
                className="flex items-center gap-1 rounded-lg border border-white/10 bg-white/[0.04] px-2.5 py-1.5 text-xs text-zinc-300 hover:bg-white/10 hover:text-white"
              >
                <RotateCcw className="h-3 w-3" />
                <span>Revert</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => {
                setShowExamples((v) => !v);
                setShowHistory(false);
              }}
              className={`flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition ${
                showExamples
                  ? "border-blue-500/50 bg-blue-500/15 text-blue-300"
                  : "border-white/[0.08] bg-white/[0.03] text-zinc-300 hover:bg-white/[0.07] hover:text-white"
              }`}
            >
              <Lightbulb className="h-3.5 w-3.5" />
              <span>Example Prompts</span>
            </button>

            <button
              type="button"
              onClick={onOpenPromptLibrary}
              className="flex items-center gap-1.5 rounded-lg border border-white/[0.08] bg-white/[0.03] px-2.5 py-1.5 text-xs font-medium text-zinc-300 transition hover:border-violet-500/40 hover:bg-white/[0.07] hover:text-white"
            >
              <BookMarked className="h-3.5 w-3.5 text-violet-400" />
              <span>Prompt Library</span>
            </button>

            <button
              type="button"
              onClick={() => {
                const next = !showHistory;
                setShowHistory(next);
                setShowExamples(false);
                if (next) onRefreshHistory();
              }}
              className={`flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition ${
                showHistory
                  ? "border-violet-500/50 bg-violet-500/15 text-violet-300"
                  : "border-white/[0.08] bg-white/[0.03] text-zinc-300 hover:bg-white/[0.07] hover:text-white"
              }`}
            >
              <History className="h-3.5 w-3.5" />
              <span>Prompt History</span>
              {history.length > 0 && (
                <span className="rounded-full bg-white/10 px-1.5 text-[10px] font-mono">
                  {history.length}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={handleClear}
              disabled={!prompt}
              className="flex items-center gap-1 rounded-lg border border-white/[0.08] bg-white/[0.02] px-2.5 py-1.5 text-xs text-zinc-400 transition hover:bg-white/[0.07] hover:text-zinc-100 disabled:cursor-not-allowed disabled:opacity-40"
            >
              <Eraser className="h-3.5 w-3.5" />
              <span>Clear</span>
            </button>
          </div>

          <div
            className={`font-mono text-xs ${
              overLimit
                ? "font-semibold text-rose-400"
                : nearLimit
                ? "text-amber-400"
                : "text-zinc-500"
            }`}
          >
            {charCount.toLocaleString()} / {MAX_CHARS.toLocaleString()}
          </div>
        </div>
      </div>

      {error && <p className="text-xs font-medium text-rose-400">{error}</p>}

      {showExamples && (
        <div className="animate-fade-up rounded-2xl border border-blue-500/25 bg-[#0d111b] p-4 shadow-xl">
          <div className="mb-3 flex items-center justify-between">
            <div>
              <h4 className="text-xs font-semibold uppercase tracking-wider text-blue-300">
                Cinematic Example Prompts
              </h4>
              <p className="text-[11px] text-zinc-400">
                Click any prompt to insert it into the editor and match its mode.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowExamples(false)}
              className="rounded-lg p-1 text-zinc-400 hover:bg-white/10 hover:text-white"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
          <div className="grid gap-2 sm:grid-cols-2">
            {sortedExamples.map((ex) => (
              <button
                key={ex.title}
                type="button"
                onClick={() => {
                  onSelectExample(ex);
                  setShowExamples(false);
                }}
                className="flex flex-col items-start gap-1 rounded-xl border border-white/[0.07] bg-white/[0.02] p-3 text-left transition hover:border-blue-500/40 hover:bg-blue-500/10"
              >
                <div className="flex w-full items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-zinc-100">{ex.title}</span>
                  <span className="rounded-md bg-white/[0.06] px-1.5 py-0.5 text-[10px] text-zinc-400">
                    {ex.mode.replace(/_/g, " ")}
                  </span>
                </div>
                <p className="line-clamp-2 text-[11px] leading-relaxed text-zinc-400">
                  {ex.prompt}
                </p>
              </button>
            ))}
          </div>
        </div>
      )}

      {showHistory && (
        <div className="animate-fade-up rounded-2xl border border-violet-500/25 bg-[#0d111b] p-4 shadow-xl">
          <div className="mb-3 flex items-center justify-between">
            <div>
              <h4 className="text-xs font-semibold uppercase tracking-wider text-violet-300">
                Recent Prompt History
              </h4>
              <p className="text-[11px] text-zinc-400">
                Saved prompts and Gemini-enhanced refinements from your sessions.
              </p>
            </div>
            <div className="flex items-center gap-2">
              {history.length > 0 && (
                <button
                  type="button"
                  onClick={onClearHistory}
                  className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-2.5 py-1 text-[11px] text-rose-300 hover:bg-rose-500/20"
                >
                  Clear All
                </button>
              )}
              <button
                type="button"
                onClick={() => setShowHistory(false)}
                className="rounded-lg p-1 text-zinc-400 hover:bg-white/10 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>

          {history.length === 0 ? (
            <div className="rounded-xl border border-dashed border-white/10 py-6 text-center text-xs text-zinc-500">
              No saved prompts yet. Generate or enhance a prompt to build your history.
            </div>
          ) : (
            <div className="max-h-64 space-y-2 overflow-y-auto pr-1">
              {history.map((item) => {
                const displayPrompt = item.enhanced_prompt || item.prompt;
                return (
                  <div
                    key={item.id}
                    className="group flex items-start justify-between gap-3 rounded-xl border border-white/[0.06] bg-white/[0.02] p-3 hover:border-violet-500/35 hover:bg-white/[0.04]"
                  >
                    <button
                      type="button"
                      onClick={() => {
                        onChangePrompt(displayPrompt);
                        setShowHistory(false);
                      }}
                      className="flex-1 text-left"
                    >
                      <div className="mb-1 flex items-center gap-2 text-[10px] text-zinc-500">
                        <span className="rounded bg-white/[0.06] px-1.5 py-0.5 text-zinc-300">
                          {item.mode.replace(/_/g, " ")}
                        </span>
                        {item.enhanced_prompt && (
                          <span className="rounded bg-violet-500/15 px-1.5 py-0.5 text-violet-300">
                            Enhanced
                          </span>
                        )}
                        <span>{new Date(item.created_at).toLocaleString()}</span>
                      </div>
                      <p className="line-clamp-2 text-xs text-zinc-200">{displayPrompt}</p>
                    </button>
                    <button
                      type="button"
                      onClick={() => onDeleteHistoryItem(item.id)}
                      aria-label="Delete prompt history item"
                      className="rounded-lg p-1.5 text-zinc-500 opacity-70 hover:bg-rose-500/15 hover:text-rose-300 group-hover:opacity-100"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
