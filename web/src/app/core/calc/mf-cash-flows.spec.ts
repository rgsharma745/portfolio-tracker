import { describe, expect, it } from 'vitest';
import { MfTransactionInput } from './mf-transactions';
import {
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
  overrides: Partial<MfTransactionInput> = {},
): MfTransactionInput {
  return {
    portfolio_id: 'a',
    scheme_code: 'sample-growth',
    scheme_name: 'Sample Growth',
    folio: '123',
    transaction_date,
    transaction_type,
    amount,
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
      ...['PURCHASE', 'SWITCH_IN', 'SWITCH_OUT_MERGER', 'DIVIDEND_PAYOUT', 'TDS_TAX'].map((type) =>
        transaction(date, type),
      ),
    ];
    const scoped = reportTransactions(rows, ['a'], '2026-04-30');
    expect(scoped).toHaveLength(5);
    expect(cashFlowTotals(scoped)).toEqual({
      sip: 1000,
      redeemed: 450,
      switchedOut: 150,
      missingAmounts: 1,
      reversals: 1,
    });
    expect(cashFlowFolios(scoped).some((row) => row.name === 'Closed Fund')).toBe(true);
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
