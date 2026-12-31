// The Supabase session check, saved connections and body parsing shared by /api/kite and /api/cams.
import { error } from './http';

const TIMEOUT_MS = 10_000;

/**
 * Null when the Supabase session is valid, otherwise the response to send. `area` starts the
 * log lines, which carry status codes only.
 */
export async function checkSession(
  area: string,
  supabaseUrl: string,
  anonKey: string,
  token: string,
  doFetch: typeof fetch,
): Promise<Response | null> {
  try {
    const resp = await doFetch(`${supabaseUrl.replace(/\/$/, '')}/auth/v1/user`, {
      headers: { apikey: anonKey, Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (resp.ok) return null;
    if (resp.status === 401 || resp.status === 403) return error(401, 'Sign in again');
    console.error(`${area}: session check failed with ${resp.status}`);
  } catch {
    console.error(`${area}: session check request failed`);
  }
  return error(502, 'Could not check your sign-in');
}

/** The owner's Supabase REST API, called with the owner's own token, so RLS applies. */
export interface OwnerApi {
  area: string;
  url: string;
  anonKey: string;
  token: string;
  doFetch: typeof fetch;
}

/** GET, or POST when there is a body. */
export function callOwnerApi(api: OwnerApi, path: string, body?: object): Promise<Response> {
  return api.doFetch(`${api.url.replace(/\/$/, '')}/rest/v1/${path}`, {
    method: body ? 'POST' : 'GET',
    headers: {
      apikey: api.anonKey,
      Authorization: `Bearer ${api.token}`,
      ...(body ? { 'Content-Type': 'application/json' } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
}

/**
 * What the owner saved in Settings › Connections, or the response to send when it could not be
 * read. A failed read never falls back to the old Cloudflare settings, which may be out of date;
 * only a database without migration 0057 (404) counts as nothing saved.
 */
export async function savedConnections<T>(
  api: OwnerApi,
  table: 'kite_accounts' | 'cams_investors',
  columns: string,
): Promise<T[] | Response> {
  try {
    const resp = await callOwnerApi(api, `${table}?select=${columns}&order=created_at`);
    if (resp.ok) return (await resp.json()) as T[];
    if (resp.status === 404) return [];
    console.error(`${api.area}: reading the connections failed with ${resp.status}`);
  } catch {
    console.error(`${api.area}: reading the connections failed`);
  }
  return error(502, 'Could not read your connections. Try again.');
}

/** The JSON object in the request body, or null. */
export async function readBody(request: Request): Promise<Record<string, unknown> | null> {
  try {
    const body: unknown = await request.json();
    return typeof body === 'object' && body !== null ? (body as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}
