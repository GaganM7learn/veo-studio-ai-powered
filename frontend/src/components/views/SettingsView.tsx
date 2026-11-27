import React, { useEffect, useState } from "react";
import {
  AlertCircle,
  BarChart3,
  CheckCircle2,
  Cloud,
  Eye,
  EyeOff,
  Film,
  Gauge,
  KeyRound,
  Loader2,
  LogIn,
  Palette,
  Save,
  Settings,
  ShieldCheck,
  Trash2,
  User as UserIcon,
} from "lucide-react";
import { apiFetch } from "../../api/client";
import {
  ModelKey,
  PublicSettings,
  RateLimitStatus,
  UsageStats,
  User,
  UserPreferences,
} from "../../types";

interface SettingsViewProps {
  settings: PublicSettings | null;
  preferences: UserPreferences;
  rateLimit: RateLimitStatus;
  user: User | null;
  onOpenAuth: () => void;
  onUpdateProfileName: (name: string) => Promise<void>;
  onSettingsUpdated: (settings: PublicSettings) => void;
  onPreferencesUpdated: (prefs: UserPreferences) => void;
  onNotify: (type: "success" | "error", msg: string) => void;
}

interface SettingsPayload {
  settings: PublicSettings;
  preferences: UserPreferences;
  usage_stats: UsageStats;
  rate_limits: RateLimitStatus;
  storage: {
    uploads_bytes: number;
    videos_bytes: number;
    thumbnails_bytes: number;
    total_bytes: number;
  };
}

