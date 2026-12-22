import { lastSyncedAt, parseLastSyncs } from './last-sync';

const good = { at: '2026-12-22T05:00:00.000Z', portfolioId: 'p1', holdings: 3, deleted: 0 };

describe('parseLastSyncs', () => {
  it('keeps only well-formed entries; the counts are optional', () => {
    const { at, portfolioId } = good;
    expect(parseLastSyncs(null)).toEqual({});
    expect(parseLastSyncs([good])).toEqual({});
    expect(
      parseLastSyncs({
        a1: good,
        a2: { ...good, at: 'yesterday' },
        a3: { at, portfolioId, holdings: '3' },
        a4: null,
        a5: { at },
      }),
    ).toEqual({ a1: good, a3: { at, portfolioId } });
  });
});

describe('lastSyncedAt', () => {
  it('is the latest import into the portfolio, and nothing for All', () => {
    const later = { ...good, at: '2026-12-23T05:00:00.000Z' };
    const syncs = { a1: good, a2: later, a3: { ...good, portfolioId: 'p2' } };
    expect(lastSyncedAt(syncs, 'p1')).toBe(later.at);
    expect(lastSyncedAt(syncs, 'p2')).toBe(good.at);
    expect(lastSyncedAt(syncs, 'p3')).toBeNull();
    expect(lastSyncedAt(syncs, null)).toBeNull();
  });
});
