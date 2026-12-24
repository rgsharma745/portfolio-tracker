import { describe, expect, it } from 'vitest';
import { MfCashFlowInput } from './mf-cash-flows';
import { MfFundType, isLongTerm, mfFundType, mfTermSplit, mfTermTax } from './mf-holding-term';

describe('mfFundType', () => {
  it.each<[string | null, MfFundType]>([
    ['Equity Scheme - Large Cap Fund', 'equity'],
    ['Equity Schemes - ELSS- Tax Saver Fund', 'equity'],
    ['ELSS', 'equity'],
    ['Hybrid Scheme - Aggressive Hybrid Fund', 'equity'],
    ['Hybrid Schemes - Arbitrage Fund', 'equity'],
    ['Hybrid Scheme - Equity Savings', 'equity'],
    ['Exchange Traded Funds (ETFs) - Equity ETF', 'equity'],
    ['Exchange Traded Funds (ETFs) - Silver ETF', 'listed'],
    ['Exchange Traded Funds (ETFs) - ETFs investing overseas', 'listed'],
    ['Other Scheme - Gold ETF', 'listed'],
    ['Other Scheme - FoF Overseas', 'other'],
    ['Overseas Fund of Funds - Fund of Funds investing overseas', 'other'],
    ['Hybrid Scheme - Balanced Hybrid Fund', 'other'],
    ['Debt Scheme - Liquid Fund', 'debt'],
    ['Income/Debt Oriented Schemes - Gilt Fund', 'debt'],
    ['Income', 'debt'],
    ['Gilt', 'debt'],
    ['Index Funds - Debt Funds', 'debt'],
    ['Hybrid Schemes - Conservative Hybrid Fund', 'debt'],
    ['Exchange Traded Funds (ETFs) - Debt ETF', 'debt-etf'],
    ['Other Scheme - FoF Domestic', 'unclear'],
    ['Hybrid Scheme - Dynamic Asset Allocation or Balanced Advantage', 'unclear'],
    ['Hybrid Scheme - Multi Asset Allocation', 'unclear'],
    ['Solution Oriented Scheme - Retirement Fund', 'unclear'],
    ['Life Cycle Funds - Life Cycle Fund with Maturity of 5 Years', 'unclear'],
    ['Other Scheme - Other  ETFs', 'unclear'],
    ['Index Funds - Hybrid Fund', 'unclear'],
    ['Growth', 'unclear'],
    ['Something new', 'unclear'],
    [null, 'unclear'],
  ])('reads %s as %s', (category, type) => {
    expect(mfFundType(category, 'Sample Fund')).toBe(type);
  });

  it.each<[string, MfFundType]>([
    ['Sample Nifty 50 Index Fund', 'equity'],
    ['Sample BSE Sensex Index Fund', 'equity'],
    ['Sample NASDAQ 100 Index Fund', 'other'],
    ['Sample S&P 500 Index Fund', 'other'],
    ['Sample Nifty SDL Plus PSU Bond 60:40 Index Fund', 'debt'],
    ['Sample CRISIL-IBX Financial Services Index Fund', 'debt'],
    ['Sample Nifty LargeMidcap250 Plus 8-13yr G-Sec 70:30 Index Fund', 'unclear'],
    ['Sample Nifty REITs & Realty Index Fund', 'unclear'],
    ['Sample World Healthcare Index Fund', 'unclear'],
  ])('uses the name of the index fund %s', (name, type) => {
    expect(mfFundType('Other Scheme - Index Funds', name)).toBe(type);
    expect(mfFundType('Index Funds - Equity Funds', name)).toBe(type);
  });

  it('does not treat overseas funds under an equity heading as equity', () => {
    const heading = 'Equity Scheme - Sectoral/ Thematic';
    expect(mfFundType(heading, 'Sample US Equity Fund')).toBe('other');
    expect(mfFundType(heading, 'Sample Focus Plus Fund')).toBe('equity');
  });
});

