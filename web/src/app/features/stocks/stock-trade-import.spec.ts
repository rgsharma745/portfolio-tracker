import type { StockTrade } from '../../core/data/stock-trades.service';
import {
  StockTradeCsvRow,
  parseStockTradeCsv,
  planTradeImport,
  toTradeInputs,
} from './stock-trade-import';

const TODAY = '2026-11-10';
const HEADER = 'segment,tradingsymbol,quantity,price,order_execution_time,trade_type';
const parse = (...rows: string[]) => parseStockTradeCsv([HEADER, ...rows].join('\n'), TODAY);
const ROW = 'EQ,SAMPLEIN,10,529.45,03-10-2024,buy';
const NO_CHOICES = new Map<number, boolean>();

const NO_IDS = {
  instrument_id: null,
  trade_id: null,
  order_id: null,
  external_trade_type: null,
};
const IDS = {
  instrument_id: 'a1b2c3d4e5',
  trade_id: '1000001',
  order_id: '1000000000000000001',
  external_trade_type: null,
};

const saved = (over: Partial<StockTrade> = {}): StockTrade => ({
  id: 't1',
  owner_id: 'o1',
  portfolio_id: 'p1',
  symbol: 'SAMPLEIN',
  entry_date: '2024-10-03',
  side: 'buy',
  quantity: 10,
  price: 529.45,
  ...NO_IDS,
  created_at: '',
  updated_at: '',
  ...over,
});

const tradebook = (order: string, trade: string, external = '') =>
  parseStockTradeCsv(
    [
      'segment,tradingsymbol,client_id,instrument_id,exchange,quantity,price,order_execution_time,trade_id,order_id,pledged,trade_type,external_trade_type',
      `EQ,SAMPLEIN,ZZ0000,a1b2c3d4e5,BSE,10,529.45,03-10-2024,${trade},${order},false,buy,${external}`,
    ].join('\n'),
    TODAY,
  );

