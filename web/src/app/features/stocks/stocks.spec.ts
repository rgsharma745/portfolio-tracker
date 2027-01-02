import { stockReturns } from '../../core/calc/stock-trades';
import { priceQuotes, walletFundingRates } from '../../core/calc/stocks';
import type { StockHolding } from '../../core/data/holdings.service';
import { emptyStockForm, stockFormFrom, validateStockForm } from './stock-form';
import { toCsv } from '../../shared/format/csv';
import { INDIA_CSV_COLUMNS, buildStockRows, leftOutWarning, withReturns } from './stock-rows';

const holding = (over: Partial<StockHolding>): StockHolding => ({
  id: 's1',
  owner_id: 'o',
  portfolio_id: 'me',
  market: 'US',
  symbol: 'SMPL',
  name: 'Sample Corp',
  currency: 'USD',
  quantity: 10,
  avg_price: 70,
  invested: 700,
  created_at: '',
  updated_at: '',
  ...over,
});

const prices = priceQuotes([
  { market: 'US', symbol: 'SMPL', close: 60, price_date: '2026-11-03', prev_close: 62 },
  { market: 'IN', symbol: 'SAMPLEIN', close: 1500, price_date: '2026-11-04', prev_close: 1480 },
]);
const names = new Map([['me', 'Me']]);
const holdings = [
  holding({}),
  holding({
    id: 's2',
    market: 'IN',
    symbol: 'SAMPLEIN',
    currency: 'INR',
    avg_price: 1400,
    invested: 14000,
  }),
];

describe('buildStockRows', () => {
  it('shows one market, US in USD with the INR value alongside', () => {
    const rows = buildStockRows(holdings, {
      prices,
      usdInr: 85,
      portfolioNames: names,
      portfolioIds: ['me'],
      today: '2026-11-04',
      market: 'US',
      inInr: false,
    });
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      currency: 'USD',
      value: 600,
      valueInr: 51000,
      pl: -100,
      avgPrice: 70,
      portfolio: 'Me',
    });
  });

  it('estimates INR cost at the market rate without recorded deposits', () => {
    const [row] = buildStockRows(holdings, {
      prices,
      usdInr: 85,
      portfolioNames: names,
      portfolioIds: ['me'],
      today: '2026-11-04',
      market: 'US',
      inInr: true,
    });
    expect(row).toMatchObject({ currency: 'INR', value: 51000, invested: 59500, avgPrice: 5950 });
  });

  it('uses each portfolio’s USD-weighted deposit rate for INR cost and the market quote for value', () => {
    const rates = walletFundingRates([
      { portfolio_id: 'me', amount: 50, exchange_rate: 80 },
      { portfolio_id: 'me', amount: 150, exchange_rate: 96 },
      { portfolio_id: 'other', amount: 200, exchange_rate: 90 },
    ]);
    const positions = [holding({}), holding({ id: 's2', portfolio_id: 'other' })];
    const [me, other] = buildStockRows(positions, {
      prices,
      usdInr: 85,
      portfolioNames: names,
      portfolioIds: ['me', 'other'],
      today: '2026-11-04',
      market: 'US',
      inInr: true,
      fundingRates: rates,
    });
    expect(me).toMatchObject({
      invested: 64400,
      avgPrice: 6440,
      value: 51000,
      price: 5100,
      pl: -13400,
      dayChange: -1700,
    });
    expect(me.plPercent).toBeCloseTo((-13400 / 64400) * 100);
    expect(other).toMatchObject({ invested: 63000, value: 51000, pl: -12000 });
    const [withoutQuote] = buildStockRows(positions, {
      prices,
      usdInr: null,
      portfolioNames: names,
      portfolioIds: ['me'],
      today: '2026-11-04',
      market: 'US',
      inInr: true,
      fundingRates: rates,
    });
    expect(withoutQuote).toMatchObject({ invested: 64400, value: null, pl: null });
  });

  it('has no INR values without an exchange rate', () => {
    const [row] = buildStockRows(holdings, {
      prices,
      usdInr: null,
      portfolioNames: names,
      portfolioIds: ['me'],
      today: '2026-11-04',
      market: 'US',
      inInr: true,
    });
    expect(row.value).toBeNull();
    expect(row.avgPrice).toBeNull();
    expect(row.invested).toBeNull();
  });

  it('keeps Indian stocks in INR', () => {
    const [row] = buildStockRows(holdings, {
      prices,
      usdInr: 85,
      portfolioNames: names,
      portfolioIds: ['me'],
      today: '2026-11-04',
      market: 'IN',
      inInr: false,
    });
    expect(row).toMatchObject({ symbol: 'SAMPLEIN', currency: 'INR', value: 15000 });
  });
});

