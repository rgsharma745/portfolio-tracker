import type { Dividend } from '../../core/data/dividends.service';
import { toCsv } from '../../shared/format/csv';
import {
  DIVIDEND_TEMPLATE,
  parseDividendCsv,
  planDividendImport,
  toDividendInputs,
} from './dividend-import';

const NO_TAX = { exchange_rate: null, amount_usd_after_tax: null, amount_inr_after_tax: null };
const TEMPLATE = 'Market,Symbol,Date received,Amount (INR),Amount (USD)';
const ZERODHA = 'Symbol,Ex-date,Qty,Dividend per share,Total dividend';
const template = (...rows: string[]) => parseDividendCsv([TEMPLATE, ...rows].join('\n'));
const zerodha = (...rows: string[]) => parseDividendCsv([ZERODHA, ...rows].join('\n'));

describe('parseDividendCsv', () => {
  it('reads India and US rows from the template', () => {
    expect(
      parseDividendCsv(
        `\uFEFF${TEMPLATE}\r\nIndia, samplein ,2026-06-11,"₹1,25,000.50",\r\nus,SMPL,11-09-2026,6890.15,$82.40\r\n`,
      ),
    ).toEqual({
      source: 'template',
      zeroRows: 0,
      rows: [
        {
          market: 'IN',
          symbol: 'SAMPLEIN',
          paid_on: '2026-06-11',
          amount_inr: 125000.5,
          amount_usd: null,
          ...NO_TAX,
        },
        {
          market: 'US',
          symbol: 'SMPL',
          paid_on: '2026-09-11',
          amount_inr: 6890.15,
          amount_usd: 82.4,
          ...NO_TAX,
        },
      ],
    });
  });

  it('reads the Zerodha report as Indian dividends, using the total', () => {
    expect(zerodha('SAMPLEIN,2026-06-11,100,12.505,1250.50')).toEqual({
      source: 'zerodha',
      zeroRows: 0,
      rows: [
        {
          market: 'IN',
          symbol: 'SAMPLEIN',
          paid_on: '2026-06-11',
          amount_inr: 1250.5,
          amount_usd: null,
          ...NO_TAX,
        },
      ],
    });
  });

  it.each([
    ['SAMPLEIN#', 'SAMPLEIN'],
    ['SAMPLEIN6', 'SAMPLEIN'],
    ['SAMPLEIN#6', 'SAMPLEIN'],
    ['SAMPLEIN6#', 'SAMPLEIN'],
    ['SAMPLEIN #', 'SAMPLEIN'],
    ['6SAMPLE#IN', '6SAMPLE#IN'],
    ['SAMPLE50', 'SAMPLE50'],
  ])('reads the Zerodha symbol %s as %s', (text, symbol) => {
    expect(zerodha(`${text},2026-06-11,1,10,10`).rows[0].symbol).toBe(symbol);
  });

  it('refuses a Zerodha symbol that is only a mark', () => {
    expect(() => zerodha('#,2026-06-11,1,10,10')).toThrow('needs a Symbol');
  });

  it('keeps the symbol as typed in the template', () => {
    expect(template('IN,SAMPLE6,2026-06-11,10,').rows[0].symbol).toBe('SAMPLE6');
  });

  it('matches headers in any order, case and spacing, and ignores other columns', () => {
    const { source, rows } = parseDividendCsv(
      'ISIN,TOTAL  DIVIDEND,Ex Date,symbol,Qty.,Dividend Per Share\nX1,20,01/02/2026,SAMPLEIN,2,10',
    );
    expect(source).toBe('zerodha');
    expect(rows[0]).toMatchObject({ symbol: 'SAMPLEIN', paid_on: '2026-02-01', amount_inr: 20 });
  });

  it('downloads a template that it can read back', () => {
    const header = toCsv(DIVIDEND_TEMPLATE, []);
    expect(header).toBe(`${TEMPLATE}\r\n`);
    expect(parseDividendCsv(`${header}IN,SAMPLEIN,2026-06-11,10,`).rows).toHaveLength(1);
  });

  it.each([
    ['an unknown header', 'Symbol,Amount\nSMPL,1', 'Use one column each for'],
    ['a repeated column', `${TEMPLATE},Symbol\nIN,A,2026-06-11,1,,B`, 'Use one column each for'],
    ['an empty file', '', 'This file is empty. Use one column each for'],
    [
      'a wrong header',
      ' Symbol , Net  pay \nA,1',
      'Headers found in this file: Symbol, Net pay. Use',
    ],
    ['a title row', `Table 1\n${TEMPLATE}`, 'Headers found in this file: Table 1. Use'],
    ['semicolons', 'Market;Symbol\nIN;A', 'Headers found in this file: Market;Symbol. Use'],
    ['many headers', 'a,b,c,d,e,f,g,h,i,j,k,l\n1', 'g, h, i, j and 2 more. Use'],
    ['a very long header', `${'x'.repeat(80)}\n1`, `file: ${'x'.repeat(60)}…. Use`],
    ['a header alone', TEMPLATE, 'contains no dividends'],
    ['a short row', `${TEMPLATE}\nIN,A`, 'CSV row 2 has the wrong number of columns.'],
  ])('refuses %s', (_, text, message) => {
    expect(() => parseDividendCsv(text)).toThrow(message);
  });

  it.each([
    ['UK,A,2026-06-11,1,', 'needs IN or US for Market.'],
    ['IN,,2026-06-11,1,', 'needs a Symbol of 1 to 20 characters.'],
    [`IN,${'A'.repeat(21)},2026-06-11,1,`, 'needs a Symbol of 1 to 20 characters.'],
    ['IN,A,,1,', 'needs Date received as'],
    ['IN,A,2026-02-30,1,', 'needs Date received as'],
    ['IN,A,06/31/2026,1,', 'needs Date received as'],
    ['IN,A,11-06/2026,1,', 'needs Date received as'],
    ['IN,A,2026-06-11,0,', 'needs more than zero for Amount (INR).'],
    ['IN,A,2026-06-11,-5,', 'for Amount (INR).'],
    ['IN,A,2026-06-11,1.005,', 'for Amount (INR).'],
    ['IN,A,2026-06-11,,', 'for Amount (INR).'],
    ['IN,A,2026-06-11,1,5', 'leave Amount (USD) blank.'],
    ['US,A,2026-06-11,1,', 'for Amount (USD).'],
  ])('refuses %s', (row, message) => {
    expect(() => template(row)).toThrow(message);
  });

  it('lists the first five bad rows and counts the rest', () => {
    const rows = Array.from({ length: 7 }, () => 'UK,A,2026-06-11,1,');
    expect(() => template(...rows)).toThrow(/CSV row 6 .*Market\. 2 more rows need fixing\.$/);
    expect(() => template(...rows)).not.toThrow(/CSV row 7/);
  });
});

