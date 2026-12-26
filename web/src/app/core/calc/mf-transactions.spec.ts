import { describe, expect, it } from 'vitest';
import {
  mfLiveXirr,
  mfPaid,
  mfTradeTotals,
  mfXirr,
  mfPositionKey,
  mfXirrByPosition,
} from './mf-transactions';

const indexFund = { scheme_code: '123456', scheme_name: 'Index Fund' };
const manualFund = { scheme_code: '654321', scheme_name: 'Manual Fund' };

const transactions = [
  {
    ...indexFund,
    portfolio_id: 'p1',
    folio: 'f1',
    transaction_date: '2024-01-01',
    transaction_type: 'PURCHASE',
    amount: 100,
  },
  {
    ...indexFund,
    portfolio_id: 'p1',
    folio: 'f1',
    transaction_date: '2024-07-01',
    transaction_type: 'PURCHASE_SIP',
    amount: 100,
  },
  {
    ...indexFund,
    portfolio_id: 'p1',
    folio: 'f1',
    transaction_date: '2024-09-01',
    transaction_type: 'SWITCH_OUT',
    amount: 50,
  },
  {
    ...indexFund,
    portfolio_id: 'p2',
    folio: 'f2',
    transaction_date: '2024-01-01',
    transaction_type: 'PURCHASE',
    amount: 100,
  },
] as const;

describe('mfPaid', () => {
  it('adds stamp duty to a purchase and drops the sign', () => {
    expect(mfPaid({ amount: 1999.9, stamp_duty: 0.1 })).toBeCloseTo(2000, 10);
    expect(mfPaid({ amount: -450, stamp_duty: null })).toBe(450);
    expect(mfPaid({ amount: 100 })).toBe(100);
    expect(mfPaid({ amount: 0 })).toBe(0);
    expect(mfPaid({ amount: null })).toBeNull();
  });

  it('is the outflow used for XIRR and the invested total', () => {
    const row = { ...transactions[0], transaction_date: '2023-01-01', amount: 99, stamp_duty: 1 };
    const current = [{ ...indexFund, portfolio_id: 'p1', folio: 'f1', value: 110 }];
    expect(mfXirr([row], current, ['p1'], '2024-01-01')).toBeCloseTo(0.1, 10);
    expect(mfTradeTotals([{ ...row, transaction_side: 'buy' }]).buy).toBe(100);
  });
});

