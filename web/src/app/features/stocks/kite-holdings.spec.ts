import { describe, expect, it } from 'vitest';
import type { KiteHolding } from '../../core/data/kite.service';
import { kiteToImportRows } from './kite-holdings';

function holding(overrides: Partial<KiteHolding> = {}): KiteHolding {
  return {
    tradingsymbol: 'SMPL',
    exchange: 'NSE',
    isin: 'INE000A01010',
    quantity: 10,
    t1_quantity: 0,
    average_price: 101.5,
    ...overrides,
  };
}

describe('kiteToImportRows', () => {
  it('maps quantity, average cost and invested', () => {
    expect(kiteToImportRows([holding()])).toEqual({
      rows: [{ symbol: 'SMPL', quantity: 10, avg_price: 101.5, invested: 1015 }],
      error: null,
    });
  });

  it('includes T1 shares and rounds to the stored scales', () => {
    const { rows } = kiteToImportRows([
      holding({ quantity: 3, t1_quantity: 2, average_price: 33.333333 }),
    ]);
    expect(rows).toEqual([{ symbol: 'SMPL', quantity: 5, avg_price: 33.3333, invested: 166.67 }]);
  });

  it('upper-cases symbols and skips holdings with no shares', () => {
    const { rows } = kiteToImportRows([
      holding({ tradingsymbol: 'smpl-a' }),
      holding({ tradingsymbol: 'GONE', quantity: 0, t1_quantity: 0 }),
    ]);
    expect(rows.map((r) => r.symbol)).toEqual(['SMPL-A']);
  });

  it('imports a holding Kite reports on BSE like any other', () => {
    const result = kiteToImportRows([holding({ tradingsymbol: 'SMPLB', exchange: 'BSE' })]);
    expect(result).toEqual({
      rows: [{ symbol: 'SMPLB', quantity: 10, avg_price: 101.5, invested: 1015 }],
      error: null,
    });
  });

  it.each([
    [[holding(), holding()], 'SMPL more than once'],
    [[holding({ tradingsymbol: 'Sample Networks' })], 'cannot store: SAMPLE NETWORKS'],
    [[holding({ tradingsymbol: ' ' })], 'cannot store: (blank)'],
    [[holding({ average_price: -1 })], 'invalid average cost for SMPL'],
    [[holding({ average_price: Number.NaN })], 'invalid average cost for SMPL'],
    [[holding({ quantity: 0 })], 'no holdings to import'],
    [[], 'no holdings to import'],
  ])('refuses %#: %s', (holdings, message) => {
    const result = kiteToImportRows(holdings);
    expect(result.rows).toEqual([]);
    expect(result.error).toContain(message);
  });
});
