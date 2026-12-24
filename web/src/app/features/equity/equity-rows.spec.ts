import type {
  EquityEvent,
  EquityGrant,
  EquityLot,
  EquitySale,
  EquitySaleDetail,
  EquitySchedule,
  EquitySecurity,
} from '../../core/data/equity.service';
import { companyLabel, companyRow, eventRow, grantRow, saleRow, scheduleRow } from './equity-rows';

const security: EquitySecurity = {
  id: 'sec1',
  owner_id: 'o1',
  name: 'Sample Corp',
  market: 'US',
  symbol: 'SMPL',
  currency: 'USD',
  private_price: null,
  private_price_date: null,
  country_name: null,
  country_code: null,
  address: null,
  zip_code: null,
  entity_nature: null,
};

const privateSecurity: EquitySecurity = {
  id: 'sec2',
  owner_id: 'o1',
  name: 'Private Co',
  market: 'PRIVATE',
  symbol: null,
  currency: 'INR',
  private_price: 250,
  private_price_date: '2026-11-01',
  country_name: null,
  country_code: null,
  address: null,
  zip_code: null,
  entity_nature: null,
};

const grant: EquityGrant = {
  id: 'g1',
  owner_id: 'o1',
  portfolio_id: 'p1',
  security_id: 'sec1',
  kind: 'ESOP',
  label: '2024 Options',
  granted_on: '2024-01-01',
  quantity: 20,
  grant_price: 10,
  expires_on: '2028-01-01',
};

const vest: EquityEvent = {
  perquisite_inr: null,
  tax_rate: null,
  id: 'ev1',
  owner_id: 'o1',
  portfolio_id: 'p1',
  grant_id: 'g1',
  kind: 'vest',
  schedule_id: 'sch1',
  occurred_on: '2025-06-01',
  allotted_on: '2025-06-01',
  currency: 'USD',
  fmv: 15,
  fx: 85,
  purchase_price: null,
  fees: 0,
  tax_units: 1,
  tax_paid_inr: null,
  quantity: 8,
};

const exercise: EquityEvent = {
  ...vest,
  id: 'ev2',
  kind: 'exercise',
  schedule_id: null,
  occurred_on: '2025-07-01',
  allotted_on: '2025-07-02',
  purchase_price: 10,
  fees: 100,
  quantity: 5,
};

const lot: EquityLot = {
  id: 'ev2',
  owner_id: 'o1',
  portfolio_id: 'p1',
  grant_id: 'g1',
  schedule_id: null,
  security_id: 'sec1',
  grant_kind: 'ESOP',
  kind: 'exercise',
  occurred_on: '2025-07-01',
  allotted_on: '2025-07-02',
  currency: 'USD',
  quantity: 5,
  tax_units: 1,
  sold_units: 2,
  held_units: 2,
  held_basis_inr: 2550,
  gross_fmv: 75,
  fmv: 15,
  fx: 85,
  fees: 100,
  purchase_price: 10,
  basis_per_share_inr: 1275,
  purchase_cost_inr: 4250,
  perquisite: 25,
  acquisition_expenses_inr: 100,
  tax_paid_inr: null,
  current_price: 20,
  current_fx: 85,
  price_date: '2026-10-01',
  value_inr: 3400,
  unrealized_inr: 850,
  unrealized_return: 33.33,
};

const sale: EquitySale = {
  id: 's1',
  owner_id: 'o1',
  portfolio_id: 'p1',
  security_id: 'sec1',
  sold_on: '2026-08-01',
  currency: 'USD',
  fx: 85,
  price: 22,
  brokerage: 2,
  other_fees: 1,
  bank_inr: 3500,
  bank_on: '2026-08-05',
  notes: 'Sold 2',
};

