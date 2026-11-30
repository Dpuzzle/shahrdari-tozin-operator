import axios, { type AxiosRequestConfig } from "axios";
import https from "https";

function normalizeBase(url: string): string {
  return url.endsWith("/") ? url : `${url}/`;
}

/**
 * Resolve the Django base URL on the server.
 *
 * `NEXT_PUBLIC_SERVER_URL` is also used by the browser. It may be a relative
 * path (for example `/api`) when the operator app is served behind the same
 * reverse proxy as Django. Server-side code cannot use a relative URL, so we
 * fall back to `DJANGO_SERVER_URL` (or localhost in development).
 */
export function getBackendBase(): string {
  const explicit =
    process.env.DJANGO_SERVER_URL ||
    process.env.SERVER_URL ||
    process.env.NEXT_PUBLIC_SERVER_URL ||
    "/api";

  if (/^https?:\/\//i.test(explicit)) {
    return normalizeBase(explicit);
  }

  const origin = process.env.DJANGO_ORIGIN || "http://127.0.0.1:8000";
  return new URL(explicit.replace(/^\/+/, ""), normalizeBase(origin)).toString();
}

export function backendUrl(pathname: string): string {
  if (/^https?:\/\//i.test(pathname)) return pathname;
  return new URL(pathname.replace(/^\/+/, ""), getBackendBase()).toString();
}

export function backendOrigin(): string {
  try {
    return new URL(getBackendBase()).origin;
  } catch {
    return getBackendBase();
  }
}

export function authHeaders(
  authorization?: string | null,
): Record<string, string> {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
  };
  if (authorization) headers.Authorization = authorization;
  return headers;
}

const TIMEOUT_MS = Number(process.env.DJANGO_TIMEOUT_MS || 8000);

export const backendClient = axios.create({ timeout: TIMEOUT_MS });

export async function backendRequest<T = any>(
  config: AxiosRequestConfig,
): Promise<import("axios").AxiosResponse<T>> {
  const url = config.url ? backendUrl(config.url) : getBackendBase();

  return backendClient.request<T>({
    ...config,
    url,
    validateStatus: () => true,
    ...(url.startsWith("https://")
      ? { httpsAgent: new https.Agent({ rejectUnauthorized: false }) }
      : {}),
  });
}

/**
 * Lightweight connectivity check. `/status/` is unauthenticated on Django; if
 * it is not exposed we fall back to an authenticated endpoint.
 */
export async function pingBackend(
  authorization?: string | null,
): Promise<boolean> {
  try {
    const res = await backendClient.get(`${backendOrigin()}/status/`, {
      timeout: 4000,
      validateStatus: () => true,
    });
    if (res.status >= 200 && res.status < 400) return true;
  } catch {
    // fall through to the authenticated probe
  }

  try {
    const res = await backendRequest({
      url: "Action/712daa/",
      method: "GET",
      headers: authHeaders(authorization),
      timeout: 4000,
    });
    return res.status > 0 && res.status < 500;
  } catch {
    return false;
  }
}
