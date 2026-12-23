import { signal } from '@angular/core';

/**
 * How the last request to the database ended: `unreachable` when nothing answered (no network),
 * `answered` when the server replied, even with an error. Null until the first request.
 */
export const lastRequest = signal<'answered' | 'unreachable' | null>(null);

/** What to do after a failed load or save. Blames the connection only when it is the cause. */
export function retryAdvice(): string {
  if (lastRequest() === 'unreachable') return 'Check your connection and try again.';
  return 'The server had a problem. Try again in a minute.';
}

/** Runs a request and records whether the server could be reached. */
export async function trackConnection(request: () => Promise<Response>): Promise<Response> {
  try {
    const response = await request();
    lastRequest.set('answered');
    return response;
  } catch (error) {
    // A cancelled request says nothing about the network.
    if (!(error instanceof DOMException && error.name === 'AbortError')) {
      lastRequest.set('unreachable');
    }
    throw error;
  }
}
