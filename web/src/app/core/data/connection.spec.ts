import { lastRequest, retryAdvice, trackConnection } from './connection';

describe('trackConnection', () => {
  beforeEach(() => lastRequest.set(null));

  it('blames the server when it answered, even with an error', async () => {
    const response = new Response(null, { status: 500 });
    expect(await trackConnection(() => Promise.resolve(response))).toBe(response);
    expect(retryAdvice()).toBe('The server had a problem. Try again in a minute.');
  });

  it('blames the connection only when nothing answered', async () => {
    const failed = trackConnection(() => Promise.reject(new TypeError('Failed to fetch')));
    await expect(failed).rejects.toThrow('Failed to fetch');
    expect(retryAdvice()).toBe('Check your connection and try again.');
  });

  it('ignores cancelled requests', async () => {
    const aborted = trackConnection(() => Promise.reject(new DOMException('', 'AbortError')));
    await expect(aborted).rejects.toThrow();
    expect(lastRequest()).toBeNull();
  });
});
