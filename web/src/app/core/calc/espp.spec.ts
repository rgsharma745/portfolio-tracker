import type { EsppActivity, EsppLot, EsppPurchase, EsppWalletValue } from '../data/equity.service';
import { taxSummary, esppValues, purchaseReconciliation, walletActivity } from './espp';

const purchase: EsppPurchase = {
  id: 'p',
  owner_id: 'u',
  portfolio_id: 'owner',
  wallet_id: 'w',
  offering_id: 'o',
  purchased_on: '2026-06-01',
  scheduled_on: null,
  delivered_on: null,
  funded_on: '2026-06-01',
  quantity: 2,
  price: 25,
  currency: 'USD',
  fees: 0,
  wallet_amount: 4500,
  refund_on: null,
  refund_amount: null,
  tax_paid_inr: null,
  tax_units: null,
  actual_cost_inr: null,
  reference: null,
  reported_gain_inr: 400,
  payroll_fmv: null,
  payroll_fx: 80,
  payroll_fx_on: null,
  payroll_cost_inr: null,
  tax_basis_inr: null,
};

describe('ESPP reconciliation', () => {
  it('keeps funding FX independent and estimates FMV using the visible cost assumption', () => {
    expect(purchaseReconciliation(purchase, 'INR')).toEqual({
      brokerCost: 50,
      impliedFundingFx: 90,
      calculatedGain: null,
      difference: null,
      estimatedFmv: 27.5,
    });
    expect(
      purchaseReconciliation({ ...purchase, payroll_cost_inr: 4400 }, 'INR').estimatedFmv,
    ).toBe(30);
    expect(
      purchaseReconciliation({ ...purchase, payroll_fx: null }, 'INR').estimatedFmv,
    ).toBeNull();
    expect(
      purchaseReconciliation({ ...purchase, wallet_amount: null }, 'INR').impliedFundingFx,
    ).toBeNull();
  });

  it('compares payroll gain from its reported inputs and withholds implied FX when fees are present', () => {
    const settled = {
      ...purchase,
      fees: 2,
      payroll_fmv: 30,
      payroll_cost_inr: 4400,
      reported_gain_inr: 399,
    };
    expect(purchaseReconciliation(settled, 'INR')).toMatchObject({
      impliedFundingFx: null,
      calculatedGain: 400,
      difference: 1,
      estimatedFmv: null,
    });
    expect(
      purchaseReconciliation({ ...settled, reported_gain_inr: null }, 'USD').difference,
    ).toBeNull();
    expect(
      purchaseReconciliation({ ...settled, currency: 'INR', payroll_cost_inr: 50 }, 'INR')
        .calculatedGain,
    ).toBe(10);
  });
});

it('orders activity by date and reconciles both sides of a carry-forward', () => {
  const activity = (
    id: string,
    amount: number,
    posted_on: string,
    offering_id: string | null,
  ): EsppActivity => ({
    id,
    amount,
    posted_on,
    offering_id,
    wallet_id: 'w',
    owner_id: 'u',
    portfolio_id: 'p',
    kind: 'test',
    reference: null,
  });
  const rows = [
    activity('d', -10, '2026-01-02', 'a'),
    activity('c', 10, '2026-01-02', 'b'),
    activity('a', 25, '2026-01-01', 'a'),
    activity('b', 10, '2026-01-01', 'a'),
  ];
  expect(walletActivity(rows, 'w').map((r) => r.balance)).toEqual([25, 35, 45, 35]);
  expect(walletActivity(rows, 'w', 'a').at(-1)?.balance).toBe(25);
  expect(walletActivity(rows, 'missing')).toEqual([]);
});

it('counts delivered value, pending cost and wallet money once and scopes them', () => {
  const lot: EsppLot = {
    id: 'lot',
    owner_id: 'u',
    portfolio_id: 'owner',
    offering_id: 'o',
    security_id: 's',
    allotted_on: '2026-06-01',
    quantity: 2,
    sold_units: 0,
    held_units: 2,
    pending_cost_inr: 0,
    cost_inr: 400,
    tax_basis_inr: null,
    current_price: 400,
    current_fx: 1,
    basis_per_share_inr: 200,
    held_basis_inr: 400,
    value_inr: 800,
  };
  const wallet: EsppWalletValue = {
    id: 'w',
    owner_id: 'u',
    portfolio_id: 'owner',
    security_id: 's',
    currency: 'USD',
    balance: 1,
    value_inr: 80,
  };
  expect(
    esppValues(
      [
        lot,
        { ...lot, held_basis_inr: null },
        { ...lot, value_inr: null },
        { ...lot, allotted_on: null, pending_cost_inr: 400, held_units: 0, value_inr: 0 },
        {
          ...lot,
          allotted_on: null,
          held_units: 0,
          pending_cost_inr: null,
          cost_inr: null,
          value_inr: 0,
        },
        { ...lot, portfolio_id: 'other' },
      ],
      [wallet, { ...wallet, value_inr: null }, { ...wallet, portfolio_id: 'other' }],
      ['owner'],
    ),
  ).toMatchObject({
    count: 3,
    value: 1600,
    comparableValue: 800,
    basis: 400,
    unpriced: 1,
    pending: 400,
    pendingCount: 2,
    pendingUnpriced: 1,
    wallet: 80,
    walletUnpriced: 1,
  });
});

it('separates actual amounts including zero from estimates and unknown deductions', () => {
  const cover = { ...purchase, tax_units: 8, payroll_fmv: 120, payroll_fx: 85, currency: 'USD' };
  expect(
    taxSummary([
      cover,
      { ...cover, tax_paid_inr: 80950 },
      { ...cover, tax_paid_inr: 0 },
      { ...cover, currency: 'INR', payroll_fx: null },
      purchase,
    ]),
  ).toEqual({ confirmed: 80950, estimated: 82560, units: 32, missing: 1 });
});
