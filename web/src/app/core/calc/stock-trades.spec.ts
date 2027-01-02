import {
  StockTradeInput,
  TradedHolding,
  currentSymbols,
  soldStocks,
  stockKey,
  stockReturns,
  tradeTotals,
} from './stock-trades';

const TODAY = '2026-01-01';
const trade = (over: Partial<StockTradeInput> = {}): StockTradeInput => ({
  portfolio_id: 'p1',
  symbol: 'SMPL',
  entry_date: '2025-01-01',
  side: 'buy',
  quantity: 10,
  price: 100,
  ...over,
});
const holding = (over: Partial<TradedHolding> = {}): TradedHolding => ({
  portfolio_id: 'p1',
  symbol: 'SMPL',
  quantity: 10,
  value: 1100,
  ...over,
});
const KEY = stockKey(trade());

describe('stockReturns', () => {
  it('uses today’s value as the last inflow of an open stock', () => {
    const { stocks, xirr, leftOut } = stockReturns([trade()], [holding()], TODAY);
    expect(stocks.get(KEY)).toMatchObject({ tradeShares: 10, heldShares: 10, matches: true });
    expect(stocks.get(KEY)?.xirr).toBeCloseTo(0.1, 6);
    expect(xirr).toBeCloseTo(0.1, 6);
    expect(leftOut).toEqual([]);
  });

  it('covers a fully sold stock, which needs no holding or price', () => {
    const sold = trade({ side: 'sell', entry_date: '2026-01-01', price: 120 });
    const result = stockReturns([trade(), sold], [], '2026-06-01');
    expect(result.stocks.get(KEY)).toMatchObject({ tradeShares: 0, heldShares: 0, matches: true });
    expect(result.xirr).toBeCloseTo(0.2, 6);
    expect(result.leftOut).toEqual([]);
  });

  it('counts bonus shares bought at price 0 as shares but not as money', () => {
    const bonus = trade({ entry_date: '2025-06-01', price: 0 });
    const result = stockReturns([trade(), bonus], [holding({ quantity: 20, value: 1300 })], TODAY);
    expect(result.stocks.get(KEY)?.matches).toBe(true);
    expect(result.xirr).toBeCloseTo(0.3, 6);
  });

  it('leaves out stocks that do not match, have no price or have no trades', () => {
    const trades = [
      trade(),
      trade({ symbol: 'SHORT', quantity: 4 }),
      trade({ symbol: 'GONE' }),
      trade({ symbol: 'NOPRICE' }),
    ];
    const holdings = [
      holding(),
      holding({ symbol: 'SHORT', quantity: 5 }),
      holding({ symbol: 'NOPRICE', value: null }),
      holding({ symbol: 'UNTRADED' }),
      holding({ symbol: 'EMPTY', quantity: 0, value: 0 }),
    ];
    const { stocks, xirr, leftOut } = stockReturns(trades, holdings, TODAY);
    expect(stocks.get('p1 SHORT')).toMatchObject({
      tradeShares: 4,
      heldShares: 5,
      matches: false,
      xirr: null,
    });
    expect(stocks.get('p1 GONE')).toMatchObject({ matches: false, xirr: null });
    expect(stocks.get('p1 NOPRICE')).toMatchObject({ matches: true, xirr: null });
    expect(stocks.has('p1 UNTRADED')).toBe(false);
    expect(xirr).toBeCloseTo(0.1, 6);
    expect(leftOut).toEqual([
      { portfolio_id: 'p1', symbol: 'SHORT', reason: 'shares-differ' },
      { portfolio_id: 'p1', symbol: 'GONE', reason: 'not-held' },
      { portfolio_id: 'p1', symbol: 'NOPRICE', reason: 'no-price' },
      { portfolio_id: 'p1', symbol: 'UNTRADED', reason: 'no-trades' },
    ]);
  });

  it('keeps the same stock in two portfolios apart', () => {
    const trades = [trade(), trade({ portfolio_id: 'p2', quantity: 3 })];
    const holdings = [holding(), holding({ portfolio_id: 'p2', quantity: 4 })];
    const { stocks } = stockReturns(trades, holdings, TODAY);
    expect(stocks.get('p1 SMPL')?.matches).toBe(true);
    expect(stocks.get('p2 SMPL')?.matches).toBe(false);
  });

  it('allows a 0.0001 share difference and float noise, but no more', () => {
    const parts = Array.from({ length: 10 }, () => trade({ quantity: 0.1 }));
    const matches = (quantity: number) =>
      stockReturns(parts, [holding({ quantity })], TODAY).stocks.get(KEY)?.matches;
    expect(matches(1)).toBe(true);
    expect(matches(1.0001)).toBe(true);
    expect(matches(1.0002)).toBe(false);
  });

  it('has no XIRR without trades', () => {
    expect(stockReturns([], [], TODAY)).toMatchObject({ xirr: null, leftOut: [] });
  });
});

describe('tradeTotals', () => {
  it('adds up what was bought and sold', () => {
    const rows = [trade(), trade({ side: 'sell', quantity: 4, price: 150 }), trade({ price: 0 })];
    expect(tradeTotals(rows)).toEqual({ bought: 1000, sold: 600 });
  });
});

