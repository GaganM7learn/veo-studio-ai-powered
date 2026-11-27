import React from "react";
import {
  BookMarked,
  Clock,
  Compass,
  Film,
  FolderKanban,
  HelpCircle,
  Images,
  KeyRound,
  Layers,
  LogIn,
  LogOut,
  Scissors,
  Settings,
  ShieldCheck,
  User as UserIcon,
  Users,
  Video,
  X,
} from "lucide-react";
import { NavSection, PublicSettings, RateLimitStatus, User } from "../../types";

interface SidebarProps {
  activeSection: NavSection;
  onSelectSection: (section: NavSection) => void;
  user: User | null;
  onOpenAuth: () => void;
  onLogout: () => void;
  rateLimit: RateLimitStatus;
  remainingSeconds: number;
  settings: PublicSettings | null;
  videoCount: number;
  mobileOpen: boolean;
  onCloseMobile: () => void;
}

const PRIMARY_ITEMS: { id: NavSection; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
  { id: "create", label: "Create Video", icon: Film },
  { id: "explore", label: "Explore", icon: Compass },
  { id: "videos", label: "My Videos", icon: Video },
  { id: "projects", label: "Projects", icon: FolderKanban },
  { id: "assets", label: "Assets", icon: Images },
];

const FLOW_ITEMS: { id: NavSection; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
  { id: "characters", label: "Characters", icon: Users },
  { id: "scenes", label: "Scene Builder", icon: Layers },
  { id: "editor", label: "Video Editor", icon: Scissors },
  { id: "library", label: "Prompt Library", icon: BookMarked },
];

const SYSTEM_ITEMS: { id: NavSection; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
  { id: "settings", label: "Settings", icon: Settings },
  { id: "help", label: "Help and Support", icon: HelpCircle },
];