describe('isLongTerm', () => {
  it.each<[MfFundType, string]>([
    ['equity', '2026-01-01'],
    ['listed', '2026-01-01'],
    ['other', '2027-01-01'],
  ])('is long term for %s only after the anniversary', (type, anniversary) => {
    const next = anniversary.replace(/01$/, '02');
    const before = `${Number(anniversary.slice(0, 4)) - 1}-12-31`;
    expect([before, anniversary, next].map((day) => isLongTerm(type, '2025-01-01', day))).toEqual([
      false,
      false,
      true,
    ]);
  });

  it('keeps debt bought from 1 April 2023 short term and dates earlier debt', () => {
    expect(isLongTerm('debt', '2023-04-01', '2040-01-01')).toBe(false);
    expect(isLongTerm('debt-etf', '2023-04-01', '2040-01-01')).toBe(false);
    expect(isLongTerm('debt', '2023-03-31', '2025-03-31')).toBe(false);
    expect(isLongTerm('debt', '2023-03-31', '2025-04-01')).toBe(true);
    expect(isLongTerm('debt-etf', '2023-03-31', '2024-04-01')).toBe(true);
  });

  it('places an unclear fund only while every rule agrees', () => {
    expect(isLongTerm('unclear', '2025-01-01', '2026-01-01')).toBe(false);
    expect(isLongTerm('unclear', '2025-01-01', '2026-01-02')).toBeNull();
    expect(isLongTerm('unclear', '2023-03-31', '2025-03-31')).toBeNull();
    expect(isLongTerm('unclear', '2023-03-31', '2025-04-01')).toBe(true);
    expect(isLongTerm('unclear', '2023-04-01', '2040-01-01')).toBeNull();
  });

  it('ends a period that starts on 29 February on the 28th', () => {
    expect(isLongTerm('equity', '2024-02-29', '2025-02-28')).toBe(false);
    expect(isLongTerm('equity', '2024-02-29', '2025-03-01')).toBe(true);
  });
});

