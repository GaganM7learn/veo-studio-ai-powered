import React from "react";
import { Camera } from "lucide-react";
import { CAMERA_PRESETS, CameraPreset } from "../../data/flowPresets";

interface CameraControlsBarProps {
  selectedCamera: string;
  onSelectCamera: (preset: CameraPreset) => void;
  compact?: boolean;
}

export const CameraControlsBar: React.FC<CameraControlsBarProps> = ({
  selectedCamera,
  onSelectCamera,
  compact = false,
}) => {
  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between">
        <span className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
          <Camera className="h-3.5 w-3.5 text-blue-400" />
          Camera Controls
        </span>
        {selectedCamera && (
          <span className="text-[11px] font-medium text-blue-300">
            Active: {selectedCamera}
          </span>
        )}
      </div>

      <div className={`flex flex-wrap gap-1.5 ${compact ? "" : ""}`}>
        {CAMERA_PRESETS.map((preset) => {
          const active = selectedCamera === preset.label;
          return (
            <button
              key={preset.id}
              type="button"
              title={preset.description}
              onClick={() => onSelectCamera(preset)}
              className={`rounded-lg px-2.5 py-1 text-[11px] font-medium transition ${
                active
                  ? "bg-blue-500/20 text-blue-200 ring-1 ring-blue-500/50"
                  : "border border-white/[0.08] bg-white/[0.02] text-zinc-300 hover:border-blue-500/40 hover:bg-blue-500/10 hover:text-white"
              }`}
            >
              {preset.label}
            </button>
          );
        })}
      </div>
    </div>
  );
};

