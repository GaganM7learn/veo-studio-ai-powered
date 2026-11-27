const rawApiBase = (import.meta.env.VITE_API_BASE_URL || "").trim().replace(/\/+$/, "");

/**
 * Base URL for the VeoStudio AI Flask backend.
 * Empty in local Vite dev (proxied via vite.config.ts); set to https://<cloud-run-url> on Vercel.
 */
export const API_BASE_URL = rawApiBase;