describe('parseStockTradeCsv', () => {
  it('reads dates day first', () => {
    expect(parse(ROW)).toEqual({
      rows: [
        {
          symbol: 'SAMPLEIN',
          entry_date: '2024-10-03',
          side: 'buy',
          quantity: 10,
          price: 529.45,
          ids: NO_IDS,
        },
      ],
      otherSegments: 0,
    });
  });

  it.each([
    ['2024-10-03', '2024-10-03'],
    ['3/10/2024', '2024-10-03'],
    ['03-10-2024 09:15', '2024-10-03'],
    ['03-10-2024 09:15:30', '2024-10-03'],
    ['03-10-2024 9:15 AM', '2024-10-03'],
    ['2024-10-03T09:15:30', '2024-10-03'],
  ])('reads the date in "%s" and drops any time', (text, date) => {
    expect(parse(`EQ,SAMPLEIN,10,5,${text},buy`).rows[0].entry_date).toBe(date);
  });

  it('finds columns by name in any order and case, and ignores others', () => {
    const text = [
      '\uFEFFTrade_Type,ISIN,Price,Quantity,TradingSymbol,Segment,Order_Execution_Time',
      'SELL,X,12.5,"1,200",sample-in,eq,03-10-2024',
    ].join('\r\n');
    expect(parseStockTradeCsv(text, TODAY).rows).toEqual([
      {
        symbol: 'SAMPLE-IN',
        entry_date: '2024-10-03',
        side: 'sell',
        quantity: 1200,
        price: 12.5,
        ids: NO_IDS,
      },
    ]);
  });

  it('leaves out other segments without checking them, and counts them', () => {
    const { rows, otherSegments } = parse(ROW, 'FO,BAD SYMBOL,x,,,', 'CDS,USDINR,1,80,x,buy');
    expect(rows).toHaveLength(1);
    expect(otherSegments).toBe(2);
    expect(() => parse('FO,SAMPLEIN,1,1,03-10-2024,buy')).toThrow('contains no EQ trades');
  });

  it.each([
    [',SAMPLEIN,1,1,03-10-2024,buy', 'needs a segment'],
    ['EQ,BAD SYMBOL,1,1,03-10-2024,buy', 'needs an NSE symbol in tradingsymbol'],
    ['EQ,SAMPLEIN,0,1,03-10-2024,buy', 'needs more than zero for quantity'],
    ['EQ,SAMPLEIN,1,0,03-10-2024,sell', 'needs more than zero for price'],
    ['EQ,SAMPLEIN,1,0.00001,03-10-2024,buy', 'needs more than zero for price'],
    ['EQ,SAMPLEIN,1,,03-10-2024,buy', 'needs a valid non-negative number for price'],
    ['EQ,SAMPLEIN,1.00001,1,03-10-2024,buy', 'needs a valid non-negative number for quantity'],
    ['EQ,SAMPLEIN,1,-1,03-10-2024,buy', 'needs a valid non-negative number for price'],
    ['EQ,SAMPLEIN,1,1,10-13-2024,buy', 'needs order_execution_time as DD-MM-YYYY or YYYY-MM-DD'],
    ['EQ,SAMPLEIN,1,1,31-02-2024,buy', 'needs order_execution_time as DD-MM-YYYY or YYYY-MM-DD'],
    ['EQ,SAMPLEIN,1,1,11-11-2026,buy', 'has a date in the future'],
    ['EQ,SAMPLEIN,1,1,03-10-2024,hold', 'needs buy or sell for trade_type'],
    ['EQ,SAMPLEIN,1,1,03-10-2024', 'has the wrong number of columns'],
  ])('refuses the whole file for "%s"', (row, message) => {
    expect(() => parse(ROW, row)).toThrow(`CSV row 3 ${message}.`);
  });

  it.each([
    ['529.456789', 529.4568],
    ['529.45674999999', 529.4567],
    ['"1,529.99995"', 1530],
    ['529.4500000000001', 529.45],
  ])('rounds the price %s to 4 decimals', (text, price) => {
    expect(parse(`EQ,SAMPLEIN,1,${text},03-10-2024,buy`).rows[0].price).toBe(price);
  });

  it('reads a buy at price 0 as free shares', () => {
    expect(parse('EQ,SAMPLEIN,5,0.00,03-10-2024,buy').rows[0]).toMatchObject({
      side: 'buy',
      quantity: 5,
      price: 0,
    });
  });

  it('keeps four of the extra columns of a 13-column tradebook, and not the client ID', () => {
    const csv = tradebook('1000000000000000001', '1000001', 'primary');
    expect(csv.rows).toEqual([
      {
        symbol: 'SAMPLEIN',
        entry_date: '2024-10-03',
        side: 'buy',
        quantity: 10,
        price: 529.45,
        ids: { ...IDS, external_trade_type: 'primary' },
      },
    ]);
    const inputs = toTradeInputs(planTradeImport(csv.rows, [], 'p1', NO_CHOICES), 'p1');
    expect(inputs[0]).toMatchObject({ ...IDS, external_trade_type: 'primary' });
    expect(JSON.stringify(inputs)).not.toContain('ZZ0000');
  });

  it('reads an empty ID as none, and refuses one a spreadsheet shortened', () => {
    expect(tradebook('1', '2').rows[0].ids.external_trade_type).toBeNull();
    expect(() => tradebook('1.72793E+18', '2')).toThrow(
      'CSV row 2 has a shortened order_id (1.72793E+18)',
    );
    expect(() => tradebook('1', '2'.repeat(65))).toThrow('at most 64 characters for trade_id');
  });

  it('names the first five bad rows and counts the rest', () => {
    const bad = Array.from({ length: 7 }, () => 'EQ,SAMPLEIN,0,1,03-10-2024,buy');
    expect(() => parse(...bad)).toThrow(/CSV row 6 .*\. 2 more rows need fixing\.$/);
  });

  it('explains a file with other headers, or with nothing in it', () => {
    expect(() => parseStockTradeCsv('Symbol,Qty\nSMPL,1', TODAY)).toThrow(
      'Headers found in this file: Symbol, Qty. Use one column each for segment, tradingsymbol',
    );
    expect(() => parseStockTradeCsv(`${HEADER},price`, TODAY)).toThrow('Use one column each');
    expect(() => parseStockTradeCsv('', TODAY)).toThrow('This file is empty.');
    expect(() => parse()).toThrow('The CSV contains no trades.');
  });
});