describe('parseDividendCsv with an INDmoney report', () => {
  const HEADER =
    'Name,Symbol,Date,Exchange Rate,USD Amount,INR Amount,USD Amount after Tax,INR Amount after Tax';
  const indmoney = (...rows: string[]) => parseDividendCsv([HEADER, ...rows].join('\n'));

  it('reads US dividends with the rate and both amounts, without the name', () => {
    expect(
      indmoney('"Sample Networks, Inc.",smpl,2024-06-17,83.05,1.25,103.81,0.94,78.07'),
    ).toEqual({
      source: 'indmoney',
      zeroRows: 0,
      rows: [
        {
          market: 'US',
          symbol: 'SMPL',
          paid_on: '2024-06-17',
          amount_inr: 103.81,
          amount_usd: 1.25,
          exchange_rate: 83.05,
          amount_usd_after_tax: 0.94,
          amount_inr_after_tax: 78.07,
        },
      ],
    });
  });

  it('accepts the shorter column names', () => {
    const { source, rows } = parseDividendCsv(
      'Name,Symbol,Date,Exchange Rate,US,INR,US after Tax,INR after Tax\nSample,SMPL,2026-09-11,85,10,850,7.5,637.5',
    );
    expect(source).toBe('indmoney');
    expect(rows[0]).toMatchObject({ amount_usd: 10, amount_inr_after_tax: 637.5 });
  });

  it('rounds calculated amounts to cents and paise, and the rate to six decimals', () => {
    const [row] = indmoney(
      'A,SMPL,2026-09-11,83.12345678,"$1,234.565",₹102620.99999999999,925.920000000000001,76965.745',
    ).rows;
    expect(row).toMatchObject({
      exchange_rate: 83.123457,
      amount_usd: 1234.57,
      amount_inr: 102621,
      amount_usd_after_tax: 925.92,
      amount_inr_after_tax: 76965.75,
    });
  });

  it('takes the tax off when the after-tax columns hold the tax, as INDmoney fills them', () => {
    const { rows } = indmoney(
      'A,SMPL,2026-06-11,83,0.02,1.66,0,0',
      'A,SMPL,2026-09-11,83,2.47,205.01,0.61,50.63',
      'A,SMPL,2026-10-11,83,1,83,,',
    );
    expect(rows.map((row) => [row.amount_usd_after_tax, row.amount_inr_after_tax])).toEqual([
      [0.02, 1.66],
      [1.86, 154.38],
      [null, null],
    ]);
  });

  it('keeps a blank rate or after-tax amount as unknown', () => {
    expect(indmoney('A,SMPL,2026-09-11,,1,85,,').rows[0]).toMatchObject(NO_TAX);
  });

  it('counts and leaves out dividends too small to have an amount', () => {
    const csv = indmoney('A,SMPL,2026-09-11,85,0.004,0.34,0,0', 'A,SMPL,2026-10-11,85,1,85,1,85');
    expect(csv.zeroRows).toBe(1);
    expect(csv.rows.map((row) => row.paid_on)).toEqual(['2026-10-11']);
    expect(() => indmoney('A,SMPL,2026-09-11,85,0,0,0,0')).toThrow('has a zero amount');
  });

  it.each([
    ['A,SMPL,2026-02-30,85,1,85,1,85', 'needs Date as'],
    ['A,SMPL,2026-09-11,0,1,85,1,85', 'more than zero for Exchange Rate.'],
    ['A,SMPL,2026-09-11,85,-1,85,1,85', 'for USD Amount.'],
    ['A,SMPL,2026-09-11,85,1,abc,1,85', 'for INR Amount.'],
    ['A,SMPL,2026-09-11,85,1,85,1.5,85', 'more after tax than before tax.'],
    ['A,,2026-09-11,85,1,85,1,85', 'needs a Symbol'],
  ])('refuses %s', (row, message) => {
    expect(() => indmoney(row)).toThrow(message);
  });
});

