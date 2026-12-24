import type {
  EquityEvent,
  EquityGrant,
  EquitySale,
  EquitySaleDetail,
  EquitySchedule,
  EquitySecurity,
} from '../../core/data/equity.service';
import {
  applyPayroll,
  buildPayload,
  editDraft,
  emptyAllocation,
  newDraft,
  payrollFigures,
  validateFields,
} from './equity-form';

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

describe('equity-form', () => {
  it('creates edit drafts for every equity entity type', () => {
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
    expect(editDraft(security).kind).toBe('company');
    expect(editDraft(grant).kind).toBe('grant');

    const schedule: EquitySchedule = {
      id: 'sch1',
      owner_id: 'o1',
      portfolio_id: 'p1',
      grant_id: 'g1',
      scheduled_on: '2026-01-01',
      quantity: 5,
    };
    expect(editDraft(schedule).kind).toBe('schedule');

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
      tax_paid_inr: 500,
      quantity: 5,
    };
    expect(editDraft(vest).kind).toBe('vest');
    expect(editDraft({ ...vest, kind: 'exercise' }).kind).toBe('exercise');

    const sale: EquitySale = {
      id: 's1',
      owner_id: 'o1',
      portfolio_id: 'p1',
      security_id: 'sec1',
      sold_on: '2026-08-01',
      currency: 'USD',
      fx: 85,
      price: 20,
      brokerage: 1,
      other_fees: 0.5,
      bank_inr: 1500,
      bank_on: '2026-08-03',
      notes: 'Note',
    };
    const detail: EquitySaleDetail = {
      id: 'sd1',
      owner_id: 'o1',
      portfolio_id: 'p1',
      sale_id: 's1',
      security_id: 'sec1',
      grant_id: null,
      event_id: null,
      espp_purchase_id: 'pur1',
      sold_on: '2026-08-01',
      allotted_on: '2025-06-01',
      currency: 'USD',
      quantity: 1,
      total_quantity: 1,
      gross: 20,
      net: 18.5,
      sale_net: 18.5,
      deductions: 0,
      sale_payout: 18.5,
      basis_inr: 1000,
      bank_inr: 1500,
      sale_bank_inr: 1500,
      bank_on: '2026-08-03',
      realized_inr: 500,
      return_percent: 50,
      effective_fx: 85,
      holding_days: 400,
      classification: 'LTCG',
      exercise_deduction: 0,
      tax_deduction: 0,
      payout: 18.5,
      fx: 85,
      tax_basis_inr: null,
      tax_realized_inr: null,
    };
    const saleDraft = editDraft(sale, [detail]);
    expect(saleDraft.kind).toBe('sale');
    expect(saleDraft.allocations[0].lot).toBe('espp:pur1');
  });

  it('validates required, numeric, date, company, sale, and allotment rules', () => {
    const companyDraft = newDraft('company', {
      name: '',
      market: 'US',
      symbol: 'bad symbol!',
    });
    const companyErrors = validateFields(
      companyDraft,
      [{ key: 'name', label: 'Name', required: true }],
      '2026-11-01',
    );
    expect(companyErrors.name).toBeDefined();
    expect(companyErrors.symbol).toBeDefined();

    const privateDraft = newDraft('company', {
      name: 'Private Co',
      market: 'PRIVATE',
      price: '100',
      date: '',
    });
    expect(validateFields(privateDraft, [], '2026-11-01').date).toBeDefined();
    expect(
      validateFields(
        newDraft('company', {
          name: 'Private Co',
          market: 'PRIVATE',
          price: '',
          date: '2026-10-01',
        }),
        [],
        '2026-11-01',
      ).price,
    ).toBeDefined();

    const vestDraft = newDraft('vest', {
      date: '2026-11-02',
      allotment: '2026-10-01',
      quantity: '5',
      taxUnits: '6',
      fx: '0',
    });
    const vestErrors = validateFields(
      vestDraft,
      [
        { key: 'date', label: 'Date', type: 'date' },
        { key: 'allotment', label: 'Allotment', type: 'date' },
        { key: 'quantity', label: 'Qty', type: 'decimal', positive: true },
        { key: 'fx', label: 'FX', type: 'decimal', positive: true },
      ],
      '2026-11-01',
    );
    expect(vestErrors.date).toBeDefined();
    expect(vestErrors.allotment).toBeDefined();
    expect(vestErrors.taxUnits).toBeDefined();
    expect(vestErrors.fx).toBeDefined();

    const saleErrors = validateFields(
      newDraft('sale', { bank: '1000', bankDate: '' }),
      [],
      '2026-11-01',
    );
    expect(saleErrors.bankDate).toBeDefined();
  });

  it('derives the conversion rate and suggested withheld shares, never the tax paid', () => {
    const before = { quantity: '10', fmv: '50', currency: 'USD', perquisite: '42,500' };
    const rated = applyPayroll(before, { ...before, taxRate: '31.2' });
    expect(rated).toMatchObject({ fx: '85', taxUnits: '3.12' });
    expect(rated.taxPaid).toBeUndefined();
    expect(payrollFigures(rated).tax).toBe(13260);
    expect(payrollFigures({ ...rated, currency: 'INR', taxUnits: '3' }).tax).toBe(150);

    const paid = { ...rated, taxPaid: '13000' };
    const changed = applyPayroll(paid, { ...paid, taxRate: '36' });
    expect(changed).toMatchObject({ taxPaid: '13000', taxUnits: '3.6' });

    const typed = applyPayroll(changed, { ...changed, taxUnits: '4' });
    expect(applyPayroll(typed, { ...typed, taxRate: '24' })).toMatchObject({
      taxPaid: '13000',
      taxUnits: '4',
    });

    // Without a perquisite the entered conversion rate stays as typed.
    const manual = { quantity: '10', fmv: '50', currency: 'USD', fx: '84' };
    expect(applyPayroll(manual, { ...manual, taxRate: '30' })).toMatchObject({
      fx: '84',
      taxUnits: '3',
    });
  });

  it('saves payroll figures on RSU vests only and limits the tax rate', () => {
    const draft = newDraft('vest', {
      grant: 'g1',
      date: '2026-01-01',
      quantity: '10',
      currency: 'USD',
      fmv: '50',
      fx: '85',
      perquisite: '42500',
      taxRate: '31.2',
      taxPaid: '13260',
    });
    expect(buildPayload(draft, { ...grant, kind: 'RSU' })).toMatchObject({
      record: { row: { perquisite_inr: 42500, tax_rate: 31.2, tax_paid_inr: 13260, fx: 85 } },
    });
    expect(buildPayload(draft, grant)).toMatchObject({
      record: { row: { perquisite_inr: null, tax_rate: null } },
    });
    draft.fields.taxRate = '101';
    const fields = [{ key: 'taxRate', label: 'Tax rate (%)', type: 'decimal' }] as const;
    expect(validateFields(draft, fields, '2026-11-01').taxRate).toBeDefined();
  });

  it('builds payloads for every draft kind and rejects invalid sale allocations', () => {
    expect(
      buildPayload(
        newDraft('company', { name: 'Sample', market: 'IN', symbol: 'smpl' }),
        undefined,
      ),
    ).toEqual({
      record: {
        table: 'equity_securities',
        row: {
          name: 'Sample',
          market: 'IN',
          currency: 'INR',
          symbol: 'SMPL',
          private_price: null,
          private_price_date: null,
          country_name: null,
          country_code: null,
          address: null,
          zip_code: null,
          entity_nature: null,
        },
      },
    });

    // Schedule FA details survive an edit of the company.
    const details = {
      country_name: 'United States of America',
      country_code: '2',
      address: '1 Sample Street',
      zip_code: '01234',
      entity_nature: 'Company',
    };
    const listed: EquitySecurity = {
      id: 's',
      owner_id: 'o',
      name: 'Sample',
      market: 'US',
      symbol: 'SMPL',
      currency: 'USD',
      private_price: null,
      private_price_date: null,
      ...details,
    };
    expect(buildPayload(editDraft(listed), undefined)).toMatchObject({ record: { row: details } });

    expect(
      buildPayload(
        newDraft('grant', {
          name: 'Grant',
          award: 'ESOP',
          date: '2025-01-01',
          quantity: '10',
          price: '5',
          expiry: '2029-01-01',
          security: 'sec1',
          portfolio: 'p1',
        }),
        undefined,
      ),
    ).toMatchObject({ record: { table: 'equity_grants' } });

    expect(
      buildPayload(
        newDraft('schedule', { grant: 'g1', date: '2026-01-01', quantity: '5', portfolio: 'p1' }),
        grant,
      ),
    ).toMatchObject({ record: { table: 'equity_schedule' } });

    expect(
      buildPayload(
        newDraft('exercise', {
          grant: 'g1',
          date: '2026-01-01',
          quantity: '5',
          currency: 'INR',
          fmv: '20',
          price: '10',
        }),
        grant,
      ),
    ).toMatchObject({ record: { table: 'equity_events', row: { kind: 'exercise', fx: 1 } } });

    const invalidSale = newDraft('sale', { security: 'sec1', portfolio: 'p1', date: '2026-08-01' });
    expect(buildPayload(invalidSale, undefined)).toBeNull();

    invalidSale.allocations = [
      { ...emptyAllocation(), lot: 'ev1', quantity: '2' },
      { ...emptyAllocation(), lot: 'ev1', quantity: '1' },
    ];
    expect(buildPayload(invalidSale, undefined)).toBeNull();

    const validSale = newDraft('sale', {
      security: 'sec1',
      portfolio: 'p1',
      date: '2026-08-01',
      currency: 'USD',
      fx: '85',
      price: '20',
    });
    validSale.allocations = [
      { ...emptyAllocation(), lot: 'espp:pur1', quantity: '2', exercise: '0', tax: '1' },
    ];
    expect(buildPayload(validSale, undefined)).toMatchObject({
      sale: {
        p_lots: [{ event_id: null, espp_purchase_id: 'pur1', quantity: 2, tax_deduction: 1 }],
      },
    });
  });
});
