import {
  FaAward,
  FaDetails,
  FaInput,
  FaPriceYear,
  FaRow,
  FaTrade,
  defaultFaYear,
  faYears,
  roundToTotal,
  scheduleFa,
} from './schedule-fa';

const YEAR = 2025;
const DETAILS: FaDetails = {
  name: 'Sample Networks',
  country_name: 'United States of America',
  country_code: '2',
  address: '1 Sample Street',
  zip_code: '01234',
  entity_nature: 'Company',
};

const trade = (
  side: 'buy' | 'sell',
  entry_date: string,
  quantity: number,
  price: number,
  sequence_no = 0,
  symbol = 'SMPL',
): FaTrade => ({ symbol, entry_date, side, quantity, amount: quantity * price, sequence_no });

const prices = (
  closes: Record<string, number>,
  splits: FaPriceYear['splits'] = [],
  symbol = 'SMPL',
): FaPriceYear => ({
  symbol,
  year: YEAR,
  closes,
  splits,
  name: 'Sample Networks Inc',
  instrument_type: 'EQUITY',
  updated_at: '2026-01-05T00:00:00Z',
});

const award = (changes: Partial<FaAward> = {}): FaAward => ({
  id: 'vest',
  securityId: 'employer',
  symbol: 'SMPL',
  scheme: 'RSU',
  acquiredOn: '2025-02-03',
  delivered: true,
  units: 8,
  fmv: 50,
  currency: 'USD',
  ...changes,
});

/** A quiet year: ₹80 until June, ₹90 from June, one price each quarter. */
function report(changes: Partial<FaInput> = {}) {
  return scheduleFa({
    year: YEAR,
    today: '2026-03-01',
    trades: [],
    adjustments: [],
    awards: [],
    awardSales: [],
    walletDividends: [],
    otherDividends: [],
    companies: new Map([['SMPL', DETAILS]]),
    employers: new Map([['employer', DETAILS]]),
    prices: [
      prices({ '2025-01-02': 100, '2025-04-01': 150, '2025-07-01': 120, '2025-12-31': 130 }),
    ],
    rates: [
      { year: 2024, rates: daily(2024, 1, 12, 75), source: 'sbi' },
      { year: YEAR, rates: { ...daily(YEAR, 1, 5, 80), ...daily(YEAR, 6, 12, 90) }, source: 'sbi' },
    ],
    undated: [],
    ...changes,
  });
}

/** The same rate on every day from one month to another. */
function daily(year: number, from: number, to: number, rate: number): Record<string, number> {
  const rates: Record<string, number> = {};
  for (let month = from; month <= to; month++) {
    for (let day = 1; day <= 31; day++) {
      const date = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
      if (!Number.isNaN(Date.parse(date))) rates[date] = rate;
    }
  }
  return rates;
}

const figures = ({ initial, peak, closing, credited, proceeds }: FaRow) => ({
  initial,
  peak,
  closing,
  credited,
  proceeds,
});
const texts = (result: ReturnType<typeof report>) => result.issues.map((issue) => issue.text);

