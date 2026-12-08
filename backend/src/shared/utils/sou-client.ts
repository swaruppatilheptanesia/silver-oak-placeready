import { env } from '../../config/env';
import { AppError } from '../errors';

/**
 * Thin HTTP client for the SOU backend, authenticated by a SERVICE ACCOUNT.
 *
 * PlaceReady owns its own identities now, but SOU still owns campus-drive Events. PlaceReady reads
 * those by logging in to SOU once with a dedicated service account (env.souService*), caching the
 * returned bearer, and attaching it to every call. On a 401 the cache is cleared and a single
 * re-login + retry is attempted. There is no per-caller token forwarding.
 */

type QueryValue = string | number | boolean | undefined | null;
type Query = Record<string, QueryValue | QueryValue[]>;

let serviceToken: string | null = null;

function buildUrl(path: string, query?: Query): string {
  const base = env.souApiBaseUrl.replace(/\/$/, '');
  const suffix = path.startsWith('/') ? path : `/${path}`;
  const url = `${base}${suffix}`;
  if (!query) return url;

  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (value === undefined || value === null) continue;
    if (Array.isArray(value)) {
      for (const item of value) {
        if (item === undefined || item === null) continue;
        params.append(key, String(item));
      }
    } else {
      params.append(key, String(value));
    }
  }
  const qs = params.toString();
  return qs ? `${url}?${qs}` : url;
}

/** Log in to SOU with the service account and return (and cache) its bearer token. */
async function login(): Promise<string> {
  if (!env.souServiceEmail || !env.souServicePassword) {
    throw new AppError(
      'SOU service account is not configured (SOU_SERVICE_EMAIL/PASSWORD)',
      500,
      'SOU_SERVICE_ACCOUNT_MISSING'
    );
  }

  const url = buildUrl('/auth/login');
  let response: Response;
  try {
    response = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({
        email: env.souServiceEmail,
        password: env.souServicePassword,
        tenant_slug: env.souServiceTenantSlug,
      }),
    });
  } catch (err) {
    throw new AppError(
      `Failed to reach SOU backend: ${(err as Error).message}`,
      502,
      'SOU_UPSTREAM_UNREACHABLE'
    );
  }

  if (!response.ok) {
    throw new AppError('SOU service-account login failed', 502, 'SOU_SERVICE_LOGIN_FAILED');
  }

  const body = (await response.json().catch(() => null)) as { token?: string } | null;
  if (!body?.token) {
    throw new AppError('SOU service-account login returned no token', 502, 'SOU_SERVICE_LOGIN_FAILED');
  }
  serviceToken = body.token;
  return serviceToken;
}

async function getServiceToken(): Promise<string> {
  return serviceToken ?? (await login());
}

async function request<T>(path: string, query: Query | undefined, token: string): Promise<Response> {
  const url = buildUrl(path, query);
  try {
    return await fetch(url, {
      method: 'GET',
      headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
    });
  } catch (err) {
    throw new AppError(
      `Failed to reach SOU backend: ${(err as Error).message}`,
      502,
      'SOU_UPSTREAM_UNREACHABLE'
    );
  }
}

/**
 * GET `${SOU_API_BASE_URL}${path}` with the service-account bearer. On a 401 the cached token is
 * cleared and a single re-login + retry is attempted. On a non-2xx response, throws an AppError
 * carrying SOU's status and `{ error: { code, message } }` envelope when present.
 */
export async function souGet<T = unknown>(path: string, query?: Query): Promise<T> {
  let token = await getServiceToken();
  let response = await request<T>(path, query, token);

  if (response.status === 401) {
    serviceToken = null;
    token = await login();
    response = await request<T>(path, query, token);
  }

  let body: unknown = null;
  const text = await response.text();
  if (text) {
    try {
      body = JSON.parse(text);
    } catch {
      body = text;
    }
  }

  if (!response.ok) {
    const envelope = (body as { error?: { code?: string; message?: string } } | null)?.error;
    const code = envelope?.code || 'SOU_UPSTREAM_ERROR';
    const message = envelope?.message || `SOU backend responded with ${response.status}`;
    throw new AppError(message, response.status, code);
  }

  return body as T;
}

// ---------------------------------------------------------------------------
// Typed convenience wrappers (service-account auth; no per-caller token).
// ---------------------------------------------------------------------------

export function souGetEvents(query?: Query): Promise<unknown> {
  return souGet('/events', query);
}

export function souGetMasters(query?: Query): Promise<unknown> {
  return souGet('/masters', query);
}

export function souGetEvent(id: string): Promise<unknown> {
  return souGet(`/events/${id}`);
}

export function souGetPosting(id: string): Promise<unknown> {
  return souGet(`/postings/${id}`);
}

/** SOU admin students roster (paginated) — the drive audience pool. Service-account (tpo_admin) auth. */
export function souGetAdminStudents(query?: Query): Promise<unknown> {
  return souGet('/admin/students', query);
}

/** One SOU admin student by id — used to hydrate a drive's assigned students (name/roll/branch/cgpa). */
export function souGetAdminStudent(id: string): Promise<unknown> {
  return souGet(`/admin/students/${id}`);
}

const SOU_FILE_MAX_BYTES = 10 * 1024 * 1024;
const SOU_FILE_TIMEOUT_MS = 15_000;

/**
 * Download a file SOU serves from its public uploads mount (e.g. a resume's `/uploads/resumes/<uuid>.pdf`).
 * Relative paths resolve through `${SOU_API_BASE_URL}/uploads/...` (SOU mounts uploads publicly under /api
 * too); absolute http(s) URLs are fetched as-is. Capped at 10 MB with a 15 s timeout.
 * @throws AppError SOU_FILE_FETCH_FAILED
 */
export async function souFetchFile(fileUrl: string): Promise<Buffer> {
  const url = /^https?:\/\//i.test(fileUrl)
    ? fileUrl
    : `${env.souApiBaseUrl.replace(/\/$/, '')}${fileUrl.startsWith('/') ? fileUrl : `/${fileUrl}`}`;
  let response: Response;
  try {
    response = await fetch(url, { signal: AbortSignal.timeout(SOU_FILE_TIMEOUT_MS) });
  } catch (err) {
    throw new AppError(`Failed to download SOU file: ${(err as Error).message}`, 502, 'SOU_FILE_FETCH_FAILED');
  }
  if (!response.ok) throw new AppError(`SOU file responded with ${response.status}`, 502, 'SOU_FILE_FETCH_FAILED');
  const length = Number(response.headers.get('content-length') ?? 0);
  if (length > SOU_FILE_MAX_BYTES) throw new AppError('SOU file is too large', 502, 'SOU_FILE_FETCH_FAILED');
  const buf = Buffer.from(await response.arrayBuffer());
  if (buf.length > SOU_FILE_MAX_BYTES) throw new AppError('SOU file is too large', 502, 'SOU_FILE_FETCH_FAILED');
  return buf;
}
