import { describe, expect, it } from 'vitest';
import {
  MfCashFlowInput,
  cashFlowBreakdown,
  cashFlowFolios,
  cashFlowPeriods,
  cashFlowTotals,
  reportTransactions,
} from './mf-cash-flows';

function transaction(
  transaction_date: string,
  transaction_type = 'PURCHASE_SIP',
  amount: number | null = 1000,
  overrides: Partial<MfCashFlowInput> = {},
): MfCashFlowInput {
  return {
    portfolio_id: 'a',
    scheme_code: 'sample-growth',
    scheme_name: 'Sample Growth',
    folio: '123',
    transaction_date,
    transaction_type,
    amount,
    units: null,
    nav: null,
    balance: null,
    ...overrides,
  };
}

describe('mutual fund cash flows', () => {
  it('buckets dates at both year boundaries and reconciles the monthly and FY figures', () => {
    const today = '2026-04-12';
    const rows = [
      transaction('2025-12-31'),
      transaction('2026-01-01'),
      transaction('2026-03-31'),
      transaction('2026-04-01', 'REDEMPTION', -450),
    ];
    const financial = cashFlowPeriods(rows, 'financial', 2025, today);
    expect(financial.map(({ label, sip, redeemed }) => [label, sip, redeemed])).toEqual([
      ['FY 2026–27', 0, 450],
      ['FY 2025–26', 3000, 0],
    ]);
    expect(
      cashFlowPeriods(rows, 'calendar', 2025, today).map(({ key, sip }) => [key, sip]),
    ).toEqual([
      ['2026', 2000],
      ['2025', 1000],
    ]);
    const months = cashFlowPeriods(rows, 'monthly', 2025, today);
    expect(months.map((month) => month.key)).toEqual([
      '2025-04',
      '2025-05',
      '2025-06',
      '2025-07',
      '2025-08',
      '2025-09',
      '2025-10',
      '2025-11',
      '2025-12',
      '2026-01',
      '2026-02',
      '2026-03',
    ]);
    expect(months[0].sip).toBe(0);
    expect(months.reduce((sum, row) => sum + row.sip, 0)).toBe(financial[1].sip);
    expect(cashFlowPeriods(rows, 'monthly', 2026, today).map((month) => month.key)).toEqual([
      '2026-04',
    ]);
    const calendarMonths = cashFlowPeriods(rows, 'monthly', 2026, today, 'calendar');
    expect(calendarMonths.map(({ key, sip, redeemed }) => [key, sip, redeemed])).toEqual([
      ['2026-01', 1000, 0],
      ['2026-02', 0, 0],
      ['2026-03', 1000, 0],
      ['2026-04', 0, 450],
    ]);
  });

  it('includes closed history, defers future activity, and flags incomplete or reversed rows', () => {
    const date = '2026-04-01';
    const rows = [
      transaction(date),
      transaction(date, 'REDEMPTION', -450, { scheme_name: 'Closed Fund', scheme_code: null }),
      transaction(date, 'SWITCH_OUT', -150),
      transaction(date, 'PURCHASE_SIP', null),
      transaction(date, 'REVERSAL', -1000),
      transaction('2026-05-01'),
      transaction(date, 'PURCHASE_SIP', 500, { portfolio_id: 'inactive' }),
      transaction(date, 'PURCHASE', 500),
      ...['SWITCH_IN', 'SWITCH_OUT_MERGER', 'DIVIDEND_PAYOUT', 'TDS_TAX'].map((type) =>
        transaction(date, type),
      ),
    ];
    const scoped = reportTransactions(rows, ['a'], '2026-04-30');
    expect(scoped).toHaveLength(6);
    expect(cashFlowTotals(scoped)).toMatchObject({
      sip: 1500,
      redeemed: 450,
      switchedOut: 150,
      missingAmounts: 1,
      reversals: 1,
    });
    expect(cashFlowFolios(scoped).some((row) => row.name === 'Closed Fund')).toBe(true);
  });

  it('counts stamp duty in SIP totals and in the cost of a sale, but not for a reversed SIP', () => {
    const buy = (date: string, balance: number) =>
      transaction(date, 'PURCHASE_SIP', 1999.9, { stamp_duty: 0.1, units: 100, nav: 20, balance });
    const rows = [
      buy('2026-04-01', 100),
      transaction('2026-04-02', 'REDEMPTION', -1500, { units: -50, nav: 30, balance: 50 }),
      buy('2026-04-03', 150),
      transaction('2026-04-03', 'REVERSAL', -1999.9, { units: -100, nav: 20, balance: 50 }),
    ];
    const totals = cashFlowTotals(reportTransactions(rows, ['a'], '2026-04-30'));
    expect(totals.sip).toBeCloseTo(2000, 6);
    expect(totals.redemptionCost).toBeCloseTo(1000, 6);
    expect(totals.redemptionPl).toBeCloseTo(500, 6);
    expect(totals.reversals).toBe(0);
  });

  it('cancels a uniquely matched same-day SIP and leaves other instalments intact', () => {
    const date = '2026-04-01';
    const purchase = transaction(date, 'PURCHASE_SIP', 1000, {
      units: 5.123456,
      nav: 195.18,
      balance: 7.234567,
    });
    const reversal = transaction(date, 'REVERSAL', -1000, {
      units: -5.123456,
      nav: 195.18,
      balance: 2.111111,
    });
    const other = { ...purchase, portfolio_id: 'b' };
    const scoped = reportTransactions([reversal, other, purchase], ['a', 'b'], date);
    expect(cashFlowTotals(scoped)).toMatchObject({ sip: 1000, reversals: 0 });
    expect(cashFlowFolios(cashFlowBreakdown(scoped).get('a') ?? [])[0].sip).toBe(0);
    expect(purchase.amount).toBe(1000);
  });

  it('flags ambiguous reversals and cancels an unambiguous ordinary purchase', () => {
    const date = '2026-04-01';
    const purchase = transaction(date, 'PURCHASE_SIP', 1000, { units: 5, nav: 200, balance: 10 });
    const reversal = transaction(date, 'REVERSAL', -1000, { units: -5, nav: 200, balance: 5 });
    const ordinary = { ...purchase, transaction_type: 'PURCHASE' };
    const ambiguous = reportTransactions([purchase, ordinary, reversal], ['a'], date);
    expect(cashFlowTotals(ambiguous)).toMatchObject({ sip: 2000, reversals: 1 });
    const ordinaryOnly = reportTransactions([ordinary, reversal], ['a'], date);
    expect(cashFlowTotals(ordinaryOnly)).toMatchObject({ sip: 0, reversals: 0 });
    const differentBalance = reportTransactions(
      [purchase, { ...reversal, balance: 4 }],
      ['a'],
      date,
    );
    expect(cashFlowTotals(differentBalance)).toMatchObject({ sip: 1000, reversals: 1 });
  });

  it('matches full history FIFO and separates partial redemptions from switch-outs', () => {
    const rows = [
      transaction('2025-03-15', 'PURCHASE_SIP', 1000, { units: 10, balance: 10 }),
      transaction('2025-04-15', 'SWITCH_IN', 1200, { units: 10, balance: 20 }),
      transaction('2026-04-12', 'SWITCH_OUT', -300, { units: -3, balance: 5 }),
      transaction('2026-04-12', 'REDEMPTION', -1600, { units: -12, balance: 8 }),
    ];
    const report = reportTransactions(rows, ['a'], '2026-04-30');
    const monthly = cashFlowPeriods(report, 'monthly', 2026, '2026-04-30')[0];
    expect(monthly).toMatchObject({
      redeemed: 1600,
      redemptionCost: 1240,
      redemptionPl: 360,
      switchedOut: 300,
      switchOutCost: 360,
      switchOutPl: -60,
      missingBasis: 0,
    });
    expect(
      cashFlowFolios(report.filter((row) => row.transaction_date >= '2026-04-01'))[0],
    ).toMatchObject({ redemptionPl: 360, switchOutPl: -60 });
    expect(cashFlowPeriods(report, 'financial', 2026, '2026-04-30')[0]).toMatchObject({
      redemptionPl: 360,
      switchOutPl: -60,
    });
  });

  it('holds unknown opening units ahead of known purchases and flags incomplete period totals', () => {
    const rows = [
      transaction('2026-04-01', 'PURCHASE', 500, { units: 5, balance: 10 }),
      transaction('2026-04-03', 'REDEMPTION', -700, { units: -5, balance: 5 }),
      transaction('2026-04-04', 'REDEMPTION', -800, { units: -5, balance: 0 }),
    ];
    const report = reportTransactions(rows, ['a'], '2026-04-30');
    expect(cashFlowTotals(report)).toMatchObject({
      redeemed: 1500,
      redemptionCost: null,
      redemptionPl: null,
      missingBasis: 1,
    });
    expect(
      cashFlowTotals(report.filter((row) => row.transaction_date === '2026-04-04')),
    ).toMatchObject({ redeemed: 800, redemptionCost: 500, redemptionPl: 300 });
  });

  it('does not guess same-day order and resumes when the running balance proves a fresh start', () => {
    const date = '2026-04-01';
    const rows = [
      transaction(date, 'PURCHASE', 500, { units: 5, balance: 5 }),
      transaction(date, 'PURCHASE', 600, { units: 5, balance: 5 }),
      transaction(date, 'REDEMPTION', -700, { units: -5, balance: 0 }),
      transaction('2026-04-02', 'PURCHASE', 500, { units: 5, balance: 5 }),
      transaction('2026-04-03', 'SWITCH_OUT', -700, { units: -5, balance: 0 }),
    ];
    const report = reportTransactions(rows, ['a'], '2026-04-30');
    expect(cashFlowTotals(report)).toMatchObject({
      redemptionPl: null,
      switchOutPl: 200,
      missingBasis: 1,
    });
  });

  it('keeps schemes sharing a folio separate and reconciles portfolio subtotals', () => {
    const date = '2026-04-01';
    const rows = [
      transaction(date),
      transaction(date, 'PURCHASE_SIP', 500, {
        scheme_code: null,
        scheme_name: 'Sample Income',
      }),
      transaction(date, 'PURCHASE_SIP', -300, { portfolio_id: 'b' }),
      transaction(date, 'REDEMPTION', -200, { folio: '987' }),
    ];
    const groups = cashFlowBreakdown(rows);
    const folios = cashFlowFolios(groups.get('a') ?? []);
    expect(folios.map(({ name, folio }) => [name, folio])).toEqual([
      ['Sample Growth', '123'],
      ['Sample Growth', '987'],
      ['Sample Income', '123'],
    ]);
    expect(folios.reduce((sum, row) => sum + row.sip, 0)).toBe(1500);
    expect(cashFlowTotals(groups.get('a') ?? [])).toMatchObject({ sip: 1500, redeemed: 200 });
    expect(cashFlowTotals(groups.get('b') ?? []).sip).toBe(300);
  });
});