const saleDetail: EquitySaleDetail = {
  id: 'sd1',
  owner_id: 'o1',
  portfolio_id: 'p1',
  sale_id: 's1',
  security_id: 'sec1',
  grant_id: 'g1',
  event_id: 'ev2',
  espp_purchase_id: null,
  sold_on: '2026-08-01',
  allotted_on: '2025-07-02',
  currency: 'USD',
  quantity: 2,
  total_quantity: 2,
  gross: 44,
  net: 41,
  sale_net: 41,
  deductions: 25,
  sale_payout: 16,
  basis_inr: 2550,
  bank_inr: 3500,
  sale_bank_inr: 3500,
  bank_on: '2026-08-05',
  realized_inr: 950,
  return_percent: 37.25,
  effective_fx: 85.37,
  holding_days: 395,
  classification: 'LTCG',
  exercise_deduction: 20,
  tax_deduction: 5,
  payout: 16,
  fx: 85,
  tax_basis_inr: 2600,
  tax_realized_inr: 900,
};

describe('equity-rows', () => {
  it('formats company labels and rows for listed and private securities', () => {
    expect(companyLabel(security)).toBe('Sample Corp · SMPL');
    expect(companyLabel(privateSecurity)).toBe('Private Co');
    expect(companyLabel(undefined)).toBe('');

    const unquoted = companyRow(security);
    expect(unquoted.status).toBe('US listed');
    expect(unquoted.quote).toBe('No quote yet');
    expect(unquoted.date).toBeNull();

    const quote = { close: 12.5, price_date: '2026-10-30' };
    const listed = companyRow(security, quote, '2026-11-02');
    expect(listed.status).toBe('US listed');
    expect(listed.quote).toBe('$12.50');
    expect(listed.date).toBe('2026-10-30');
    // The symbol is in the company filter and forms; the row shows the name alone.
    expect(listed.tags).toEqual([]);
    expect(companyRow(security, quote, '2026-12-15').status).toBe('Stale quote');

    const priv = companyRow(privateSecurity);
    expect(priv.status).toBe('Private');
    expect(priv.quote).toBe('₹250.00');
  });

  it('builds grant rows for ESOP (active and expired) and unpriced RSU', () => {
    const active = grantRow(
      grant,
      ['Sample Corp', 'Me'],
      [vest, exercise],
      [lot],
      [saleDetail],
      '2026-11-01',
    );
    expect(active.status).toBe('Partially vested');
    expect(active.details.some((d) => d.label === 'Available to exercise' && d.value === '3')).toBe(
      true,
    );

    const expiredGrant: EquityGrant = { ...grant, expires_on: '2026-01-01' };
    const expired = grantRow(
      expiredGrant,
      ['Sample Corp', 'Me'],
      [vest, exercise],
      [lot],
      [],
      '2026-11-01',
    );
    expect(
      expired.details.some((d) => d.label === 'Available to exercise' && d.value === '0'),
    ).toBe(true);

    const rsuGrant: EquityGrant = { ...grant, kind: 'RSU', expires_on: null };
    const unpricedLot: EquityLot = {
      ...lot,
      value_inr: null,
      unrealized_inr: null,
      current_price: null,
    };
    const rsu = grantRow(rsuGrant, ['Sample Corp', 'Me'], [vest], [unpricedLot], [], '2026-11-01');
    expect(rsu.value).toBeNull();
    expect(rsu.details.some((d) => d.label === 'Expiry')).toBe(false);
    expect(rsu.details.find((d) => d.label === 'Unrealized P&L')?.value).toBe('—');
  });

  it('builds schedule rows with Scheduled, Overdue, and Completed statuses', () => {
    const tranche: EquitySchedule = {
      id: 'sch1',
      owner_id: 'o1',
      portfolio_id: 'p1',
      grant_id: 'g1',
      scheduled_on: '2026-12-01',
      quantity: 10,
    };
    expect(scheduleRow(tranche, '2024 Options', ['Me'], [], '2026-11-01').status).toBe('Scheduled');
    expect(scheduleRow(tranche, '2024 Options', ['Me'], [], '2026-12-15').status).toBe('Overdue');
    expect(
      scheduleRow(tranche, '2024 Options', ['Me'], [{ ...vest, quantity: 10 }], '2026-12-15')
        .status,
    ).toBe('Completed');
  });

  it('builds event rows for vests and exercises with stale quotes and missing allotment', () => {
    const ex = eventRow(exercise, '2024 Options', ['Me'], lot, [saleDetail], '2026-11-01', false);
    expect(ex.status).toBe('Allotted');
    expect(ex.details.some((d) => d.label === 'Purchase cost')).toBe(true);
    expect(ex.details.find((d) => d.label === 'Quote as of')?.value).toContain('Stale');

    const pending = eventRow(
      { ...exercise, allotted_on: null },
      '2024 Options',
      ['Me'],
      undefined,
      [],
      '2026-11-01',
      true,
    );
    expect(pending.status).toBe('Awaiting allotment');
    expect(pending.details).toEqual([]);

    const vested = eventRow(
      vest,
      '2024 Options',
      ['Me'],
      { ...lot, acquisition_expenses_inr: null },
      [],
      '2026-10-02',
      true,
    );
    expect(vested.status).toBe('Vested');
    expect(vested.details.find((d) => d.label === 'Quote as of')?.value).not.toContain('Stale');
  });

  it('shows the payroll figures recorded on a vest', () => {
    const paid = { ...vest, currency: 'USD', fx: 85, perquisite_inr: 42500, tax_rate: 31.2 };
    const details = eventRow(paid, 'Award', ['Me'], lot, [], '2026-11-01', false).details;
    const value = (label: string) => details.find((d) => d.label === label)?.value;
    expect(value('Payroll perquisite')).toBe('₹42,500.00');
    expect(value('INR per USD')).toBe('85');
    expect(value('Tax rate')).toBe('31.2%');
  });

  it('builds sale rows for reconciled, estimate, ESPP, and missing-basis sales', () => {
    const grants = new Map([['g1', '2024 Options']]);
    const offerings = new Map([['off1', 'H2 2025']]);
    const purchases = new Map([['pur1', 'off1']]);

    const reconciled = saleRow(
      sale,
      'Sample Corp',
      'Me',
      [saleDetail],
      grants,
      offerings,
      purchases,
    );
    expect(reconciled.status).toBe('Reconciled');
    expect(reconciled.value).toBe(950);
    expect(reconciled.details.some((d) => d.label === 'Effective INR per USD')).toBe(true);
    expect(reconciled.details.find((d) => d.label === 'Lot basis')?.group).toBe('2024 Options');
    const twoLots = saleRow(
      sale,
      'Sample Corp',
      'Me',
      [saleDetail, { ...saleDetail, id: 'sd2' }],
      grants,
      offerings,
      purchases,
    );
    expect(new Set(twoLots.details.map((d) => d.group))).toEqual(
      new Set([undefined, 'Lot 1: 2024 Options', 'Lot 2: 2024 Options']),
    );
    expect(reconciled.details.some((d) => d.label === 'Reported tax basis')).toBe(true);

    const esppDetail: EquitySaleDetail = {
      ...saleDetail,
      grant_id: null,
      event_id: null,
      espp_purchase_id: 'pur1',
      exercise_deduction: 0,
      tax_deduction: 0,
      realized_inr: null,
      tax_basis_inr: null,
    };
    const unpricedInr = saleRow(
      { ...sale, currency: 'INR', bank_on: null },
      'Private Co',
      'Me',
      [esppDetail],
      grants,
      offerings,
      purchases,
    );
    expect(unpricedInr.status).toBe('Cash cost unavailable');
    expect(unpricedInr.value).toBeNull();
    expect(unpricedInr.details.some((d) => d.group === 'ESPP · H2 2025')).toBe(true);
  });
});