describe('withReturns', () => {
  const india = buildStockRows(holdings, {
    prices,
    usdInr: 85,
    portfolioNames: names,
    portfolioIds: ['me'],
    today: '2026-11-04',
    market: 'IN',
    inInr: false,
  });
  const withTrades = (quantity: number) => {
    const trades = [
      {
        portfolio_id: 'me',
        symbol: 'SAMPLEIN',
        entry_date: '2025-11-04',
        side: 'buy',
        quantity,
        price: 1200,
      },
    ];
    const held = india.map(({ holding: h, value }) => ({ ...h, value }));
    return withReturns(india, stockReturns(trades, held, '2026-11-04'));
  };

  it('adds the XIRR when the trades match the holding', () => {
    const [row] = withTrades(10);
    expect(row.xirr).toBeCloseTo(0.25, 6);
    expect(row.shareWarning).toBeNull();
    expect(toCsv(INDIA_CSV_COLUMNS, [row]).split('\r\n')[0]).toMatch(/,Today,XIRR %$/);
  });

  it('warns when they do not', () => {
    expect(withTrades(8)[0]).toMatchObject({
      xirr: null,
      shareWarning: 'Trades add up to 8 shares, holdings have 10.',
    });
    expect(withTrades(1)[0].shareWarning).toBe('Trades add up to 1 share, holdings have 10.');
  });

  it('leaves a stock without trades as it is', () => {
    expect(withReturns(india, stockReturns([], [], '2026-11-04'))).toEqual(india);
  });
});

describe('validateStockForm', () => {
  const base = { ...emptyStockForm('me', 'IN'), symbol: ' samplein ', quantity: '10' };

  it('derives the average price from the amount invested', () => {
    expect(validateStockForm({ ...base, invested: '14,000' }).value).toEqual({
      portfolio_id: 'me',
      market: 'IN',
      currency: 'INR',
      symbol: 'SAMPLEIN',
      name: null,
      quantity: 10,
      invested: 14000,
      avg_price: 1400,
    });
  });

  it('derives the amount invested from the average price, in USD for US stocks', () => {
    const { value } = validateStockForm({
      ...base,
      market: 'US',
      symbol: 'smpl',
      avgPrice: '150.5',
    });
    expect(value).toMatchObject({ currency: 'USD', invested: 1505, avg_price: 150.5 });
  });

  it('leaves the average price empty for zero quantity', () => {
    const { value } = validateStockForm({ ...base, quantity: '0', invested: '500' });
    expect(value?.avg_price).toBeNull();
  });

  it('needs the invested amount or the average price, and a valid symbol', () => {
    expect(validateStockForm(base).errors.invested).toBe(
      'Enter the amount invested or the average price.',
    );
    expect(validateStockForm({ ...base, symbol: 'bad symbol!', invested: '1' }).errors.symbol).toBe(
      'Enter the stock symbol or ticker used by the exchange.',
    );
    expect(
      validateStockForm({ ...base, portfolioId: '', symbol: '', quantity: 'x', avgPrice: '-1' })
        .errors,
    ).toEqual({
      portfolioId: 'Choose a portfolio.',
      symbol: 'Enter the symbol.',
      quantity: 'Enter a number, e.g. 1250.50.',
      avgPrice: 'Must be zero or more.',
    });
  });

  it('round-trips a saved holding', () => {
    expect(validateStockForm(stockFormFrom(holding({}))).value).toMatchObject({
      symbol: 'SMPL',
      market: 'US',
      invested: 700,
      avg_price: 70,
    });
  });
});

describe('leftOutWarning', () => {
  const portfolios = new Map([
    ['p1', 'Me'],
    ['p2', 'Family'],
  ]);

  it('names every stock left out, one line per reason', () => {
    const stock = { portfolio_id: 'p1' };
    expect(
      leftOutWarning(
        [
          { ...stock, symbol: 'UNTRADED', reason: 'no-trades' },
          { ...stock, symbol: 'ZGONE', reason: 'not-held' },
          { ...stock, symbol: 'GONE', reason: 'not-held' },
          { ...stock, symbol: 'SHORT', reason: 'shares-differ' },
          { ...stock, symbol: 'NOPRICE', reason: 'no-price' },
        ],
        null,
      ).split('\n'),
    ).toEqual([
      'Not in your holdings, and trades do not add up to zero: GONE, ZGONE.',
      'Trades and holdings have different share counts: SHORT.',
      'In your holdings, but no trades: UNTRADED.',
      'No price yet: NOPRICE.',
    ]);
  });

  it('names the same symbol once per portfolio', () => {
    const stock = { symbol: 'GONE', reason: 'not-held' } as const;
    expect(
      leftOutWarning(
        [
          { ...stock, portfolio_id: 'p1' },
          { ...stock, portfolio_id: 'p2' },
        ],
        portfolios,
      ),
    ).toBe('Not in your holdings, and trades do not add up to zero: GONE (Family), GONE (Me).');
  });
});
