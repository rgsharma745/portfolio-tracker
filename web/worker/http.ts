// Small response and request helpers shared by the Worker's /api routes.

/** The Supabase access token from `Authorization: Bearer …`, or null. */
export function bearer(request: Request): string | null {
  const header = request.headers.get('Authorization') ?? '';
  const match = /^Bearer\s+(\S+)$/i.exec(header);
  return match ? match[1] : null;
}

/** `{ status: 'error', message }` with no-store headers. */
export function error(
  status: number,
  message: string,
  headers: Record<string, string> = {},
): Response {
  return json(status, { status: 'error', message }, headers);
}

export function json(
  status: number,
  body: unknown,
  headers: Record<string, string> = {},
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      ...headers,
    },
  });
}
