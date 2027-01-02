import {
  IndmoneyHolding,
  TrackerPosition,
  compareHoldings,
  syncDifferences,
  toNanoShares,
} from './indmoney';

const held = (over: Partial<IndmoneyHolding> = {}): IndmoneyHolding => ({
  securityId: '1',
  symbol: 'SMPL',
  quantity: 1.5,
  avgPrice: 20,
  invested: 30,
  updatedAt: '2026-12-01T14:00:00Z',
  ...over,
});
const position = (symbol = 'SMPL', quantity = '1.5'): TrackerPosition => ({
  id: `id-${symbol}`,
  symbol,
  quantity,
  avgPrice: 20,
  invested: 30,
});
const compare = (
  holdings: IndmoneyHolding[],
  positions: TrackerPosition[],
  trades: [string, string][] = [],
) => compareHoldings(holdings, positions, new Map(trades));

describe('toNanoShares', () => {
  it('reads numbers and decimal text alike, rounding at nine decimals', () => {
    expect(toNanoShares(0.1 + 0.2)).toBe(300_000_000n);
    expect(toNanoShares('0.300000000000')).toBe(300_000_000n);
    expect(toNanoShares('1.0000000005')).toBe(1_000_000_001n);
    expect(toNanoShares('-2')).toBe(-2_000_000_000n);
    expect(toNanoShares(1e-9)).toBe(1n);
    expect(toNanoShares('')).toBeNull();
    expect(toNanoShares('1e5')).toBeNull();
  });
});

describe('compareHoldings', () => {
  it('matches equal fractional quantities without floating-point noise', () => {
    const result = compare([held({ quantity: 0.1 + 0.2 })], [position('SMPL', '0.3')]);
    expect(result).toMatchObject({ matched: 1, review: 0, trackerHasMore: false });
    expect(result.rows[0]).toMatchObject({ status: 'matched', difference: 0, notes: [] });
  });

  it('shows the smallest difference, with its direction', () => {
    const less = compare([held()], [position('SMPL', '1.500000001')]);
    expect(less.rows[0]).toMatchObject({ status: 'mismatch', difference: -1e-9 });
    expect(less.trackerHasMore).toBe(true);
    const more = compare([held({ quantity: 2 })], [position()]);
    expect(more.rows[0]).toMatchObject({ status: 'mismatch', difference: 0.5 });
    expect(more.trackerHasMore).toBe(false);
  });

  it('lists positions on one side only, with rows to review first', () => {
    const { rows, matched, review, trackerHasMore } = compare(
      [held(), held({ securityId: '2', symbol: 'ZNEW', quantity: 7 })],
      [position(), position('ZOLD', '4')],
    );
    expect(rows.map(({ symbol, status }) => [symbol, status])).toEqual([
      ['ZNEW', 'broker-only'],
      ['ZOLD', 'tracker-only'],
      ['SMPL', 'matched'],
    ]);
    expect({ matched, review, trackerHasMore }).toEqual({
      matched: 1,
      review: 2,
      trackerHasMore: true,
    });
  });

  it('flags a possible ticker change instead of a missing holding', () => {
    const { rows, trackerHasMore } = compare([held({ symbol: 'SMPLN' })], [position('SMPLO')]);
    expect(rows.map(({ status }) => status)).toEqual(['ambiguous', 'ambiguous']);
    expect(rows[0].notes[0]).toContain('SMPLO');
    expect(trackerHasMore).toBe(false);
  });

  it('pairs share classes written differently and says so', () => {
    const { rows } = compare([held({ symbol: 'SMPL.B' })], [position('SMPL-B')]);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ status: 'matched' });
    expect(rows[0].notes).toEqual(['The tracker lists it as SMPL-B.']);
  });

  it('does not pair a ticker that appears twice', () => {
    const { rows } = compare([held(), held({ securityId: '2' })], [position()]);
    expect(rows.map(({ status }) => status)).toEqual(['ambiguous', 'ambiguous', 'ambiguous']);
    expect(new Set(rows.map(({ key }) => key)).size).toBe(3);
  });

  it('flags shares INDmoney updated before the latest trade, by the date in India', () => {
    const at = (updatedAt: string | null, trade: string) =>
      compare([held({ updatedAt })], [position()], [['SMPL', trade]]).rows[0].notes;
    expect(at('2026-12-01T14:00:00Z', '2026-12-02')[0]).toContain('latest trade');
    // 1 December in New York is already 2 December in India.
    expect(at('2026-12-01T19:00:00Z', '2026-12-02')).toEqual([]);
    expect(at('2026-12-02T14:00:00Z', '2026-12-02')).toEqual([]);
    expect(at(null, '2026-12-02')[0]).toContain('no update time');
  });

  it('asks for a check when a quantity cannot be read', () => {
    expect(compare([held()], [position('SMPL', 'x')]).rows[0].status).toBe('ambiguous');
  });
});

describe('syncDifferences', () => {
  const at = (symbol: string, quantity: number, portfolio_id = 'me') => ({
    portfolio_id,
    symbol,
    quantity,
  });

  it('lists tickers whose shares differ or are on one side only', () => {
    const synced = [at('SMPL.B', 1.1), at('SMPLA', 2), at('SMPLNEW', 1)];
    const trades = [at('SMPL-B', 1.1), at('SMPLA', 3), at('SMPLOLD', 4)];
    expect(syncDifferences(synced, trades)).toEqual(['SMPLA', 'SMPLNEW', 'SMPLOLD']);
    expect(syncDifferences(trades, trades)).toEqual([]);
  });

  it('ignores gaps too small to see in the lists, also on one side only', () => {
    const synced = [at('SMPL', 1.123456789), at('SMPLDUST', 0.000001), at('SMPLA', 2.0002)];
    const trades = [at('SMPL', 1.12346), at('SMPLA', 2), at('SMPLLEFT', 0.0001)];
    expect(syncDifferences(synced, trades)).toEqual(['SMPLA']);
    expect(syncDifferences(trades, synced)).toEqual(['SMPLA']);
  });

  it('compares within each portfolio', () => {
    expect(syncDifferences([at('SMPL', 1, 'a')], [at('SMPL', 1, 'b')])).toEqual(['SMPL']);
  });
});