describe('mfTermSplit', () => {
  const today = '2026-06-01';
  const equity = 'Equity Scheme - Flexi Cap Fund';

  /** Rows of one fund with running balances; `units` is signed. */
  function ledger(
    ...entries: [date: string, type: string, units: number, amount: number | null][]
  ): MfCashFlowInput[] {
    let balance = 0;
    return entries.map(([transaction_date, transaction_type, units, amount]) => {
      balance += units;
      return {
        portfolio_id: 'a',
        scheme_code: 'sample',
        scheme_name: 'Sample Fund',
        folio: '1',
        transaction_date,
        transaction_type,
        amount,
        units,
        nav: amount === null ? null : Math.abs(amount / units),
        balance,
      };
    });
  }
  const split = (
    rows: MfCashFlowInput[],
    units: number,
    invested: number,
    category: string | null = equity,
    nav: number | null = 20,
  ) => mfTermSplit({ scheme_name: 'Sample Fund', units, invested }, rows, category, nav, today);

  it('splits what a sale left, oldest purchases sold first, and adds up to the total P&L', () => {
    const rows = ledger(
      ['2024-01-01', 'PURCHASE', 100, 1000],
      ['2025-01-01', 'SWITCH_IN', 50, 750],
      ['2026-01-01', 'PURCHASE_SIP', 30, 690],
      ['2026-02-01', 'REDEMPTION', -40, -700],
      ['2026-07-01', 'PURCHASE_SIP', 10, 100],
    );
    const result = split(rows, 140, 2040);
    expect(result).toEqual({
      type: 'equity',
      oldEquity: false,
      long: { units: 110, cost: 1350, pl: 850 },
      short: { units: 30, cost: 690, pl: -90 },
      unsplit: { type: 0, history: 0, mismatch: 0 },
      costDiffers: false,
    });
    expect(result.long.pl! + result.short.pl!).toBe(140 * 20 - 2040);
    expect(split(rows, 140, 2042).costDiffers).toBe(true);
    expect(split(rows, 140, 2041).costDiffers).toBe(false);
  });

  it('leaves out a reversed purchase', () => {
    const rows = ledger(
      ['2024-01-01', 'PURCHASE', 100, 1000],
      ['2026-01-01', 'PURCHASE_SIP', 10, 200],
      ['2026-01-01', 'REVERSAL', -10, -200],
    );
    expect(split(rows, 100, 1000)).toMatchObject({
      long: { units: 100, cost: expect.closeTo(1000) },
      short: { units: 0, pl: 0 },
      unsplit: { history: 0 },
    });
  });

  it('does not date units from a merger or before a statement gap', () => {
    const merged = ledger(
      ['2025-12-01', 'SWITCH_IN_MERGER', 80, 800],
      ['2026-01-01', 'PURCHASE', 20, 300],
    );
    expect(split(merged, 100, 1100)).toMatchObject({
      short: { units: 20, cost: 300, pl: 100 },
      unsplit: { history: 80 },
      costDiffers: false,
    });
    const [later] = ledger(['2026-01-01', 'PURCHASE', 20, 300]);
    expect(split([{ ...later, balance: 70 }], 70, 900).unsplit.history).toBe(50);
  });

  it('reports missing units, and splits nothing when the history has too many', () => {
    const rows = ledger(['2024-01-01', 'PURCHASE', 100, 1000]);
    expect(split(rows, 130, 1300)).toMatchObject({
      long: { units: 100 },
      unsplit: { history: 30, mismatch: 0 },
    });
    expect(split(rows, 90, 900)).toMatchObject({
      long: { units: 0, pl: null },
      short: { units: 0, pl: null },
      unsplit: { history: 0, mismatch: 90 },
    });
    expect(split(rows, 100.0004, 1000).unsplit).toEqual({ type: 0, history: 0, mismatch: 0 });
  });

  it('splits recent and pre-April 2023 units when the fund type is unclear', () => {
    const old = ledger(['2023-03-31', 'PURCHASE', 40, 400], ['2024-01-01', 'PURCHASE', 60, 900]);
    expect(split(old, 100, 1300, null)).toMatchObject({
      long: { units: 40, pl: expect.closeTo(400) },
      short: { units: 0 },
      unsplit: { type: 60 },
    });
    const rows = ledger(['2024-01-01', 'PURCHASE', 100, 1000], ['2026-01-01', 'PURCHASE', 10, 150]);
    expect(split(rows, 110, 1150, null)).toMatchObject({
      long: { units: 0 },
      short: { units: 10, pl: 50 },
      unsplit: { type: 100 },
    });
  });

  it('shows units without P&L when the NAV or a cost is missing', () => {
    const rows = ledger(
      ['2024-01-01', 'PURCHASE', 100, 1000],
      ['2026-01-01', 'PURCHASE', 10, null],
    );
    expect(split(rows, 110, 1000)).toMatchObject({
      long: { units: 100, pl: expect.closeTo(1000) },
      short: { units: 10, cost: null, pl: null },
      costDiffers: false,
    });
    expect(split(rows, 110, 1000, equity, null).long).toMatchObject({ units: 100, pl: null });
  });

  it('estimates tax on each gain by fund type, and none on a loss', () => {
    const rows = ledger(['2022-01-01', 'PURCHASE', 100, 1000], ['2026-05-01', 'PURCHASE', 50, 800]);
    const tax = (category: string | null, nav: number | null = 20, slab: number | null = null) =>
      mfTermTax(split(rows, 150, 1800, category, nav), slab);
    // Gains of 1,000 and 200.
    expect(tax(equity)).toEqual({ long: expect.closeTo(125), short: expect.closeTo(40) });
    expect(tax('Debt Scheme - Liquid Fund')).toEqual({ long: expect.closeTo(125), short: 'slab' });
    expect(tax('Other Scheme - Gold ETF')).toEqual({ long: expect.closeTo(125), short: 'slab' });
    expect(tax(null)).toEqual({ long: expect.closeTo(125), short: null });
    // A set slab applies only to gains taxed as income.
    expect(tax('Debt Scheme - Liquid Fund', 20, 30).short).toBeCloseTo(60);
    expect(tax('Debt Scheme - Liquid Fund', 20, 0).short).toBe(0);
    expect(tax(equity, 20, 30).short).toBeCloseTo(40);
    expect(tax(null, 20, 30).short).toBeNull();
    // At 12 the older units gain 200 and the newer ones lose; at 5 both lose.
    expect(tax(equity, 12)).toEqual({ long: expect.closeTo(25), short: expect.closeTo(0) });
    expect(tax(null, 5)).toEqual({ long: expect.closeTo(0), short: expect.closeTo(0) });
    expect(tax(equity, null)).toEqual({ long: null, short: null });
  });

  it('flags equity units bought by 31 January 2018', () => {
    const old = (date: string, category = equity) =>
      split(ledger([date, 'PURCHASE', 10, 100]), 10, 100, category).oldEquity;
    expect(old('2018-01-31')).toBe(true);
    expect(old('2018-02-01')).toBe(false);
    expect(old('2018-01-31', 'Debt Scheme - Liquid Fund')).toBe(false);
  });
});
