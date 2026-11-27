import React from "react";
import {
  ArrowRightLeft,
  FastForward,
  FileText,
  Image as ImageIcon,
  Layers,
  PlaySquare,
  Scissors,
} from "lucide-react";
import { MODE_OPTIONS } from "../../data/capabilities";
import { GenerationMode } from "../../types";

interface ModeSelectorProps {
  selectedMode: GenerationMode;
  onSelectMode: (mode: GenerationMode) => void;
}

const MODE_ICONS: Record<GenerationMode, React.ComponentType<{ className?: string }>> = {
  text_to_video: FileText,
  image_to_video: ImageIcon,
  first_frame_to_video: PlaySquare,
  first_and_last_frame_to_video: ArrowRightLeft,
  ingredients_to_video: Layers,
  video_extension: FastForward,
  video_editing: Scissors,
};

export const ModeSelector: React.FC<ModeSelectorProps> = ({
  selectedMode,
  onSelectMode,
}) => {
  const activeMeta = MODE_OPTIONS.find((m) => m.key === selectedMode);

  return (
    <div className="space-y-2.5">
      <div className="flex flex-wrap gap-2">
        {MODE_OPTIONS.map((mode) => {
          const Icon = MODE_ICONS[mode.key];
          const active = selectedMode === mode.key;
          return (
            <button
              key={mode.key}
              type="button"
              onClick={() => onSelectMode(mode.key)}
              className={`group flex items-center gap-2 rounded-xl px-3.5 py-2 text-xs sm:text-sm font-medium transition-all duration-150 ${
                active
                  ? "bg-gradient-to-r from-violet-600 to-blue-600 text-white shadow-glow"
                  : "border border-white/[0.08] bg-[#0e111a] text-zinc-300 hover:border-violet-500/40 hover:bg-[#141826] hover:text-white"
              }`}
            >
              <Icon
                className={`h-3.5 w-3.5 ${
                  active ? "text-white" : "text-zinc-400 group-hover:text-violet-400"
                }`}
              />
              <span>{mode.label}</span>
            </button>
          );
        })}
      </div>
      {activeMeta && (
        <p className="text-xs text-zinc-400">{activeMeta.description}</p>
      )}
    </div>
  );
};