describe('scheduleFa: US stocks', () => {
  it('values a lot held all year', () => {
    const { rows, issues } = report({ trades: [trade('buy', '2024-03-04', 10, 40)] });
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      symbol: 'SMPL',
      scheme: 'Stock',
      acquiredOn: '2024-03-04',
      peakOn: '2025-04-01',
    });
    expect(figures(rows[0])).toEqual({
      initial: 10 * 40 * 75,
      peak: 10 * 150 * 80,
      closing: 10 * 130 * 90,
      credited: 0,
      proceeds: 0,
    });
    expect(issues).toEqual([]);
  });

  it('counts a peak only while the shares were held', () => {
    const bought = report({ trades: [trade('buy', '2025-05-01', 1, 110)] }).rows[0];
    expect(bought.peakOn).toBe('2025-12-31');
    const sold = report({
      trades: [trade('buy', '2024-03-04', 1, 40), trade('sell', '2025-03-03', 1, 105)],
    }).rows[0];
    expect(sold).toMatchObject({
      peak: 100 * 80,
      peakOn: '2025-01-02',
      closing: 0,
      proceeds: 8400,
    });
  });

  it('includes the day of the sale in the peak', () => {
    const [row] = report({
      trades: [trade('buy', '2024-03-04', 4, 40), trade('sell', '2025-04-01', 3, 149)],
    }).rows;
    expect(row.peak).toBe(4 * 150 * 80);
    expect(row.closing).toBe(1 * 130 * 90);
  });

  it('matches sales first in, first out, and drops lots sold in earlier years', () => {
    const { rows } = report({
      trades: [
        trade('buy', '2024-01-02', 5, 10, 0),
        trade('buy', '2024-02-01', 10, 20, 1),
        trade('sell', '2024-06-03', 7, 30, 2),
        trade('buy', '2025-01-02', 4, 50, 3),
        trade('sell', '2025-07-01', 10, 121, 4),
      ],
    });
    expect(rows.map((row) => row.acquiredOn)).toEqual(['2024-02-01', '2025-01-02']);
    // Eight of ten were left when the year began: their cost, not the whole lot's.
    expect(figures(rows[0])).toEqual({
      initial: 8 * 20 * 75,
      peak: 8 * 150 * 80,
      closing: 0,
      credited: 0,
      proceeds: 8 * 121 * 90,
    });
    // Bought during the year: the whole purchase, though two were sold later.
    expect(rows[1]).toMatchObject({ initial: 4 * 50 * 80, closing: 2 * 130 * 90, proceeds: 21780 });
  });

  it('reports a lot bought and sold on the same day', () => {
    const [row] = report({
      trades: [trade('buy', '2025-04-01', 2, 140), trade('sell', '2025-04-01', 2, 151, 1)],
    }).rows;
    expect(figures(row)).toEqual({
      initial: 22400,
      peak: 24000,
      closing: 0,
      credited: 0,
      proceeds: 24160,
    });
  });

  it('leaves out shares bought after the year', () => {
    expect(report({ trades: [trade('buy', '2026-01-02', 1, 40)] }).rows).toEqual([]);
  });

  it('follows a split through the dated share adjustment', () => {
    const split = { date: '2025-07-01', ratio: 2 };
    const trades = [trade('buy', '2024-03-04', 10, 40), trade('sell', '2025-07-01', 5, 61, 1)];
    // The sale on the split date is in old shares: the adjustment applies after that day's trades.
    const closes = { '2025-01-02': 100, '2025-06-30': 118, '2025-07-01': 60, '2025-12-31': 65 };
    const good = report({
      trades,
      adjustments: [{ symbol: 'SMPL', effective_on: '2025-07-01', kind: 'override', quantity: 10 }],
      prices: [prices(closes, [split])],
    });
    expect(good.rows[0]).toMatchObject({
      initial: 30000,
      peak: 20 * 60 * 90,
      peakOn: '2025-07-01',
      closing: 10 * 65 * 90,
    });
    expect(good.issues).toEqual([]);
    const missing = report({ trades, prices: [prices(closes, [split])] });
    expect(texts(missing)).toEqual([expect.stringContaining('SMPL split on 2025-07-01')]);
  });

  it('applies an opening adjustment before trades of the same day', () => {
    const { rows } = report({
      trades: [trade('buy', '2024-03-04', 10, 40), trade('buy', '2024-05-01', 5, 20, 1)],
      adjustments: [{ symbol: 'SMPL', effective_on: '2024-05-01', kind: 'opening', quantity: 20 }],
    });
    expect(rows.map((row) => row.closing)).toEqual([20 * 130 * 90, 5 * 130 * 90]);
  });
});

