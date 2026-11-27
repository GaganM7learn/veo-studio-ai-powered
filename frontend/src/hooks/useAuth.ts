import { useCallback, useEffect, useState } from "react";
import { apiFetch, setAuthToken } from "../api/client";
import { RateLimitStatus, User } from "../types";

interface MeResponse {
  authenticated: boolean;
  auth_required?: boolean;
  is_admin?: boolean;
  user: User | null;
  owner_key: string;
  rate_limit: RateLimitStatus;
}

export function useAuth() {
  const [user, setUser] = useState<User | null>(null);
  const [ownerKey, setOwnerKey] = useState<string>("anon");
  const [authRequired, setAuthRequired] = useState<boolean>(false);
  const [loading, setLoading] = useState(true);

  const refreshMe = useCallback(async () => {
    try {
      const res = await apiFetch<MeResponse>("/api/auth/me");
      setUser(res.user);
      setOwnerKey(res.owner_key || "anon");
      setAuthRequired(Boolean(res.auth_required));
      if (!res.authenticated) {
        setAuthToken(null);
      }
      return res;
    } catch {
      return null;
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    refreshMe();
  }, [refreshMe]);

  const login = useCallback(async (email: string, password: string) => {
    const res = await apiFetch<{ user: User; token?: string; rate_limit: RateLimitStatus }>(
      "/api/auth/login",
      {
        method: "POST",
        body: JSON.stringify({ email, password }),
      }
    );
    if (res.token) setAuthToken(res.token);
    setUser(res.user);
    setOwnerKey(`user:${res.user.id}`);
    return res;
  }, []);

  const register = useCallback(async (name: string, email: string, password: string) => {
    const res = await apiFetch<{ user: User; token?: string; rate_limit: RateLimitStatus }>(
      "/api/auth/register",
      {
        method: "POST",
        body: JSON.stringify({ name, email, password }),
      }
    );
    if (res.token) setAuthToken(res.token);
    setUser(res.user);
    setOwnerKey(`user:${res.user.id}`);
    return res;
  }, []);

  const logout = useCallback(async () => {
    try {
      await apiFetch("/api/auth/logout", { method: "POST" });
    } finally {
      setAuthToken(null);
      setUser(null);
    }
    await refreshMe();
  }, [refreshMe]);

  const updateProfileName = useCallback(async (name: string) => {
    const res = await apiFetch<{ user: User }>("/api/auth/profile", {
      method: "PATCH",
      body: JSON.stringify({ name }),
    });
    setUser(res.user);
    return res.user;
  }, []);

  return {
    user,
    ownerKey,
    authRequired,
    loading,
    isAuthenticated: Boolean(user),
    login,
    register,
    logout,
    updateProfileName,
    refreshMe,
  };
}
