import {
  StockTradeInput,
  TradedHolding,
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
    expect(stocks.get('p1 SHORT')).toEqual({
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
