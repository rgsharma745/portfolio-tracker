import { downloadText } from './download';

describe('downloadText', () => {
  it('creates an object URL, clicks a download link, and revokes it', () => {
    vi.useFakeTimers();
    const createUrl = vi.fn(() => 'blob:mock-url');
    const revokeUrl = vi.fn();
    vi.stubGlobal('URL', { createObjectURL: createUrl, revokeObjectURL: revokeUrl });
    const click = vi.fn();
    const link = { href: '', download: '', click } as unknown as HTMLAnchorElement;
    const createEl = vi.spyOn(document, 'createElement').mockReturnValue(link);

    downloadText('export.csv', 'a,b\n1,2', 'text/csv');

    expect(createUrl).toHaveBeenCalledTimes(1);
    expect(link.href).toBe('blob:mock-url');
    expect(link.download).toBe('export.csv');
    expect(click).toHaveBeenCalledTimes(1);

    vi.runAllTimers();
    expect(revokeUrl).toHaveBeenCalledWith('blob:mock-url');

    createEl.mockRestore();
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });
});