describe('planTradeImport', () => {
  describe('with order and trade IDs', () => {
    const [row] = tradebook('1000000000000000001', '1000001').rows;
    const other = { ...row, ids: { ...row.ids, trade_id: '1000002' } };
    const plan = (rows: StockTradeCsvRow[], entries: StockTrade[]) =>
      planTradeImport(rows, entries, 'p1', NO_CHOICES);

    it('still matches a trade that was edited after the import', () => {
      const edited = saved({ ...IDS, price: 530, symbol: 'RENAMED' });
      expect(plan([row], [edited])[0]).toMatchObject({ saved: true, fillId: null });
    });

    it('takes equal trades with other IDs as new', () => {
      const result = plan([other, row], [saved(IDS)]);
      expect(result.map((r) => [r.saved, r.fillId])).toEqual([
        [false, null],
        [true, null],
      ]);
    });

    it('imports every row, even with the same IDs and values, and counts the saved ones', () => {
      const same = [row, row, row];
      expect(plan(same, []).map((r) => r.included)).toEqual([true, true, true]);
      const one = plan(same, [saved(IDS)]);
      expect(one.map((r) => r.saved)).toEqual([true, false, false]);
      const all = ['t1', 't2', 't3'].map((id) => saved({ ...IDS, id }));
      expect(plan(same, all).every((r) => r.saved && r.fillId === null)).toBe(true);
      // Saved without IDs: each row fills a different trade
      const bare = ['t1', 't2', 't3'].map((id) => saved({ id }));
      expect(plan(same, bare).map((r) => r.fillId)).toEqual(['t1', 't2', 't3']);
    });

    it('imports different trades that share a placeholder ID', () => {
      const ids = { ...IDS, order_id: '0', trade_id: '0' };
      const trades = [
        { ...row, ids },
        { ...row, ids, symbol: 'OTHER' },
        { ...row, ids },
      ];
      expect(plan(trades, []).every((r) => r.included)).toBe(true);
      const again = trades.map(({ symbol }, i) => saved({ ...ids, symbol, id: `t${i}` }));
      expect(plan(trades, again).every((r) => r.saved && r.fillId === null)).toBe(true);
    });

    it('adds the IDs to equal trades saved without them, once each', () => {
      const result = plan([row, other], [saved()]);
      expect(result.map((r) => [r.saved, r.fillId])).toEqual([
        [true, 't1'],
        [false, null],
      ]);
      const inputs = toTradeInputs(result, 'p1');
      expect(inputs).toHaveLength(2);
      expect(inputs[0]).toMatchObject({ id: 't1', ...IDS });
      expect(inputs[1]).toMatchObject({ trade_id: '1000002' });
      expect(inputs[1].id).not.toBe('t1');
    });

    it('matches a file without IDs to trades that have them', () => {
      expect(plan(parse(ROW).rows, [saved(IDS)])[0]).toMatchObject({ saved: true, fillId: null });
    });
  });

  it('matches a rounded price when the file is imported again', () => {
    const again = parse('EQ,SAMPLEIN,10,529.450012345,03-10-2024,buy').rows;
    expect(planTradeImport(again, [saved()], 'p1', NO_CHOICES)[0].saved).toBe(true);
  });

  const { rows } = parse(ROW, ROW, 'EQ,SAMPLEIN,10,529.45,03-10-2024,sell');

  it('counts matches, so a second equal fill is new', () => {
    const plan = planTradeImport(rows, [saved()], 'p1', NO_CHOICES);
    expect(plan.map((row) => [row.saved, row.included])).toEqual([
      [true, false],
      [false, true],
      [false, true],
    ]);
  });

  it('compares with the chosen portfolio only, and with every field', () => {
    const others = [
      saved({ portfolio_id: 'p2' }),
      saved({ price: 529.4 }),
      saved({ quantity: 11 }),
      saved({ entry_date: '2024-10-04' }),
      saved({ symbol: 'SAMPLEIN2' }),
    ];
    expect(planTradeImport(rows, others, 'p1', NO_CHOICES).some((row) => row.saved)).toBe(false);
    expect(planTradeImport(rows, [saved()], null, NO_CHOICES).some((row) => row.saved)).toBe(false);
  });

  it('saves only the ticked rows', () => {
    const plan = planTradeImport(rows, [saved()], 'p1', new Map([[2, false]]));
    expect(toTradeInputs(plan, 'p1')).toEqual([
      {
        id: expect.any(String) as string,
        portfolio_id: 'p1',
        symbol: 'SAMPLEIN',
        entry_date: '2024-10-03',
        side: 'buy',
        quantity: 10,
        price: 529.45,
        ...NO_IDS,
      },
    ]);
  });
});
