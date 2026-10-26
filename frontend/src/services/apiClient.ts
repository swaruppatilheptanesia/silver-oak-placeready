/**
 * Central API client with JWT token management + automatic refresh.
 * Copied from the portal frontend (single-flight refresh, sessionStorage tokens,
 * ApiResponse<T> envelope) so the PlaceReady console shares the exact auth behaviour.
 */

export interface ApiResponse<T> {
  data: T;
  error: string | null;
  status: number;
}

class TokenManager {
  private accessToken: string | null = null;
  private refreshToken: string | null = null;

  constructor() {
    this.accessToken = sessionStorage.getItem("access_token");
    this.refreshToken = sessionStorage.getItem("refresh_token");
  }

  getAccessToken(): string | null {
    return this.accessToken;
  }

  getRefreshToken(): string | null {
    return this.refreshToken;
  }

  setTokens(accessToken: string, refreshToken: string) {
    this.accessToken = accessToken;
    this.refreshToken = refreshToken;
    sessionStorage.setItem("access_token", accessToken);
    sessionStorage.setItem("refresh_token", refreshToken);
  }

  clear() {
    this.accessToken = null;
    this.refreshToken = null;
    sessionStorage.removeItem("access_token");
    sessionStorage.removeItem("refresh_token");
  }
}

export const tokenManager = new TokenManager();

// Base origin for the `apiClient` (auth + any SOU-only shared reads). With independent PlaceReady
// auth, `VITE_API_BASE_URL` now points at the PlaceReady backend, so auth is PlaceReady-owned.
const SOU_BASE_URL = import.meta.env.VITE_API_BASE_URL || "/api";
// Standalone PlaceReady service — all /pr/* endpoints. Falls back to the base above if unset.
const PR_BASE_URL = import.meta.env.VITE_PR_API_BASE_URL || SOU_BASE_URL;
// Auth now lives on PlaceReady. `apiClient` targets this origin so login/refresh/me/logout hit
// PlaceReady's own auth (identical response shapes). When both env vars point at PlaceReady (the
// intended config), this equals PR_BASE_URL and the two clients share one origin.
const AUTH_BASE_URL = PR_BASE_URL;

let isRefreshing = false;
let refreshPromise: Promise<boolean> | null = null;

async function attemptRefresh(): Promise<boolean> {
  const rt = tokenManager.getRefreshToken();
  if (!rt) return false;
  try {
    const response = await fetch(`${AUTH_BASE_URL}/auth/refresh`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ refresh_token: rt }),
    });
    if (!response.ok) {
      tokenManager.clear();
      return false;
    }
    const data = await response.json();
    tokenManager.setTokens(data.token, data.refresh_token);
    return true;
  } catch {
    tokenManager.clear();
    return false;
  }
}

function refreshWithLock(): Promise<boolean> {
  if (isRefreshing && refreshPromise) return refreshPromise;
  isRefreshing = true;
  refreshPromise = attemptRefresh().finally(() => {
    isRefreshing = false;
    refreshPromise = null;
  });
  return refreshPromise;
}

class ApiClient {
  /** @param baseUrl origin+prefix this client targets (SOU portal or the PlaceReady service). */
  constructor(private readonly baseUrl: string) {}

  private async request<T>(
    method: string,
    path: string,
    body?: unknown,
    isRetry = false,
  ): Promise<ApiResponse<T>> {
    const url = `${this.baseUrl}${path}`;
    const token = tokenManager.getAccessToken();

    const headers: Record<string, string> = { "Content-Type": "application/json" };
    if (token) headers["Authorization"] = `Bearer ${token}`;

    try {
      const response = await fetch(url, {
        method,
        headers,
        body: body ? JSON.stringify(body) : undefined,
      });

      const isPublicAuthEndpoint =
        path.startsWith("/auth/login") || path.startsWith("/auth/refresh");

      if (response.status === 401 && !isRetry && !isPublicAuthEndpoint) {
        const refreshed = await refreshWithLock();
        if (refreshed) return this.request<T>(method, path, body, true);
        window.dispatchEvent(new CustomEvent("auth:session-expired"));
        return { data: null as T, error: "Session expired", status: 401 };
      }

      const text = await response.text();
      let data: T;
      try {
        data = text ? JSON.parse(text) : (null as T);
      } catch {
        return {
          data: null as T,
          error: `Server returned non-JSON response (status ${response.status})`,
          status: response.status,
        };
      }
      return { data, error: null, status: response.status };
    } catch (err) {
      const message = err instanceof Error ? err.message : "Unknown API error";
      return { data: null as T, error: message, status: 0 };
    }
  }