describe('planDividendImport', () => {
  const [row] = template('IN,SAMPLEIN,2026-06-11,100.50,').rows;
  const entry = (overrides: Partial<Dividend> = {}): Dividend => ({
    ...row,
    id: 'd1',
    owner_id: 'o1',
    portfolio_id: 'p1',
    created_at: '',
    updated_at: '',
    ...overrides,
  });

  it('counts matches, so a second equal payment is new', () => {
    const plan = planDividendImport([row, row], [entry()], 'p1', new Map());
    expect(plan.map((p) => [p.saved, p.included])).toEqual([
      [true, false],
      [false, true],
    ]);
  });

  it.each([
    { portfolio_id: 'p2' },
    { market: 'US', amount_usd: 1 },
    { symbol: 'OTHER' },
    { paid_on: '2026-06-12' },
    { amount_inr: 100.51 },
  ])('treats a dividend that differs by %o as new', (overrides) => {
    expect(planDividendImport([row], [entry(overrides)], 'p1', new Map())[0].saved).toBe(false);
  });

  it('imports a saved row again only when chosen', () => {
    const skipped = planDividendImport([row], [entry()], 'p1', new Map());
    expect(toDividendInputs(skipped, 'p1')).toEqual([]);
    const again = planDividendImport([row], [entry()], 'p1', new Map([[0, true]]));
    expect(toDividendInputs(again, 'p1')).toEqual([{ ...row, portfolio_id: 'p1' }]);
  });

  it('leaves out a new row when unticked', () => {
    const plan = planDividendImport([row], [], 'p1', new Map([[0, false]]));
    expect(toDividendInputs(plan, 'p1')).toEqual([]);
  });
});
