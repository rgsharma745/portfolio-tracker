// The Supabase session check and body parsing shared by /api/kite and /api/cams.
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

/** The JSON object in the request body, or null. */
export async function readBody(request: Request): Promise<Record<string, unknown> | null> {
  try {
    const body: unknown = await request.json();
    return typeof body === 'object' && body !== null ? (body as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}
