import React from "react";
import { Clock, Menu } from "lucide-react";

interface MobileHeaderProps {
  onOpenMenu: () => void;
  remainingSeconds: number;
}

export const MobileHeader: React.FC<MobileHeaderProps> = ({
  onOpenMenu,
  remainingSeconds,
}) => {
  return (
    <header className="sticky top-0 z-30 flex items-center justify-between border-b border-white/[0.07] bg-[#080a10]/90 px-4 py-3 backdrop-blur-xl lg:hidden">
      <div className="flex items-center gap-3">
        <button
          type="button"
          onClick={onOpenMenu}
          aria-label="Open menu"
          className="rounded-lg border border-white/10 bg-white/[0.04] p-2 text-zinc-200 hover:bg-white/10"
        >
          <Menu className="h-5 w-5" />
        </button>
        <span className="font-display text-base font-bold text-white">
          VeoStudio{" "}
          <span className="bg-gradient-to-r from-violet-400 to-blue-400 bg-clip-text text-transparent">
            AI
          </span>
        </span>
      </div>

      {remainingSeconds > 0 && (
        <div className="flex items-center gap-1.5 rounded-full bg-amber-500/15 px-3 py-1 text-xs font-mono font-semibold text-amber-300 ring-1 ring-amber-500/30">
          <Clock className="h-3.5 w-3.5" />
          <span>{remainingSeconds}s</span>
        </div>
      )}
    </header>
  );
};