describe('scheduleFa: employer shares', () => {
  it('values a vest at its FMV and restates closes for later splits', () => {
    const { rows, issues } = report({
      awards: [award()],
      awardSales: [
        { awardId: 'vest', soldOn: '2025-07-01', quantity: 3, gross: 183, currency: 'USD' },
      ],
      prices: [
        prices({ '2025-04-01': 150, '2025-12-31': 130 }, [{ date: '2026-02-02', ratio: 2 }]),
      ],
    });
    expect(figures(rows[0])).toEqual({
      initial: 8 * 50 * 80,
      peak: 8 * 75 * 80,
      closing: 5 * 65 * 90,
      credited: 0,
      proceeds: 183 * 90,
    });
    expect(issues).toEqual([
      expect.objectContaining({ level: 'check', text: expect.stringContaining('after the split') }),
    ]);
  });

  it('leaves the initial value blank without an FMV, and says so', () => {
    const { rows, issues } = report({ awards: [award({ scheme: 'ESPP', fmv: null })] });
    expect(rows[0]).toMatchObject({ scheme: 'ESPP', initial: null, closing: 8 * 130 * 90 });
    expect(issues[0]).toMatchObject({ level: 'missing', fix: 'espp' });
  });

  it('does not convert amounts already in rupees', () => {
    const [row] = report({ awards: [award({ fmv: 4000, currency: 'INR' })] }).rows;
    expect(row.initial).toBe(32000);
  });

  it('leaves out shares that were not delivered', () => {
    const { rows, issues } = report({ awards: [award({ delivered: false })] });
    expect(rows).toEqual([]);
    expect(issues[0].text).toContain('no delivery date');
  });
});

describe('scheduleFa: dividends', () => {
  it('shares a dividend by units held and keeps the rounded total', () => {
    const { rows } = report({
      trades: [
        trade('buy', '2024-01-02', 1, 10, 0),
        trade('buy', '2024-02-01', 1, 10, 1),
        trade('buy', '2024-03-01', 1, 10, 2),
        trade('buy', '2025-09-01', 7, 10, 3),
      ],
      walletDividends: [{ symbol: 'SMPL', paidOn: '2025-07-01', gross: 1.25 }],
    });
    // 112.5 rounds to 113 across three equal lots; the lot bought later gets nothing.
    expect(rows.map((row) => row.credited)).toEqual([38, 38, 37, 0]);
  });

  it('keeps broker and employer dividends apart and flags both being present', () => {
    const { rows, issues } = report({
      trades: [trade('buy', '2024-01-02', 1, 10)],
      awards: [award()],
      walletDividends: [{ symbol: 'SMPL', paidOn: '2025-07-01', gross: 1 }],
      otherDividends: [{ symbol: 'SMPL', paidOn: '2025-07-01', gross: 8 }],
    });
    expect(rows.map((row) => [row.scheme, row.credited])).toEqual([
      ['Stock', 90],
      ['RSU', 720],
    ]);
    expect(issues.map((issue) => issue.text)).toEqual([expect.stringContaining('entered twice')]);
  });

  it('gives broker shares a dividend recorded only on the Dividends page', () => {
    const { rows, issues } = report({
      trades: [trade('buy', '2024-01-02', 1, 10)],
      otherDividends: [{ symbol: 'SMPL', paidOn: '2025-07-01', gross: 2 }],
    });
    expect(rows[0].credited).toBe(180);
    expect(issues).toEqual([
      expect.objectContaining({ level: 'check', text: expect.stringContaining('before US tax') }),
    ]);
  });

  it('counts a payment once when the wallet and the Dividends page both have it', () => {
    const { rows, issues } = report({
      trades: [trade('buy', '2024-01-02', 1, 10)],
      walletDividends: [{ symbol: 'SMPL', paidOn: '2025-07-01', gross: 2 }],
      otherDividends: [
        { symbol: 'SMPL', paidOn: '2025-07-03', gross: 1.5 },
        // A different payment, missing in the wallet
        { symbol: 'SMPL', paidOn: '2025-10-01', gross: 3 },
      ],
    });
    expect(rows[0].credited).toBe((2 + 3) * 90);
    expect(issues.map((issue) => issue.text)).toEqual([
      expect.stringContaining('both have a dividend of about the same date'),
      expect.stringContaining('entered twice'),
    ]);
  });

  it('does not raise a tax check when every entry repeats the wallet', () => {
    const paid = ['2025-07-01', '2025-10-01'].map((paidOn) => ({
      symbol: 'SMPL',
      paidOn,
      gross: 2,
    }));
    const { rows, issues } = report({
      trades: [trade('buy', '2024-01-02', 1, 10)],
      walletDividends: paid,
      otherDividends: paid,
    });
    expect(rows[0].credited).toBe(360);
    expect(issues.map((issue) => issue.text)).toEqual([expect.stringContaining('2 dividends')]);
  });

  it('reports an entry on the Dividends page nobody held shares for', () => {
    const { issues } = report({
      trades: [trade('buy', '2025-09-01', 1, 10)],
      otherDividends: [{ symbol: 'SMPL', paidOn: '2025-07-01', gross: 1 }],
    });
    expect(issues[0]).toMatchObject({
      level: 'missing',
      fix: 'dividends',
      text: 'SMPL: the dividend of 2025-07-01 is not included, because no shares were held that day.',
    });
  });

  it('reports a dividend nobody held shares for', () => {
    const { issues } = report({
      trades: [trade('buy', '2025-09-01', 1, 10)],
      walletDividends: [{ symbol: 'SMPL', paidOn: '2025-07-01', gross: 1 }],
    });
    expect(issues[0]).toMatchObject({ level: 'missing', fix: 'stocks' });
  });
});

