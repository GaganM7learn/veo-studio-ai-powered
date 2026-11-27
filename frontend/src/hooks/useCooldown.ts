import { useCallback, useEffect, useRef, useState } from "react";
import { apiFetch } from "../api/client";
import { RateLimitStatus } from "../types";

const STORAGE_KEY = "veostudio_rate_limit_snapshot_v1";
const CHANNEL_NAME = "veostudio-rate-limit";

interface PersistedSnapshot {
  identityKey?: string;
  expiresAtMs: number;
  cooldownSeconds: number;
  activeJobs: number;
  maxSimultaneousJobs: number;
  maxOutputsPerRequest: number;
  dailyUsed: number;
  dailyLimit: number;
  storeBackend: string;
  updatedAt: number;
}

const DEFAULT_STATUS: RateLimitStatus = {
  cooldown_active: false,
  cooldown_seconds: 30,
  remaining_seconds: 0,
  cooldown_expires_at: null,
  server_time: new Date().toISOString(),
  active_jobs: 0,
  max_simultaneous_jobs: 2,
  max_outputs_per_request: 4,
  daily_used: 0,
  daily_limit: 25,
  daily_remaining: 25,
  store_backend: "sqlite-atomic",
};

function readLocalSnapshot(): PersistedSnapshot | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as PersistedSnapshot;
    if (typeof parsed.expiresAtMs !== "number") return null;
    return parsed;
  } catch {
    return null;
  }
}