export const Sidebar: React.FC<SidebarProps> = ({
  activeSection,
  onSelectSection,
  user,
  onOpenAuth,
  onLogout,
  rateLimit,
  remainingSeconds,
  settings,
  videoCount,
  mobileOpen,
  onCloseMobile,
}) => {
  const renderNavBtn = (item: {
    id: NavSection;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
  }) => {
    const Icon = item.icon;
    const active = activeSection === item.id;
    return (
      <button
        key={item.id}
        type="button"
        onClick={() => {
          onSelectSection(item.id);
          onCloseMobile();
        }}
        className={`group flex w-full items-center justify-between rounded-xl px-3 py-2 text-sm font-medium transition-all duration-150 ${
          active
            ? "bg-gradient-to-r from-violet-600/20 via-indigo-600/15 to-blue-600/10 text-white ring-1 ring-violet-500/40 shadow-sm"
            : "text-zinc-400 hover:bg-white/[0.04] hover:text-zinc-100"
        }`}
      >
        <span className="flex items-center gap-3">
          <Icon
            className={`h-4 w-4 transition-colors ${
              active ? "text-violet-400" : "text-zinc-500 group-hover:text-zinc-300"
            }`}
          />
          <span>{item.label}</span>
        </span>
        {item.id === "videos" && videoCount > 0 && (
          <span className="rounded-full bg-white/[0.07] px-2 py-0.5 text-[11px] font-mono text-zinc-300">
            {videoCount}
          </span>
        )}
      </button>
    );
  };

  const content = (
    <aside className="flex h-full w-64 flex-col border-r border-white/[0.07] bg-[#080a10]/95 backdrop-blur-xl">
      {/* Brand Header */}
      <div className="flex items-center justify-between border-b border-white/[0.06] px-5 py-4">
        <button
          type="button"
          onClick={() => {
            onSelectSection("create");
            onCloseMobile();
          }}
          className="flex items-center gap-3 text-left group"
        >
          <div className="relative flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-violet-600 via-indigo-600 to-blue-600 shadow-glow transition-transform duration-200 group-hover:scale-105">
            <svg viewBox="0 0 24 24" className="h-5 w-5 text-white" fill="none">
              <path
                d="M4.5 6.5L12 19L19.5 6.5"
                stroke="currentColor"
                strokeWidth="2.4"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              <circle cx="12" cy="7" r="2.1" fill="currentColor" className="opacity-90" />
            </svg>
          </div>
          <div>
            <div className="font-display text-base font-bold tracking-tight text-white">
              VeoStudio <span className="bg-gradient-to-r from-violet-400 to-blue-400 bg-clip-text text-transparent">AI</span>
            </div>
            <div className="text-[11px] font-medium text-zinc-400">Veo 3.1 • Flow Engine</div>
          </div>
        </button>

        <button
          type="button"
          onClick={onCloseMobile}
          aria-label="Close navigation menu"
          className="rounded-lg p-1.5 text-zinc-400 hover:bg-white/5 hover:text-white lg:hidden"
        >
          <X className="h-5 w-5" />
        </button>
      </div>

      {/* Navigation Links */}
      <nav className="flex-1 space-y-4 overflow-y-auto px-3 py-4">
        <div className="space-y-1">
          <div className="px-3 pb-1 text-[10px] font-semibold uppercase tracking-widest text-zinc-500">
            Workspace
          </div>
          {PRIMARY_ITEMS.map(renderNavBtn)}
        </div>

        <div className="space-y-1">
          <div className="px-3 pb-1 text-[10px] font-semibold uppercase tracking-widest text-zinc-500">
            Flow Filmmaking
          </div>
          {FLOW_ITEMS.map(renderNavBtn)}
        </div>

        <div className="space-y-1">
          <div className="px-3 pb-1 text-[10px] font-semibold uppercase tracking-widest text-zinc-500">
            System
          </div>
          {SYSTEM_ITEMS.map(renderNavBtn)}
        </div>
      </nav>

      {/* Studio Telemetry & Auth Footer */}
      <div className="space-y-3 border-t border-white/[0.06] p-3.5">
        <div className="rounded-xl border border-white/[0.07] bg-white/[0.02] p-3 text-xs">
          <div className="mb-2 flex items-center justify-between">
            <span className="flex items-center gap-1.5 font-medium text-zinc-300">
              <Clock className="h-3.5 w-3.5 text-violet-400" />
              Studio Limiter
            </span>
            {remainingSeconds > 0 ? (
              <span className="rounded-full bg-amber-500/15 px-2 py-0.5 font-mono text-[11px] font-semibold text-amber-300 ring-1 ring-amber-500/30">
                {remainingSeconds}s
              </span>
            ) : (
              <span className="rounded-full bg-emerald-500/15 px-2 py-0.5 text-[11px] font-medium text-emerald-300 ring-1 ring-emerald-500/30">
                Ready
              </span>
            )}
          </div>
          <div className="grid grid-cols-2 gap-2 text-[11px] text-zinc-400">
            <div className="rounded-lg bg-black/30 px-2 py-1.5">
              <div className="text-[10px] text-zinc-500">Active Jobs</div>
              <div className="font-mono font-semibold text-zinc-200">
                {rateLimit.active_jobs} / {rateLimit.max_simultaneous_jobs}
              </div>
            </div>
            <div className="rounded-lg bg-black/30 px-2 py-1.5">
              <div className="text-[10px] text-zinc-500">Daily Quota</div>
              <div className="font-mono font-semibold text-zinc-200">
                {rateLimit.daily_used} / {rateLimit.daily_limit}
              </div>
            </div>
          </div>
        </div>

        <button
          type="button"
          onClick={() => {
            onSelectSection("settings");
            onCloseMobile();
          }}
          className={`flex w-full items-center justify-between rounded-xl border px-3 py-2 text-xs transition ${
            settings?.provider_configured
              ? "border-emerald-500/20 bg-emerald-500/5 text-emerald-300 hover:bg-emerald-500/10"
              : "border-amber-500/30 bg-amber-500/10 text-amber-200 hover:bg-amber-500/15"
          }`}
        >
          <span className="flex items-center gap-2 truncate">
            {settings?.provider_configured ? (
              <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
            ) : (
              <KeyRound className="h-3.5 w-3.5 shrink-0 text-amber-400" />
            )}
            <span className="truncate font-medium">
              {settings?.provider_configured
                ? settings.use_vertexai
                  ? "Vertex AI + GCS Ready"
                  : "Gemini API Ready"
                : "Configure GCP / Vertex"}
            </span>
          </span>
        </button>

        {user ? (
          <div className="flex items-center justify-between rounded-xl border border-white/[0.07] bg-white/[0.03] px-3 py-2">
            <div className="flex min-w-0 items-center gap-2.5">
              <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-gradient-to-br from-violet-500 to-blue-600 text-xs font-bold text-white">
                {user.name.slice(0, 1).toUpperCase()}
              </div>
              <div className="min-w-0">
                <div className="truncate text-xs font-semibold text-white">{user.name}</div>
                <div className="truncate text-[10px] text-zinc-400">{user.email}</div>
              </div>
            </div>
            <button
              type="button"
              onClick={onLogout}
              title="Sign Out"
              className="rounded-lg p-1.5 text-zinc-400 hover:bg-white/10 hover:text-white"
            >
              <LogOut className="h-3.5 w-3.5" />
            </button>
          </div>
        ) : (
          <button
            type="button"
            onClick={onOpenAuth}
            className="flex w-full items-center justify-between rounded-xl border border-white/[0.08] bg-white/[0.03] px-3 py-2 text-xs font-medium text-zinc-300 transition hover:border-violet-500/40 hover:bg-white/[0.06] hover:text-white"
          >
            <span className="flex items-center gap-2">
              <UserIcon className="h-3.5 w-3.5 text-zinc-400" />
              <span>Guest Session</span>
            </span>
            <span className="flex items-center gap-1 text-violet-400">
              <LogIn className="h-3.5 w-3.5" />
              Sign In
            </span>
          </button>
        )}
      </div>
    </aside>
  );

  return (
    <>
      <div className="hidden lg:block lg:h-screen lg:sticky lg:top-0">{content}</div>
      {mobileOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div className="fixed inset-0 bg-black/75 backdrop-blur-sm" onClick={onCloseMobile} />
          <div className="relative z-10 h-full">{content}</div>
        </div>
      )}
    </>
  );
};