describe('mutual fund transaction XIRR', () => {
  it('uses the imported purchase and current value for an Actual/365 annual return', () => {
    const history = [
      {
        ...indexFund,
        portfolio_id: 'p1',
        folio: 'f1',
        transaction_date: '2023-01-01',
        transaction_type: 'PURCHASE',
        amount: 100,
      },
    ];
    const current = [{ ...indexFund, portfolio_id: 'p1', folio: 'f1', value: 110 }];

    expect(mfXirr(history, current, ['p1'], '2024-01-01')).toBeCloseTo(0.1, 10);
    expect(
      mfXirrByPosition(history, current, ['p1'], '2024-01-01').get(mfPositionKey(current[0])),
    ).toBeCloseTo(0.1, 10);
  });

  it('calculates selected and all-portfolio XIRR from external flows and current value', () => {
    const holdings = [
      { ...indexFund, portfolio_id: 'p1', folio: 'f1', value: 250 },
      { ...indexFund, portfolio_id: 'p2', folio: 'f2', value: 125 },
    ];
    expect(mfXirr(transactions, holdings, ['p1'], '2025-01-01')).not.toBeNull();
    expect(mfXirr(transactions, holdings, ['p1', 'p2'], '2025-01-01')).not.toBeNull();
    expect(mfXirr(transactions, holdings, ['p2'], '2025-01-01')).not.toBeNull();
    expect(mfXirr(transactions, holdings, ['p2'], '2025-01-01')).not.toBe(
      mfXirr(transactions, holdings, ['p1', 'p2'], '2025-01-01'),
    );
  });

  it('reports folio returns independently and excludes unpriced holdings', () => {
    const rows = mfXirrByPosition(
      transactions,
      [
        { ...indexFund, portfolio_id: 'p1', folio: 'f1', value: 250 },
        { ...indexFund, portfolio_id: 'p2', folio: 'f2', value: null },
      ],
      ['p1', 'p2'],
      '2025-01-01',
    );
    expect(rows.size).toBe(2);
    expect(rows.get(mfPositionKey(transactions[0]))).not.toBeNull();
    expect(rows.get(mfPositionKey(transactions[3]))).toBeNull();
  });

  it('returns the money of a reversed purchase, and takes back an undone redemption', () => {
    const bought = { ...transactions[0], transaction_date: '2023-01-01' };
    const current = [{ ...indexFund, portfolio_id: 'p1', folio: 'f1', units: 1, value: 110 }];
    const reversal = { ...bought, transaction_type: 'REVERSAL' };
    const undone = [
      [
        { ...bought, amount: 40 },
        { ...reversal, amount: -40 },
      ],
      [
        { ...bought, transaction_type: 'REDEMPTION', amount: -40 },
        { ...reversal, amount: 40 },
      ],
    ];
    for (const pair of undone) {
      const rows = [bought, ...pair];
      const key = mfPositionKey(bought);
      expect(mfXirr(rows, current, ['p1'], '2024-01-01')).toBeCloseTo(0.1, 10);
      expect(mfLiveXirr(rows, current, ['p1'], '2024-01-01')).toBeCloseTo(0.1, 10);
      expect(mfXirrByPosition(rows, current, ['p1'], '2024-01-01').get(key)).toBeCloseTo(0.1, 10);
    }
  });

  it('returns null when the scoped holdings are not valued', () => {
    expect(
      mfXirr(
        transactions,
        [{ ...indexFund, portfolio_id: 'p1', folio: 'f1', value: null }],
        ['p1'],
        '2025-01-01',
      ),
    ).toBeNull();
  });

  it('excludes manual holdings without transaction flows from portfolio XIRR', () => {
    const history = [
      {
        ...indexFund,
        portfolio_id: 'p1',
        folio: 'f1',
        transaction_date: '2024-01-01',
        transaction_type: 'PURCHASE',
        amount: 100,
      },
    ];
    const withManual = mfXirr(
      history,
      [
        { ...indexFund, portfolio_id: 'p1', folio: 'f1', value: 150 },
        { ...manualFund, portfolio_id: 'p1', folio: 'f1', value: null },
        { ...manualFund, portfolio_id: 'p1', folio: 'f1', value: 500 },
      ],
      ['p1'],
      '2025-01-01',
    );
    const onlyImported = mfXirr(
      history,
      [{ ...indexFund, portfolio_id: 'p1', folio: 'f1', value: 150 }],
      ['p1'],
      '2025-01-01',
    );

    expect(withManual).toBe(onlyImported);
    const sameFolio = mfXirrByPosition(
      history,
      [
        { ...indexFund, portfolio_id: 'p1', folio: 'f1', value: 150 },
        { ...manualFund, portfolio_id: 'p1', folio: 'f1', value: 500 },
      ],
      ['p1'],
      '2025-01-01',
    );
    expect(sameFolio.size).toBe(1);
    expect(sameFolio.get(mfPositionKey(history[0]))).toBe(onlyImported);
    const manualOnlyFolios = mfXirrByPosition(
      history,
      [{ ...indexFund, portfolio_id: 'p1', folio: 'manual-only', value: 500 }],
      ['p1'],
      '2025-01-01',
    );
    expect(manualOnlyFolios.size).toBe(0);
  });

  it('calculates a closed folio from its realized flows without a terminal value', () => {
    const closed = [
      {
        ...indexFund,
        portfolio_id: 'p1',
        folio: 'f1',
        transaction_date: '2024-01-01',
        transaction_type: 'PURCHASE',
        amount: 100,
      },
      {
        ...indexFund,
        portfolio_id: 'p1',
        folio: 'f1',
        transaction_date: '2024-12-31',
        transaction_type: 'REDEMPTION',
        amount: 110,
      },
    ];
    expect(mfXirr(closed, [], ['p1'], '2025-01-01')).not.toBeNull();
  });
});