describe('scheduleFa: missing data', () => {
  const trades = [trade('buy', '2024-03-04', 10, 40)];

  it('leaves values blank without prices or rates', () => {
    const { rows, issues } = report({
      trades,
      prices: [],
      rates: [],
      walletDividends: [{ symbol: 'SMPL', paidOn: '2025-07-01', gross: 1 }],
    });
    expect(figures(rows[0])).toEqual({
      initial: null,
      peak: null,
      closing: null,
      credited: null,
      proceeds: 0,
    });
    expect(issues.filter((issue) => issue.fix === 'fetch')).toHaveLength(2);
  });

  it('does not use an old price for the closing balance', () => {
    const { rows, issues } = report({ trades, prices: [prices({ '2025-04-01': 150 })] });
    expect(rows[0]).toMatchObject({ peak: 120000, closing: null });
    expect(issues[0].text).toContain('closing balance is blank');
  });

  it('uses the last earlier rate, and marks a long gap or a reference rate as an estimate', () => {
    const closes = [prices({ '2025-01-02': 100, '2025-12-31': 130 })];
    const near = report({
      trades: [trade('buy', '2025-01-02', 1, 10)],
      prices: closes,
      rates: [
        { year: 2024, rates: { '2024-12-31': 70 }, source: 'sbi' },
        { year: YEAR, rates: { '2025-12-30': 90 }, source: 'sbi' },
      ],
    });
    expect(near.rows[0]).toMatchObject({ initial: 700, closing: 11700 });
    expect(near.issues).toEqual([]);
    const far = report({
      trades: [trade('buy', '2025-01-02', 1, 10)],
      prices: closes,
      rates: [
        { year: 2024, rates: { '2024-12-31': 70 }, source: 'reference' },
        { year: YEAR, rates: { '2025-12-10': 90 }, source: 'sbi' },
      ],
    });
    expect(texts(far)[0]).toContain('estimate for 2025-01-02, 2025-12-31');
  });

  it('fills entity details with defaults and marks them for review', () => {
    const { rows, issues } = report({ trades, companies: new Map() });
    expect(rows[0].entity.details).toEqual({
      name: 'Sample Networks Inc',
      country_name: 'United States of America',
      country_code: '2',
      address: 'USA',
      zip_code: '99999',
      entity_nature: 'Company',
    });
    expect(rows[0].entity.defaulted).toHaveLength(6);
    expect(issues).toEqual([
      { level: 'check', text: expect.stringContaining('a default for SMPL') },
    ]);
  });

  it('asks for the name and nature when nothing is known', () => {
    const { issues } = report({ trades, companies: new Map(), prices: [] });
    expect(issues.map((issue) => issue.text)).toContain(
      'SMPL: add the name and nature of the entity.',
    );
  });

  it('names holdings that cannot be included', () => {
    expect(texts(report({ undated: ['OLDX'] }))[0]).toContain('OLDX is not included');
  });

  it('values shares held only on days without trading at the last close', () => {
    const [row] = report({
      trades: [trade('buy', '2025-07-05', 1, 118), trade('sell', '2025-07-06', 1, 119, 1)],
    }).rows;
    expect(row).toMatchObject({ peak: 120 * 90, peakOn: '2025-07-05' });
  });
});