export function useCooldown(identityKey: string) {
  const initialSnap = readLocalSnapshot();
  const [expiresAtMs, setExpiresAtMs] = useState<number>(() =>
    initialSnap && initialSnap.expiresAtMs > Date.now() ? initialSnap.expiresAtMs : 0
  );
  const [status, setStatus] = useState<RateLimitStatus>(() => {
    if (!initialSnap) return DEFAULT_STATUS;
    const rem = Math.max(0, Math.ceil((initialSnap.expiresAtMs - Date.now()) / 1000));
    return {
      ...DEFAULT_STATUS,
      cooldown_active: rem > 0,
      cooldown_seconds: initialSnap.cooldownSeconds || 30,
      remaining_seconds: rem,
      cooldown_expires_at: rem > 0 ? new Date(initialSnap.expiresAtMs).toISOString() : null,
      active_jobs: initialSnap.activeJobs ?? 0,
      max_simultaneous_jobs: initialSnap.maxSimultaneousJobs ?? 2,
      max_outputs_per_request: initialSnap.maxOutputsPerRequest ?? 4,
      daily_used: initialSnap.dailyUsed ?? 0,
      daily_limit: initialSnap.dailyLimit ?? 25,
      daily_remaining: Math.max(0, (initialSnap.dailyLimit ?? 25) - (initialSnap.dailyUsed ?? 0)),
      store_backend: initialSnap.storeBackend || "sqlite-atomic",
    };
  });
  const [remainingSeconds, setRemainingSeconds] = useState<number>(() => {
    if (!initialSnap) return 0;
    return Math.max(0, Math.ceil((initialSnap.expiresAtMs - Date.now()) / 1000));
  });

  const channelRef = useRef<BroadcastChannel | null>(null);
  const statusRef = useRef(status);
  statusRef.current = status;

  const persistAndBroadcast = useCallback((snap: PersistedSnapshot, broadcast = true) => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(snap));
    } catch {
      // Ignore storage quota errors
    }
    if (broadcast && channelRef.current) {
      try {
        channelRef.current.postMessage(snap);
      } catch {
        // Ignore broadcast error
      }
    }
  }, []);

  const applyServerRateLimit = useCallback(
    (rl: RateLimitStatus, broadcast = true) => {
      const serverNowMs = rl.server_time ? Date.parse(rl.server_time) : Date.now();
      const clockDelta = Number.isFinite(serverNowMs) ? Date.now() - serverNowMs : 0;

      let nextExpiresAtMs = 0;
      if (rl.cooldown_expires_at) {
        const parsedExp = Date.parse(rl.cooldown_expires_at);
        if (Number.isFinite(parsedExp)) {
          nextExpiresAtMs = parsedExp + clockDelta;
        }
      } else if (rl.remaining_seconds > 0) {
        nextExpiresAtMs = Date.now() + rl.remaining_seconds * 1000;
      }

      const nextRem =
        nextExpiresAtMs > Date.now()
          ? Math.max(1, Math.ceil((nextExpiresAtMs - Date.now()) / 1000))
          : 0;

      setExpiresAtMs(nextExpiresAtMs);
      setRemainingSeconds(nextRem);
      setStatus({
        ...rl,
        remaining_seconds: nextRem,
        cooldown_active: nextRem > 0,
      });

      persistAndBroadcast(
        {
          identityKey,
          expiresAtMs: nextExpiresAtMs,
          cooldownSeconds: rl.cooldown_seconds,
          activeJobs: rl.active_jobs,
          maxSimultaneousJobs: rl.max_simultaneous_jobs,
          maxOutputsPerRequest: rl.max_outputs_per_request,
          dailyUsed: rl.daily_used,
          dailyLimit: rl.daily_limit,
          storeBackend: rl.store_backend,
          updatedAt: Date.now(),
        },
        broadcast
      );
    },
    [identityKey, persistAndBroadcast]
  );

  const syncFromServer = useCallback(async () => {
    try {
      const data = await apiFetch<RateLimitStatus>("/api/rate-limit/status");
      applyServerRateLimit(data, false);
    } catch {
      // Retain existing local countdown if offline briefly
    }
  }, [applyServerRateLimit]);

  // Triggered when receiving 429 from backend even if client snapshot was stale
  const applyCooldownHint = useCallback(
    (seconds: number, expiresIso?: string | null, rl?: RateLimitStatus) => {
      if (rl) {
        applyServerRateLimit(rl, true);
        return;
      }
      const nextExp = expiresIso ? Date.parse(expiresIso) : Date.now() + seconds * 1000;
      const safeExp = Number.isFinite(nextExp) ? nextExp : Date.now() + seconds * 1000;
      const rem = Math.max(0, Math.ceil((safeExp - Date.now()) / 1000));
      const cur = statusRef.current;
      setExpiresAtMs(safeExp);
      setRemainingSeconds(rem);
      setStatus((prev) => ({
        ...prev,
        cooldown_active: rem > 0,
        remaining_seconds: rem,
        cooldown_expires_at: new Date(safeExp).toISOString(),
      }));
      persistAndBroadcast(
        {
          identityKey,
          expiresAtMs: safeExp,
          cooldownSeconds: cur.cooldown_seconds,
          activeJobs: cur.active_jobs,
          maxSimultaneousJobs: cur.max_simultaneous_jobs,
          maxOutputsPerRequest: cur.max_outputs_per_request,
          dailyUsed: cur.daily_used,
          dailyLimit: cur.daily_limit,
          storeBackend: cur.store_backend,
          updatedAt: Date.now(),
        },
        true
      );
    },
    [applyServerRateLimit, identityKey, persistAndBroadcast]
  );

  // Sync on mount, identity switch, tab focus, and across browser tabs
  useEffect(() => {
    syncFromServer();

    const applyIncomingSnapshot = (snap: PersistedSnapshot) => {
      if (!snap || typeof snap.expiresAtMs !== "number") return;
      if (snap.identityKey && snap.identityKey !== identityKey && identityKey !== "anon") {
        // Different authenticated identity: re-query authoritative server status
        syncFromServer();
        return;
      }
      const rem = Math.max(0, Math.ceil((snap.expiresAtMs - Date.now()) / 1000));
      setExpiresAtMs(snap.expiresAtMs);
      setRemainingSeconds(rem);
      setStatus((prev) => ({
        ...prev,
        cooldown_active: rem > 0,
        cooldown_seconds: snap.cooldownSeconds || prev.cooldown_seconds,
        remaining_seconds: rem,
        active_jobs: snap.activeJobs ?? prev.active_jobs,
        daily_used: snap.dailyUsed ?? prev.daily_used,
        daily_remaining: Math.max(0, (snap.dailyLimit ?? prev.daily_limit) - (snap.dailyUsed ?? prev.daily_used)),
      }));
    };

    if (typeof BroadcastChannel !== "undefined") {
      const ch = new BroadcastChannel(CHANNEL_NAME);
      channelRef.current = ch;
      ch.onmessage = (ev: MessageEvent<PersistedSnapshot>) => applyIncomingSnapshot(ev.data);
    }

    const onStorage = (e: StorageEvent) => {
      if (e.key === STORAGE_KEY && e.newValue) {
        try {
          applyIncomingSnapshot(JSON.parse(e.newValue) as PersistedSnapshot);
        } catch {
          // Ignore malformed storage payload
        }
      }
    };

    const onVisibility = () => {
      if (document.visibilityState === "visible") {
        syncFromServer();
      }
    };

    window.addEventListener("storage", onStorage);
    document.addEventListener("visibilitychange", onVisibility);

    return () => {
      window.removeEventListener("storage", onStorage);
      document.removeEventListener("visibilitychange", onVisibility);
      if (channelRef.current) {
        channelRef.current.close();
        channelRef.current = null;
      }
    };
  }, [identityKey, syncFromServer]);

  // 250ms tick ensures exact 1-second visible countdown updates with zero drift
  useEffect(() => {
    if (expiresAtMs <= Date.now()) {
      if (remainingSeconds !== 0) {
        setRemainingSeconds(0);
        setStatus((prev) => ({ ...prev, cooldown_active: false, remaining_seconds: 0 }));
      }
      return;
    }

    const interval = window.setInterval(() => {
      const rem = Math.max(0, Math.ceil((expiresAtMs - Date.now()) / 1000));
      setRemainingSeconds(rem);
      setStatus((prev) =>
        prev.remaining_seconds === rem
          ? prev
          : { ...prev, cooldown_active: rem > 0, remaining_seconds: rem }
      );
      if (rem === 0) {
        setExpiresAtMs(0);
        syncFromServer();
      }
    }, 250);

    return () => window.clearInterval(interval);
  }, [expiresAtMs, remainingSeconds, syncFromServer]);

  const cooldownActive = remainingSeconds > 0;
  const concurrentLimitReached = status.active_jobs >= status.max_simultaneous_jobs;
  const dailyLimitReached = status.daily_used >= status.daily_limit;

  return {
    status,
    remainingSeconds,
    cooldownActive,
    concurrentLimitReached,
    dailyLimitReached,
    isBlocked: cooldownActive || concurrentLimitReached || dailyLimitReached,
    applyServerRateLimit,
    applyCooldownHint,
    syncFromServer,
  };
}