  /**
   * Multipart upload (FormData). Mirrors request() (401 single-flight refresh, ApiResponse
   * envelope) but lets the browser set the multipart Content-Type boundary itself.
   */
  async postMultipart<T>(path: string, form: FormData, isRetry = false): Promise<ApiResponse<T>> {
    const url = `${this.baseUrl}${path}`;
    const token = tokenManager.getAccessToken();
    const headers: Record<string, string> = {};
    if (token) headers["Authorization"] = `Bearer ${token}`;
    try {
      const response = await fetch(url, { method: "POST", headers, body: form });
      if (response.status === 401 && !isRetry) {
        const refreshed = await refreshWithLock();
        if (refreshed) return this.postMultipart<T>(path, form, true);
        window.dispatchEvent(new CustomEvent("auth:session-expired"));
        return { data: null as T, error: "Session expired", status: 401 };
      }
      const text = await response.text();
      let data: T;
      try {
        data = text ? JSON.parse(text) : (null as T);
      } catch {
        return {
          data: null as T,
          error: `Server returned non-JSON response (status ${response.status})`,
          status: response.status,
        };
      }
      return { data, error: null, status: response.status };
    } catch (err) {
      const message = err instanceof Error ? err.message : "Unknown API error";
      return { data: null as T, error: message, status: 0 };
    }
  }

  /**
   * Binary GET (PDF downloads). Same auth + 401 refresh as request(); on success `data` is the Blob and
   * `filename` comes from Content-Disposition. Error bodies are JSON and parsed into `error`/`data`.
   */
  async getBlob(path: string, isRetry = false): Promise<ApiResponse<Blob> & { filename: string | null; body?: unknown }> {
    const url = `${this.baseUrl}${path}`;
    const token = tokenManager.getAccessToken();
    const headers: Record<string, string> = {};
    if (token) headers["Authorization"] = `Bearer ${token}`;
    try {
      const response = await fetch(url, { headers });
      if (response.status === 401 && !isRetry) {
        const refreshed = await refreshWithLock();
        if (refreshed) return this.getBlob(path, true);
        window.dispatchEvent(new CustomEvent("auth:session-expired"));
        return { data: null as unknown as Blob, error: "Session expired", status: 401, filename: null };
      }
      if (!response.ok) {
        const text = await response.text();
        let body: unknown = null;
        try {
          body = text ? JSON.parse(text) : null;
        } catch {
          /* non-JSON error body */
        }
        const msg = (body as { error?: { message?: string } } | null)?.error?.message ?? `Request failed (status ${response.status})`;
        return { data: null as unknown as Blob, error: msg, status: response.status, filename: null, body };
      }
      const cd = response.headers.get("Content-Disposition") ?? "";
      const filename = /filename="?([^";]+)"?/i.exec(cd)?.[1] ?? null;
      return { data: await response.blob(), error: null, status: response.status, filename };
    } catch (err) {
      const message = err instanceof Error ? err.message : "Unknown API error";
      return { data: null as unknown as Blob, error: message, status: 0, filename: null };
    }
  }

  get<T>(path: string) {
    return this.request<T>("GET", path);
  }
  post<T>(path: string, body: unknown) {
    return this.request<T>("POST", path, body);
  }
  put<T>(path: string, body: unknown) {
    return this.request<T>("PUT", path, body);
  }
  patch<T>(path: string, body: unknown) {
    return this.request<T>("PATCH", path, body);
  }
  delete<T>(path: string) {
    return this.request<T>("DELETE", path);
  }
}

/** Auth client — login/refresh/logout/me on the PlaceReady backend. Also used for any SOU-only reads. */
export const apiClient = new ApiClient(AUTH_BASE_URL);
/** PlaceReady service client — all /pr/* endpoints. Shares the token manager + single-flight refresh. */
export const prApiClient = new ApiClient(PR_BASE_URL);
export default ApiClient;