describe('scheduleFa: the running year', () => {
  const trades = [
    trade('buy', '2024-03-04', 10, 40),
    trade('sell', '2025-05-01', 4, 125),
    trade('buy', '2025-05-02', 1, 125, 0, 'SOLD'),
    trade('sell', '2025-06-02', 1, 130, 0, 'SOLD'),
  ];
  const closes = { '2025-01-02': 100, '2025-04-01': 150, '2025-07-01': 120 };
  const running = (today: string) =>
    report({
      trades,
      today,
      companies: new Map([
        ['SMPL', DETAILS],
        ['SOLD', DETAILS],
      ]),
      prices: [prices(closes), prices({ ...closes, '2025-05-02': 126 }, [], 'SOLD')],
    });

  it('values up to today and leaves the closing balance of held shares blank', () => {
    const { rows, issues, pricesTo, ...rest } = running('2025-07-03');
    expect(rest.running).toBe(true);
    expect(pricesTo).toBe('2025-07-01');
    expect(figures(rows[0])).toEqual({
      initial: 10 * 40 * 75,
      peak: 10 * 150 * 80,
      closing: null,
      credited: 0,
      proceeds: 4 * 125 * 80,
    });
    // Nothing is left of it, whatever the year still brings.
    expect(rows[1].closing).toBe(0);
    expect(issues).toEqual([]);
  });

  it('suggests a new fetch when prices of held shares have aged', () => {
    expect(texts(running('2025-07-20'))).toEqual([
      'SMPL: prices stop on 2025-07-01. Fetch them again for a peak value up to today.',
    ]);
  });

  it('does not close a finished year with prices fetched before it ended', () => {
    const late = { ...prices({ '2025-12-24': 120 }), updated_at: '2025-12-25T00:00:00Z' };
    const { rows, issues } = report({
      trades: [trade('buy', '2024-03-04', 10, 40)],
      prices: [late],
    });
    expect(rows[0].closing).toBeNull();
    expect(issues).toEqual([
      expect.objectContaining({
        level: 'missing',
        fix: 'fetch',
        text: expect.stringContaining('fetched before 2025 ended'),
      }),
    ]);
  });
});

it('opens on the last completed year when there is one', () => {
  expect(defaultFaYear([2026, 2025, 2024], '2026-05-01')).toBe(2025);
  expect(defaultFaYear([2026], '2026-05-01')).toBe(2026);
  expect(defaultFaYear([], '2026-05-01')).toBeNull();
});

it('lists the running year and earlier ones, latest first', () => {
  expect(faYears('2023-05-01', '2026-01-02')).toEqual([2026, 2025, 2024, 2023]);
  expect(faYears('2026-01-01', '2026-01-02')).toEqual([2026]);
  expect(faYears(null, '2026-01-02')).toEqual([2026, 2025]);
});

it('rounds to a matching total', () => {
  expect(roundToTotal([0.4, 0.4, 0.4])).toEqual([1, 0, 0]);
  expect(roundToTotal([])).toEqual([]);
});