export const SettingsView: React.FC<SettingsViewProps> = ({
  settings,
  preferences,
  rateLimit,
  user,
  onOpenAuth,
  onUpdateProfileName,
  onSettingsUpdated,
  onPreferencesUpdated,
  onNotify,
}) => {
  const [profileName, setProfileName] = useState(user?.name || "");
  const [savingProfile, setSavingProfile] = useState(false);

  const [prefsForm, setPrefsForm] = useState<UserPreferences>(preferences);
  const [savingPrefs, setSavingPrefs] = useState(false);

  const [usageStats, setUsageStats] = useState<UsageStats | null>(null);
  const [storageStats, setStorageStats] = useState<SettingsPayload["storage"] | null>(null);

  const [useVertexAi, setUseVertexAi] = useState(settings?.use_vertexai ?? true);
  const [project, setProject] = useState(settings?.google_cloud_project ?? "");
  const [location, setLocation] = useState(settings?.google_cloud_location ?? "us-central1");
  const [gcsBucket, setGcsBucket] = useState(settings?.gcs_bucket_name ?? "");
  const [gcsPrefix, setGcsPrefix] = useState(settings?.gcs_prefix ?? "veostudio");
  const [credentialsPath, setCredentialsPath] = useState("");
  const [apiKey, setApiKey] = useState("");
  const [showKey, setShowKey] = useState(false);

  const [qualityModel, setQualityModel] = useState(
    settings?.veo_quality_model ?? "veo-3.1-generate-001"
  );
  const [fastModel, setFastModel] = useState(
    settings?.veo_fast_model ?? "veo-3.1-fast-generate-001"
  );
  const [textModel, setTextModel] = useState(
    settings?.gemini_text_model ?? "gemini-2.5-flash"
  );

  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [clearingCache, setClearingCache] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [testResult, setTestResult] = useState<{
    connected: boolean;
    message: string;
    models?: string[];
  } | null>(null);

  useEffect(() => {
    setProfileName(user?.name || "");
  }, [user]);

  useEffect(() => {
    setPrefsForm(preferences);
  }, [preferences]);

  const fetchSettingsSnapshot = React.useCallback(async () => {
    try {
      const res = await apiFetch<SettingsPayload>("/api/settings");
      onSettingsUpdated(res.settings);
      onPreferencesUpdated(res.preferences);
      setPrefsForm(res.preferences);
      setUsageStats(res.usage_stats);
      setUseVertexAi(res.settings.use_vertexai);
      setProject(res.settings.google_cloud_project);
      setLocation(res.settings.google_cloud_location);
      setGcsBucket(res.settings.gcs_bucket_name);
      setGcsPrefix(res.settings.gcs_prefix);
      setQualityModel(res.settings.veo_quality_model);
      setFastModel(res.settings.veo_fast_model);
      setTextModel(res.settings.gemini_text_model);
      setStorageStats(res.storage);
    } catch {
      // Retain existing settings on transient fetch error
    }
  }, [onSettingsUpdated, onPreferencesUpdated]);

  useEffect(() => {
    fetchSettingsSnapshot();
  }, [fetchSettingsSnapshot]);

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (profileName.trim().length < 2) {
      onNotify("error", "Display name must be at least 2 characters.");
      return;
    }
    setSavingProfile(true);
    try {
      await onUpdateProfileName(profileName.trim());
    } catch (err: any) {
      onNotify("error", err?.message || "Could not update user profile.");
    } finally {
      setSavingProfile(false);
    }
  };

  const handleSavePreferences = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingPrefs(true);
    try {
      const res = await apiFetch<{ preferences: UserPreferences }>("/api/settings/preferences", {
        method: "PUT",
        body: JSON.stringify(prefsForm),
      });
      onPreferencesUpdated(res.preferences);
      onNotify("success", "Theme & default video settings saved.");
    } catch (err: any) {
      onNotify("error", err?.message || "Could not save preferences.");
    } finally {
      setSavingPrefs(false);
    }
  };

  const handleSaveProvider = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (useVertexAi && !project.trim()) {
      setError("Google Cloud Project ID is required for Vertex AI.");
      return;
    }
    if (useVertexAi && !gcsBucket.trim()) {
      setError("Google Cloud Storage Bucket Name is required to store generated videos.");
      return;
    }
    if (!qualityModel.trim() || !fastModel.trim() || !textModel.trim()) {
      setError("All model identifiers must be non-empty.");
      return;
    }

    setSaving(true);
    try {
      const body: Record<string, any> = {
        use_vertexai: useVertexAi,
        google_cloud_project: project.trim(),
        google_cloud_location: location.trim() || "us-central1",
        gcs_bucket_name: gcsBucket.trim(),
        gcs_prefix: gcsPrefix.trim() || "veostudio",
        veo_quality_model: qualityModel.trim(),
        veo_fast_model: fastModel.trim(),
        gemini_text_model: textModel.trim(),
      };
      if (credentialsPath.trim()) {
        body.google_application_credentials = credentialsPath.trim();
      }
      if (apiKey.trim()) {
        body.gemini_api_key = apiKey.trim();
      }

      const res = await apiFetch<{ settings: PublicSettings }>("/api/settings", {
        method: "PUT",
        body: JSON.stringify(body),
      });
      onSettingsUpdated(res.settings);
      setCredentialsPath("");
      setApiKey("");
      onNotify("success", "Provider configuration saved securely on backend.");
    } catch (err: any) {
      setError(err?.message || "Failed to save settings.");
    } finally {
      setSaving(false);
    }
  };

  const handleTestConnection = async () => {
    setTesting(true);
    setTestResult(null);
    setError(null);
    try {
      const body: Record<string, any> = {
        use_vertexai: useVertexAi,
        google_cloud_project: project.trim(),
        google_cloud_location: location.trim() || "us-central1",
        gcs_bucket_name: gcsBucket.trim(),
        gcs_prefix: gcsPrefix.trim() || "veostudio",
        veo_quality_model: qualityModel.trim(),
        veo_fast_model: fastModel.trim(),
      };
      if (credentialsPath.trim()) {
        body.google_application_credentials = credentialsPath.trim();
      }
      if (apiKey.trim()) {
        body.gemini_api_key = apiKey.trim();
      }
      const res = await apiFetch<{
        connected: boolean;
        provider_mode: string;
        project?: string;
        gcs?: { bucket: string; accessible: boolean } | null;
        veo_models_discovered: string[];
      }>("/api/settings/test-connection", {
        method: "POST",
        body: JSON.stringify(body),
      });
      const gcsNote = res.gcs?.accessible ? ` • GCS bucket gs://${res.gcs.bucket} accessible` : "";
      setTestResult({
        connected: true,
        message: `Connected via ${res.provider_mode}${res.project ? ` (${res.project})` : ""}${gcsNote}.`,
        models: res.veo_models_discovered,
      });
    } catch (err: any) {
      setTestResult({
        connected: false,
        message: err?.message || "Connection test failed.",
      });
    } finally {
      setTesting(false);
    }
  };

  const handleClearCache = async () => {
    setClearingCache(true);
    try {
      const res = await apiFetch<{ cleared_files: number }>("/api/settings/clear-cache", {
        method: "POST",
      });
      await fetchSettingsSnapshot();
      onNotify("success", `Cleared ${res.cleared_files} orphaned cache file(s).`);
    } catch (err: any) {
      onNotify("error", err?.message || "Failed to clear thumbnail cache.");
    } finally {
      setClearingCache(false);
    }
  };

  const formatMb = (bytes: number) => `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  const dailyPct =
    rateLimit.daily_limit > 0
      ? Math.min(100, Math.round((rateLimit.daily_used / rateLimit.daily_limit) * 100))
      : 0;

  return (
    <div className="space-y-6 max-w-5xl">
      <div className="border-b border-white/[0.06] pb-6 space-y-1.5">
        <div className="inline-flex items-center gap-2 rounded-full border border-violet-500/30 bg-violet-500/10 px-3 py-1 text-[11px] font-medium text-violet-300">
          <Settings className="h-3.5 w-3.5" />
          <span>Profile, Theme, Defaults, Usage & Cloud Provider</span>
        </div>
        <h1 className="font-display text-2xl font-bold text-white">Settings</h1>
        <p className="text-xs text-zinc-400">
          Manage your studio profile, theme appearance, default generation settings, real usage analytics, daily quota limits, and Google Cloud Vertex AI configuration.
        </p>
      </div>

      {/* User Profile + Daily Usage Limits */}
      <div className="grid gap-5 md:grid-cols-2">
        <div className="rounded-2xl border border-white/[0.08] bg-[#0b0e16] p-5 space-y-4">
          <div className="flex items-center gap-2">
            <UserIcon className="h-4 w-4 text-violet-400" />
            <h2 className="font-display text-base font-semibold text-white">User Profile</h2>
          </div>

          {user ? (
            <form onSubmit={handleSaveProfile} className="space-y-3">
              <div className="flex items-center gap-3 rounded-xl bg-white/[0.03] p-3">
                <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br from-violet-600 to-blue-600 font-display text-sm font-bold text-white">
                  {user.name.slice(0, 1).toUpperCase()}
                </div>
                <div className="min-w-0">
                  <div className="truncate text-xs font-semibold text-white">{user.email}</div>
                  <div className="text-[11px] text-zinc-500">
                    Joined {new Date(user.created_at).toLocaleDateString()}
                  </div>
                </div>
              </div>
              <div className="space-y-1">
                <label className="text-xs font-medium text-zinc-300">Display Name</label>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={profileName}
                    onChange={(e) => setProfileName(e.target.value)}
                    className="flex-1 rounded-xl border border-white/10 bg-black/35 px-3 py-2 text-xs text-white focus:border-violet-500 focus:outline-none"
                  />
                  <button
                    type="submit"
                    disabled={savingProfile}
                    className="flex items-center gap-1.5 rounded-xl bg-violet-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-violet-500 disabled:opacity-50"
                  >
                    {savingProfile ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
                    Save
                  </button>
                </div>
              </div>
            </form>
          ) : (
            <div className="space-y-3">
              <p className="text-xs text-zinc-400">
                You are currently using a Guest Session (scoped by signed session cookie + IP fallback). Sign in or create an account for personal rate limits and saved profile preferences.
              </p>
              <button
                type="button"
                onClick={onOpenAuth}
                className="flex items-center gap-2 rounded-xl bg-gradient-to-r from-violet-600 to-blue-600 px-4 py-2 text-xs font-semibold text-white"
              >
                <LogIn className="h-3.5 w-3.5" />
                Sign In / Create Account
              </button>
            </div>
          )}
        </div>

        {/* Daily Usage Limits */}
        <div className="rounded-2xl border border-white/[0.08] bg-[#0b0e16] p-5 space-y-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Gauge className="h-4 w-4 text-blue-400" />
              <h2 className="font-display text-base font-semibold text-white">Daily Usage Limits</h2>
            </div>
            <span className="rounded-full bg-white/[0.06] px-2.5 py-0.5 font-mono text-[11px] text-zinc-300">
              {rateLimit.store_backend}
            </span>
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between text-xs">
              <span className="text-zinc-300">Daily Generation Requests</span>
              <span className="font-mono font-semibold text-white">
                {rateLimit.daily_used} / {rateLimit.daily_limit} ({rateLimit.daily_remaining} left)
              </span>
            </div>
            <div className="h-2 w-full overflow-hidden rounded-full bg-black/50">
              <div
                className={`h-full rounded-full transition-all ${
                  dailyPct > 85
                    ? "bg-rose-500"
                    : "bg-gradient-to-r from-violet-500 to-blue-500"
                }`}
                style={{ width: `${dailyPct}%` }}
              />
            </div>
            <div className="text-[11px] text-zinc-500">Resets daily at 00:00 UTC</div>
          </div>

          <div className="grid grid-cols-3 gap-2 text-xs">
            <div className="rounded-xl bg-white/[0.03] p-2.5">
              <div className="text-[10px] text-zinc-500">Cooldown</div>
              <div className="font-mono font-semibold text-zinc-100">
                {rateLimit.cooldown_seconds}s
              </div>
            </div>
            <div className="rounded-xl bg-white/[0.03] p-2.5">
              <div className="text-[10px] text-zinc-500">Active Jobs</div>
              <div className="font-mono font-semibold text-zinc-100">
                {rateLimit.active_jobs} / {rateLimit.max_simultaneous_jobs}
              </div>
            </div>
            <div className="rounded-xl bg-white/[0.03] p-2.5">
              <div className="text-[10px] text-zinc-500">Max Outputs</div>
              <div className="font-mono font-semibold text-zinc-100">
                {rateLimit.max_outputs_per_request} / req
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Theme Settings & Default Video Settings */}
      <form
        onSubmit={handleSavePreferences}
        className="rounded-2xl border border-white/[0.08] bg-[#0b0e16] p-6 space-y-5"
      >
        <div className="grid gap-6 md:grid-cols-2">
          {/* Theme Settings */}
          <div className="space-y-4">
            <div className="flex items-center gap-2">
              <Palette className="h-4 w-4 text-violet-400" />
              <h2 className="font-display text-base font-semibold text-white">Theme Settings</h2>
            </div>

            <div className="space-y-2">
              <label className="text-xs font-medium text-zinc-300">Studio Canvas Surface</label>
              <div className="grid grid-cols-3 gap-2">
                {(
                  [
                    { id: "obsidian", label: "Obsidian" },
                    { id: "midnight", label: "Midnight" },
                    { id: "carbon", label: "Carbon" },
                  ] as const
                ).map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setPrefsForm({ ...prefsForm, theme: t.id })}
                    className={`rounded-xl border px-3 py-2 text-xs font-medium transition ${
                      prefsForm.theme === t.id
                        ? "border-violet-500 bg-violet-500/15 text-white"
                        : "border-white/10 bg-white/[0.02] text-zinc-400 hover:text-white"
                    }`}
                  >
                    {t.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-2">
              <label className="text-xs font-medium text-zinc-300">Accent Palette</label>
              <div className="grid grid-cols-3 gap-2">
                {(
                  [
                    { id: "violet-blue", label: "Violet/Blue" },
                    { id: "indigo-cyan", label: "Indigo/Cyan" },
                    { id: "crimson-purple", label: "Rose/Purple" },
                  ] as const
                ).map((a) => (
                  <button
                    key={a.id}
                    type="button"
                    onClick={() => setPrefsForm({ ...prefsForm, accent: a.id })}
                    className={`rounded-xl border px-2.5 py-2 text-[11px] font-medium transition ${
                      prefsForm.accent === a.id
                        ? "border-blue-500 bg-blue-500/15 text-white"
                        : "border-white/10 bg-white/[0.02] text-zinc-400 hover:text-white"
                    }`}
                  >
                    {a.label}
                  </button>
                ))}
              </div>
            </div>

            <label className="flex items-center justify-between rounded-xl border border-white/[0.07] bg-white/[0.02] px-3 py-2.5 text-xs text-zinc-300">
              <span>Reduced Motion Transitions</span>
              <input
                type="checkbox"
                checked={prefsForm.reduced_motion}
                onChange={(e) =>
                  setPrefsForm({ ...prefsForm, reduced_motion: e.target.checked })
                }
                className="h-4 w-4 accent-violet-500"
              />
            </label>
          </div>

          {/* Default Video Settings */}
          <div className="space-y-4">
            <div className="flex items-center gap-2">
              <Film className="h-4 w-4 text-blue-400" />
              <h2 className="font-display text-base font-semibold text-white">
                Default Video Settings
              </h2>
            </div>

            <div className="grid grid-cols-2 gap-3 text-xs">
              <div className="space-y-1">
                <label className="text-zinc-400">Default Model</label>
                <select
                  value={prefsForm.default_model_key}
                  onChange={(e) =>
                    setPrefsForm({
                      ...prefsForm,
                      default_model_key: e.target.value as ModelKey,
                    })
                  }
                  className="w-full rounded-xl border border-white/10 bg-[#121622] px-3 py-2 text-zinc-200"
                >
                  <option value="veo-3.1-quality">Veo 3.1 Quality</option>
                  <option value="veo-3.1-fast">Veo 3.1 Fast</option>
                </select>
              </div>
              <div className="space-y-1">
                <label className="text-zinc-400">Default Duration</label>
                <select
                  value={prefsForm.default_duration_seconds}
                  onChange={(e) =>
                    setPrefsForm({
                      ...prefsForm,
                      default_duration_seconds: Number(e.target.value),
                    })
                  }
                  className="w-full rounded-xl border border-white/10 bg-[#121622] px-3 py-2 text-zinc-200"
                >
                  <option value={4}>4 seconds</option>
                  <option value={6}>6 seconds</option>
                  <option value={8}>8 seconds</option>
                </select>
              </div>
              <div className="space-y-1">
                <label className="text-zinc-400">Default Aspect Ratio</label>
                <select
                  value={prefsForm.default_aspect_ratio}
                  onChange={(e) =>
                    setPrefsForm({
                      ...prefsForm,
                      default_aspect_ratio: e.target.value as "16:9" | "9:16",
                    })
                  }
                  className="w-full rounded-xl border border-white/10 bg-[#121622] px-3 py-2 text-zinc-200"
                >
                  <option value="16:9">16:9 Landscape</option>
                  <option value="9:16">9:16 Portrait</option>
                </select>
              </div>
              <div className="space-y-1">
                <label className="text-zinc-400">Default Resolution</label>
                <select
                  value={prefsForm.default_resolution}
                  onChange={(e) =>
                    setPrefsForm({
                      ...prefsForm,
                      default_resolution: e.target.value as "720p" | "1080p",
                    })
                  }
                  className="w-full rounded-xl border border-white/10 bg-[#121622] px-3 py-2 text-zinc-200"
                >
                  <option value="720p">720p</option>
                  <option value="1080p">1080p</option>
                </select>
              </div>
            </div>

            <label className="flex items-center justify-between rounded-xl border border-white/[0.07] bg-white/[0.02] px-3 py-2.5 text-xs text-zinc-300">
              <span>Enable Native Audio by Default</span>
              <input
                type="checkbox"
                checked={prefsForm.default_generate_audio}
                onChange={(e) =>
                  setPrefsForm({
                    ...prefsForm,
                    default_generate_audio: e.target.checked,
                  })
                }
                className="h-4 w-4 accent-violet-500"
              />
            </label>
          </div>
        </div>

        <button
          type="submit"
          disabled={savingPrefs}
          className="flex items-center gap-2 rounded-xl bg-gradient-to-r from-violet-600 to-blue-600 px-5 py-2.5 text-xs font-semibold text-white hover:brightness-110 disabled:opacity-50"
        >
          {savingPrefs ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
          <span>Save Theme & Video Defaults</span>
        </button>
      </form>

      {/* Generation Usage Statistics */}
      <div className="rounded-2xl border border-white/[0.08] bg-[#0b0e16] p-6 space-y-4">
        <div className="flex items-center gap-2">
          <BarChart3 className="h-4 w-4 text-violet-400" />
          <h2 className="font-display text-base font-semibold text-white">
            Generation Usage Statistics
          </h2>
        </div>
        {usageStats ? (
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-xl bg-white/[0.03] p-3.5">
              <div className="text-[11px] text-zinc-400">Total Generations</div>
              <div className="mt-1 font-mono text-xl font-bold text-white">
                {usageStats.total_generations}
              </div>
              <div className="text-[10px] text-zinc-500">
                {usageStats.completed_generations} completed • {usageStats.failed_generations} failed
              </div>
            </div>
            <div className="rounded-xl bg-white/[0.03] p-3.5">
              <div className="text-[11px] text-zinc-400">Success Rate</div>
              <div className="mt-1 font-mono text-xl font-bold text-emerald-300">
                {usageStats.success_rate_pct}%
              </div>
              <div className="text-[10px] text-zinc-500">
                {usageStats.active_generations} active now
              </div>
            </div>
            <div className="rounded-xl bg-white/[0.03] p-3.5">
              <div className="text-[11px] text-zinc-400">Total Output Clips</div>
              <div className="mt-1 font-mono text-xl font-bold text-blue-300">
                {usageStats.total_videos_output}
              </div>
              <div className="text-[10px] text-zinc-500">
                {usageStats.total_seconds_generated}s total footage
              </div>
            </div>
            <div className="rounded-xl bg-white/[0.03] p-3.5">
              <div className="text-[11px] text-zinc-400">Workspace Assets</div>
              <div className="mt-1 font-mono text-xl font-bold text-violet-300">
                {usageStats.projects_count} / {usageStats.characters_count}
              </div>
              <div className="text-[10px] text-zinc-500">
                Projects / Characters • {usageStats.exports_count} FFmpeg cuts
              </div>
            </div>
          </div>
        ) : (
          <p className="text-xs text-zinc-500">Loading usage statistics...</p>
        )}
      </div>

      {/* Vertex AI & GCS Provider Configuration */}
      <form
        onSubmit={handleSaveProvider}
        className="rounded-2xl border border-white/[0.08] bg-[#0b0e16] p-6 space-y-5"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Cloud className="h-4 w-4 text-violet-400" />
            <h2 className="font-display text-base font-semibold text-white">
              Vertex AI & GCS Provider Configuration
            </h2>
          </div>
          <div className="flex items-center gap-2">
            <span
              className={`rounded-full px-2.5 py-0.5 text-[11px] font-medium ${
                settings?.has_credentials
                  ? "bg-blue-500/15 text-blue-300"
                  : "bg-amber-500/15 text-amber-300"
              }`}
            >
              {settings?.credentials_source === "service_account_file"
                ? `SA File: ${settings.credentials_label}`
                : settings?.credentials_source === "application_default"
                ? "ADC Credentials Ready"
                : "GCP Credentials Missing"}
            </span>
            <span
              className={`rounded-full px-2.5 py-0.5 text-[11px] font-medium ${
                settings?.provider_configured
                  ? "bg-emerald-500/15 text-emerald-300"
                  : "bg-amber-500/15 text-amber-300"
              }`}
            >
              {settings?.provider_configured ? "Ready" : "Incomplete"}
            </span>
          </div>
        </div>

        {error && (
          <div className="flex items-center gap-2 rounded-xl border border-rose-500/40 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-200">
            <AlertCircle className="h-4 w-4 shrink-0 text-rose-400" />
            <span>{error}</span>
          </div>
        )}

        <div className="flex items-center justify-between rounded-xl border border-white/[0.07] bg-white/[0.02] p-3.5">
          <div>
            <div className="text-xs font-semibold text-zinc-200">
              Google Cloud Vertex AI Mode (Recommended)
            </div>
            <div className="text-[11px] text-zinc-400">
              Runs official Veo 3.1 models (veo-3.1-generate-001 & veo-3.1-fast-generate-001) with Google Cloud Storage outputs.
            </div>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={useVertexAi}
            onClick={() => setUseVertexAi((v) => !v)}
            className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors ${
              useVertexAi ? "bg-violet-600" : "bg-zinc-700"
            }`}
          >
            <span
              className={`inline-block h-5 w-5 transform rounded-full bg-white transition ${
                useVertexAi ? "translate-x-5" : "translate-x-0"
              }`}
            />
          </button>
        </div>

        {useVertexAi ? (
          <div className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-zinc-300">
                  Google Cloud Project ID
                </label>
                <input
                  type="text"
                  value={project}
                  onChange={(e) => setProject(e.target.value)}
                  placeholder="my-gcp-project-id"
                  className="w-full rounded-xl border border-white/10 bg-black/35 px-3 py-2 text-xs text-white placeholder-zinc-500 focus:border-violet-500 focus:outline-none"
                />
              </div>
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-zinc-300">Vertex AI Region</label>
                <input
                  type="text"
                  value={location}
                  onChange={(e) => setLocation(e.target.value)}
                  placeholder="us-central1"
                  className="w-full rounded-xl border border-white/10 bg-black/35 px-3 py-2 text-xs text-white placeholder-zinc-500 focus:border-violet-500 focus:outline-none"
                />
              </div>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-zinc-300">
                  Google Cloud Storage Bucket Name
                </label>
                <input
                  type="text"
                  value={gcsBucket}
                  onChange={(e) => setGcsBucket(e.target.value)}
                  placeholder="veostudio-video-outputs"
                  className="w-full rounded-xl border border-white/10 bg-black/35 px-3 py-2 text-xs text-white placeholder-zinc-500 focus:border-violet-500 focus:outline-none"
                />
              </div>
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-zinc-300">GCS Object Prefix</label>
                <input
                  type="text"
                  value={gcsPrefix}
                  onChange={(e) => setGcsPrefix(e.target.value)}
                  placeholder="veostudio"
                  className="w-full rounded-xl border border-white/10 bg-black/35 px-3 py-2 text-xs text-white placeholder-zinc-500 focus:border-violet-500 focus:outline-none"
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-medium text-zinc-300">
                Server-Side Service Account JSON Path{" "}
                <span className="text-zinc-500">(stored server-side only)</span>
              </label>
              <input
                type="text"
                value={credentialsPath}
                onChange={(e) => setCredentialsPath(e.target.value)}
                placeholder="Leave blank to keep server env/ADC..."
                className="w-full rounded-xl border border-white/10 bg-black/35 px-3 py-2 font-mono text-xs text-white placeholder-zinc-500 focus:border-violet-500 focus:outline-none"
              />
            </div>
          </div>
        ) : (
          <div className="space-y-1.5">
            <label className="flex items-center gap-2 text-xs font-medium text-zinc-300">
              <KeyRound className="h-3.5 w-3.5 text-amber-400" />
              <span>
                Gemini API Key{" "}
                {settings?.has_gemini_api_key && (
                  <span className="font-mono text-zinc-500">
                    (Current: {settings.gemini_api_key_masked})
                  </span>
                )}
              </span>
            </label>
            <div className="relative">
              <input
                type={showKey ? "text" : "password"}
                value={apiKey}
                onChange={(e) => setApiKey(e.target.value)}
                placeholder="AIza..."
                className="w-full rounded-xl border border-white/10 bg-black/35 py-2.5 pl-3.5 pr-10 font-mono text-xs text-white placeholder-zinc-500 focus:border-violet-500 focus:outline-none"
              />
              <button
                type="button"
                onClick={() => setShowKey((v) => !v)}
                className="absolute right-2.5 top-2.5 text-zinc-400 hover:text-white"
              >
                {showKey ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
          </div>
        )}

        <div className="grid gap-4 sm:grid-cols-3">
          <div className="space-y-1.5">
            <label className="text-xs font-medium text-zinc-300">Veo 3.1 Quality Model ID</label>
            <input
              type="text"
              value={qualityModel}
              onChange={(e) => setQualityModel(e.target.value)}
              className="w-full rounded-xl border border-white/10 bg-black/35 px-3 py-2 font-mono text-xs text-white focus:border-violet-500 focus:outline-none"
            />
          </div>
          <div className="space-y-1.5">
            <label className="text-xs font-medium text-zinc-300">Veo 3.1 Fast Model ID</label>
            <input
              type="text"
              value={fastModel}
              onChange={(e) => setFastModel(e.target.value)}
              className="w-full rounded-xl border border-white/10 bg-black/35 px-3 py-2 font-mono text-xs text-white focus:border-violet-500 focus:outline-none"
            />
          </div>
          <div className="space-y-1.5">
            <label className="text-xs font-medium text-zinc-300">Prompt Enhance Model</label>
            <input
              type="text"
              value={textModel}
              onChange={(e) => setTextModel(e.target.value)}
              className="w-full rounded-xl border border-white/10 bg-black/35 px-3 py-2 font-mono text-xs text-white focus:border-violet-500 focus:outline-none"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3 pt-2">
          <button
            type="submit"
            disabled={saving}
            className="flex items-center gap-2 rounded-xl bg-gradient-to-r from-violet-600 to-blue-600 px-5 py-2.5 text-xs font-semibold text-white hover:brightness-110 disabled:opacity-50"
          >
            {saving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            <span>Save Cloud Settings</span>
          </button>

          <button
            type="button"
            disabled={testing}
            onClick={handleTestConnection}
            className="flex items-center gap-2 rounded-xl border border-white/10 bg-white/[0.04] px-4 py-2.5 text-xs font-semibold text-zinc-200 hover:bg-white/10 disabled:opacity-50"
          >
            {testing ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <ShieldCheck className="h-3.5 w-3.5 text-blue-400" />
            )}
            <span>Test Vertex AI & GCS</span>
          </button>

          {storageStats && (
            <button
              type="button"
              disabled={clearingCache}
              onClick={handleClearCache}
              className="ml-auto flex items-center gap-1.5 rounded-xl border border-white/10 bg-white/[0.03] px-3.5 py-2.5 text-xs text-zinc-300 hover:bg-white/10"
            >
              <Trash2 className="h-3.5 w-3.5 text-zinc-400" />
              <span>
                Clear Cache ({formatMb(storageStats.total_bytes)})
              </span>
            </button>
          )}
        </div>

        {testResult && (
          <div
            className={`rounded-xl border p-3.5 text-xs ${
              testResult.connected
                ? "border-emerald-500/35 bg-emerald-500/10 text-emerald-200"
                : "border-rose-500/35 bg-rose-500/10 text-rose-200"
            }`}
          >
            <div className="flex items-center gap-2 font-semibold">
              {testResult.connected && <CheckCircle2 className="h-4 w-4 text-emerald-400" />}
              <span>{testResult.message}</span>
            </div>
            {testResult.models && testResult.models.length > 0 && (
              <div className="mt-2 flex flex-wrap gap-1.5">
                {testResult.models.map((m) => (
                  <span
                    key={m}
                    className="rounded-md bg-black/40 px-2 py-0.5 font-mono text-[11px]"
                  >
                    {m}
                  </span>
                ))}
              </div>
            )}
          </div>
        )}
      </form>
    </div>
  );
};