describe('renamed stocks', () => {
  const old = trade({ symbol: 'OLDCO', instrument_id: 'i1', quantity: 4 });
  const now = trade({
    symbol: 'NEWCO',
    instrument_id: 'i1',
    quantity: 6,
    entry_date: '2025-06-01',
  });
  const names = (trades: StockTradeInput[], holdings: TradedHolding[] = []) =>
    Object.fromEntries(currentSymbols(trades, holdings));

  it('counts trades with the same instrument ID as one stock', () => {
    const { stocks, leftOut } = stockReturns([old, now], [holding({ symbol: 'NEWCO' })], TODAY);
    expect([...stocks.keys()]).toEqual(['p1 NEWCO']);
    expect(stocks.get('p1 NEWCO')).toMatchObject({ tradeShares: 10, matches: true });
    expect(leftOut).toEqual([]);
  });

  it('covers a renamed stock that is fully sold, under its latest symbol', () => {
    const sold = { ...now, side: 'sell', quantity: 4 };
    const { stocks, leftOut } = stockReturns([sold, old], [], TODAY);
    expect([...stocks.keys()]).toEqual(['p1 NEWCO']);
    expect(leftOut).toEqual([]);
  });

  it('prefers the symbol in the holdings to the latest one traded', () => {
    expect(names([old, now], [holding({ symbol: 'OLDCO' })])).toEqual({
      'p1 OLDCO': 'OLDCO',
      'p1 NEWCO': 'OLDCO',
    });
  });

  it('follows several renames, and takes trades without an ID along by symbol', () => {
    const byHand = trade({ symbol: 'OLDCO', instrument_id: null, entry_date: '2024-01-01' });
    const other = trade({ symbol: 'NEWCO', instrument_id: 'i2', entry_date: '2025-07-01' });
    const last = trade({ symbol: 'LASTCO', instrument_id: 'i2', entry_date: '2025-08-01' });
    expect(names([byHand, old, now, other, last])).toEqual({
      'p1 OLDCO': 'LASTCO',
      'p1 NEWCO': 'LASTCO',
      'p1 LASTCO': 'LASTCO',
    });
  });

  it('keeps two held symbols, other IDs and other portfolios apart', () => {
    const both = [
      holding({ symbol: 'OLDCO', quantity: 4 }),
      holding({ symbol: 'NEWCO', quantity: 6 }),
    ];
    expect(names([old, now], both)).toEqual({ 'p1 OLDCO': 'OLDCO', 'p1 NEWCO': 'NEWCO' });
    expect(names([old, { ...now, instrument_id: 'i2' }])['p1 OLDCO']).toBe('OLDCO');
    expect(names([old, { ...now, portfolio_id: 'p2' }])['p1 OLDCO']).toBe('OLDCO');
    expect(
      names([
        { ...old, instrument_id: null },
        { ...now, instrument_id: null },
      ]),
    ).toEqual({
      'p1 OLDCO': 'OLDCO',
      'p1 NEWCO': 'NEWCO',
    });
  });

  describe('with the owner’s mapping', () => {
    const plain = { ...old, instrument_id: null };
    const map = new Map([['OLDCO', 'HELDCO']]);
    const mapped = (trades: StockTradeInput[], by = map, holdings: TradedHolding[] = []) =>
      Object.fromEntries(currentSymbols(trades, holdings, by));

    it('counts the trades towards the holding, in every portfolio', () => {
      const held = [holding({ symbol: 'HELDCO', quantity: 4 })];
      const { stocks, leftOut } = stockReturns([plain], held, TODAY, map);
      expect(stocks.get('p1 HELDCO')).toMatchObject({ tradeShares: 4, matches: true });
      expect(leftOut).toEqual([]);
      expect(mapped([plain, { ...plain, portfolio_id: 'p2' }])).toEqual({
        'p1 OLDCO': 'HELDCO',
        'p2 OLDCO': 'HELDCO',
      });
    });

    it('wins over the instrument ID, and takes its other symbols along', () => {
      expect(mapped([old, now])).toEqual({ 'p1 OLDCO': 'HELDCO', 'p1 NEWCO': 'HELDCO' });
      // NEWCO is held, so only the mapped symbol moves
      expect(mapped([old, now], map, [holding({ symbol: 'NEWCO' })])).toEqual({
        'p1 OLDCO': 'HELDCO',
        'p1 NEWCO': 'NEWCO',
      });
    });

    it('follows a chain, and ignores a loop', () => {
      const chain = new Map([
        ['OLDCO', 'MIDCO'],
        ['MIDCO', 'HELDCO'],
      ]);
      expect(mapped([plain], chain)).toEqual({ 'p1 OLDCO': 'HELDCO' });
      const loop = new Map([
        ['OLDCO', 'MIDCO'],
        ['MIDCO', 'OLDCO'],
      ]);
      expect(mapped([plain], loop)).toEqual({ 'p1 OLDCO': 'OLDCO' });
    });
  });
});

describe('soldStocks', () => {
  it('lists only stocks with every share sold, over all their trades', () => {
    const sale = { side: 'sell', entry_date: '2025-06-01' };
    const trades = [
      trade({ symbol: 'GONE', quantity: 4, price: 100 }),
      trade({ symbol: 'GONE', ...sale, quantity: 1, price: 120 }),
      trade({ symbol: 'GONE', ...sale, entry_date: '2025-07-01', quantity: 3, price: 150 }),
      trade({ symbol: 'PART', quantity: 4 }),
      trade({ symbol: 'PART', ...sale, quantity: 1 }),
      trade({ symbol: 'GAP', quantity: 4 }),
      trade({ symbol: 'GAP', ...sale, quantity: 3 }),
    ];
    const returns = stockReturns(trades, [holding({ symbol: 'PART', quantity: 3 })], TODAY);
    const [gone, ...others] = soldStocks(returns);
    expect(others).toEqual([]);
    expect(gone).toMatchObject({
      symbol: 'GONE',
      portfolio_id: 'p1',
      bought: 400,
      sold: 570,
      lastTrade: '2025-07-01',
    });
    expect(gone.xirr).toBeGreaterThan(0);
  });
});