describe('portfolio live and overall XIRR', () => {
  it('starts live return at switch-in and keeps the original purchase in overall return', () => {
    const closed = { ...indexFund, portfolio_id: 'p1', folio: 'shared' };
    const open = { ...manualFund, portfolio_id: 'p1', folio: 'shared' };
    const history = [
      { ...closed, transaction_type: 'PURCHASE', transaction_date: '2023-01-01', amount: 100 },
      { ...closed, transaction_type: 'SWITCH_OUT', transaction_date: '2024-01-01', amount: -110 },
      { ...open, transaction_type: 'SWITCH_IN', transaction_date: '2024-01-01', amount: 110 },
    ];
    const holdings = [
      { ...closed, units: 0, value: 0 },
      { ...open, units: 1, value: 132 },
    ];
    const today = '2024-12-31';

    const positions = mfXirrByPosition(history, holdings, ['p1'], today);
    expect(positions.get(mfPositionKey(closed))).toBeCloseTo(0.1);
    expect(positions.get(mfPositionKey(open))).toBeCloseTo(0.2);
    const withUnpriced = mfXirrByPosition(
      history,
      [holdings[0], { ...holdings[1], value: null }],
      ['p1'],
      today,
    );
    expect(withUnpriced.get(mfPositionKey(closed))).toBeCloseTo(0.1);
    expect(withUnpriced.get(mfPositionKey(open))).toBeNull();

    expect(mfLiveXirr(history, holdings, ['p1'], today)).toBeCloseTo(0.2);
    expect(mfXirr(history, holdings, ['p1'], today)).toBeCloseTo(Math.sqrt(1.32) - 1);
    expect(mfLiveXirr(history, holdings, ['p2'], today)).toBeNull();
    expect(mfXirr(history, holdings, ['p2'], today)).toBeNull();
    const unpriced = [holdings[0], { ...holdings[1], value: null }];
    expect(mfLiveXirr(history, unpriced, ['p1'], today)).toBeNull();
    expect(mfXirr(history, unpriced, ['p1'], today)).toBeNull();
  });

  it('keeps realized returns when every position is closed', () => {
    const position = { ...indexFund, portfolio_id: 'p1', folio: 'closed' };
    const history = [
      { ...position, transaction_type: 'PURCHASE', transaction_date: '2023-01-01', amount: 100 },
      { ...position, transaction_type: 'REDEMPTION', transaction_date: '2024-01-01', amount: -110 },
    ];
    const holdings = [{ ...position, units: 0, value: 0 }];
    expect(mfXirr(history, holdings, ['p1'], '2025-01-01')).toBeCloseTo(0.1);
    expect(mfLiveXirr(history, holdings, ['p1'], '2025-01-01')).toBeNull();
  });
});

describe('closed fund trade totals', () => {
  it('sums buy and sell amounts independently and ignores unclassified trades', () => {
    expect(
      mfTradeTotals([
        { transaction_side: 'buy', amount: 900 },
        { transaction_side: 'buy', amount: 100 },
        { transaction_side: 'sell', amount: -1100 },
        { transaction_side: 'sell', amount: null },
        { transaction_side: null, amount: 50 },
      ]),
    ).toEqual({ buy: 1000, sell: 1100 });
    expect(mfTradeTotals([{ transaction_side: 'buy', amount: 0 }])).toEqual({
      buy: 0,
      sell: null,
    });
  });
});
