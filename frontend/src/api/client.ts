import { API_BASE_URL } from "../config";
import { RateLimitStatus } from "../types";

const AUTH_SESSION_TOKEN_KEY = "veostudio_session_token_v1";

export function setAuthToken(token: string | null) {
  try {
    if (token) {
      sessionStorage.setItem(AUTH_SESSION_TOKEN_KEY, token);
    } else {
      sessionStorage.removeItem(AUTH_SESSION_TOKEN_KEY);
    }
  } catch {
    // Ignore storage unavailability
  }
}

export function getAuthToken(): string | null {
  try {
    return sessionStorage.getItem(AUTH_SESSION_TOKEN_KEY);
  } catch {
    return null;
  }
}

export function apiUrl(path: string): string {
  if (!path) return path;
  if (path.startsWith("http://") || path.startsWith("https://")) {
    return path;
  }
  const normalized = path.startsWith("/") ? path : `/${path}`;
  return API_BASE_URL ? `${API_BASE_URL}${normalized}` : normalized;
}

/**
 * Resolve a protected backend video/image/audio/download URL,
 * prepending API_BASE_URL (when deployed on Vercel) and attaching the signed capability token (`?mt=`).
 */
export function resolveMediaUrl(
  path: string | null | undefined,
  mediaToken?: string | null,
  absolute = false
): string {
  if (!path) return "";
  let full = apiUrl(path);
  if (mediaToken && !full.includes("mt=")) {
    const sep = full.includes("?") ? "&" : "?";
    full = `${full}${sep}mt=${encodeURIComponent(mediaToken)}`;
  }
  if (absolute && !full.startsWith("http://") && !full.startsWith("https://")) {
    full = `${window.location.origin}${full}`;
  }
  return full;
}

export class ApiError extends Error {
  status: number;
  code?: string;
  fields?: Record<string, string>;
  remainingSeconds?: number;
  cooldownExpiresAt?: string | null;
  rateLimit?: RateLimitStatus;

  constructor(
    message: string,
    status: number,
    payload?: {
      code?: string;
      fields?: Record<string, string>;
      remaining_seconds?: number;
      cooldown_expires_at?: string | null;
      rate_limit?: RateLimitStatus;
    }
  ) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = payload?.code;
    this.fields = payload?.fields;
    this.remainingSeconds = payload?.remaining_seconds;
    this.cooldownExpiresAt = payload?.cooldown_expires_at;
    this.rateLimit = payload?.rate_limit;
  }
}

export async function apiRawFetch(url: string, init: RequestInit = {}): Promise<Response> {
  const isFormData = init.body instanceof FormData;
  const headers: Record<string, string> = {
    ...(init.headers as Record<string, string> | undefined),
  };
  if (!isFormData && !headers["Content-Type"]) {
    headers["Content-Type"] = "application/json";
  }
  const token = getAuthToken();
  if (token && !headers["Authorization"]) {
    headers["Authorization"] = `Bearer ${token}`;
  }

  return fetch(apiUrl(url), {
    ...init,
    headers,
    credentials: "include",
  });
}

export async function apiFetch<T>(url: string, init: RequestInit = {}): Promise<T> {
  const response = await apiRawFetch(url, init);

  const text = await response.text();
  let data: any = {};
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = { error: text };
    }
  }

  if (!response.ok) {
    if (response.status === 401 && data?.code === "AUTH_REQUIRED") {
      setAuthToken(null);
    }
    throw new ApiError(
      data?.error || `Request failed with HTTP ${response.status}`,
      response.status,
      data
    );
  }

  return data as T;
}
