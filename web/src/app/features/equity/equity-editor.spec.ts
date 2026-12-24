import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import {
  EquityService,
  type EquityGrant,
  type EquityLot,
  type EquitySecurity,
  type EsppLot,
} from '../../core/data/equity.service';
import { PortfolioService } from '../../core/data/portfolio.service';
import { EquityEditor } from './equity-editor';
import { newDraft } from './equity-form';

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

const lot: EquityLot = {
  id: 'ev1',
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
  tax_units: 0,
  sold_units: 0,
  held_units: 5,
  held_basis_inr: 5000,
  gross_fmv: 75,
  fmv: 15,
  fx: 85,
  fees: 0,
  purchase_price: 10,
  basis_per_share_inr: 1000,
  purchase_cost_inr: 4250,
  perquisite: 25,
  acquisition_expenses_inr: 0,
  tax_paid_inr: null,
  current_price: 20,
  current_fx: 85,
  price_date: '2026-10-01',
  value_inr: 8500,
  unrealized_inr: 3500,
  unrealized_return: 70,
};

const esppLot: EsppLot = {
  id: 'pur1',
  owner_id: 'o1',
  portfolio_id: 'p1',
  offering_id: 'off1',
  security_id: 'sec1',
  allotted_on: '2026-04-02',
  quantity: 10,
  held_units: 10,
  sold_units: 0,
  pending_cost_inr: 0,
  cost_inr: 10000,
  held_basis_inr: 10000,
  tax_basis_inr: null,
  basis_per_share_inr: 1000,
  current_price: 20,
  current_fx: 85,
  value_inr: 17000,
};

interface EquityEditorTestApi {
  fields(): { key: string; frozen?: boolean }[];
  availableLots(): { id: string }[];
  draft(): {
    fields: Record<string, string>;
    allocations: { key: string; lot: string; quantity: string; exercise: string; tax: string }[];
  };
  changeAllocation(key: string, field: string, value: string): void;
  isExerciseLot(id: string): boolean;
  addAllocation(): void;
  allocationOptions(a: unknown): unknown[];
  removeAllocation(key: string): void;
  set(key: string, value: string): void;
  save(): Promise<void>;
  remove(): Promise<void>;
  allocationError(): boolean;
  fieldErrors(): Record<string, string>;
  error(): string | null;
  calculatedTax(): string | null;
}

describe('EquityEditor', () => {
  function setup(saveResult: string | null = null, reject = false, kind = 'ESOP') {
    const save = reject
      ? vi.fn(() => Promise.reject(new Error('network')))
      : vi.fn(() => Promise.resolve(saveResult));
    const saveSale = reject
      ? vi.fn(() => Promise.reject(new Error('network')))
      : vi.fn(() => Promise.resolve(saveResult));
    const remove = vi.fn(() => Promise.resolve(saveResult));

    const ledger = signal({
      securities: [security],
      grants: [{ ...grant, kind }],
      schedule: [
        {
          id: 'sch1',
          owner_id: 'o1',
          portfolio_id: 'p1',
          grant_id: 'g1',
          scheduled_on: '2026-01-01',
          quantity: 5,
        },
      ],
      events: [],
      lots: [lot],
      sales: [],
      saleDetails: [],
      wallets: [],
      offerings: [
        {
          id: 'off1',
          owner_id: 'o1',
          portfolio_id: 'p1',
          wallet_id: 'w1',
          label: 'H1 2026',
          starts_on: '2026-01-01',
          ends_on: '2026-06-30',
          first_purchase_on: null,
          second_purchase_on: null,
          reference: null,
        },
      ],
      entries: [],
      purchases: [],
      activity: [],
    });

    TestBed.configureTestingModule({
      imports: [EquityEditor],
      providers: [
        {
          provide: EquityService,
          useValue: { ledger, esppLots: signal([esppLot]), save, saveSale, remove },
        },
        {
          provide: PortfolioService,
          useValue: {
            active: signal([{ id: 'p1', name: 'Me', is_active: true }]),
            scopeIds: signal(['p1']),
          },
        },
      ],
    });
    const fixture = TestBed.createComponent(EquityEditor);
    return {
      fixture,
      cmp: fixture.componentInstance as unknown as EquityEditorTestApi,
      save,
      saveSale,
      remove,
    };
  }

  it('builds fields for company, grant, schedule, vest, exercise, and sale', () => {
    const { fixture, cmp } = setup();

    fixture.componentRef.setInput(
      'initial',
      newDraft('company', { name: 'Private', market: 'PRIVATE', currency: 'INR' }),
    );
    fixture.detectChanges();
    expect(cmp['fields']().map((f: { key: string }) => f.key)).toContain('price');

    fixture.componentRef.setInput(
      'initial',
      newDraft('grant', { portfolio: 'p1', security: 'sec1', award: 'ESOP' }),
    );
    fixture.detectChanges();
    expect(cmp['fields']().map((f: { key: string }) => f.key)).toContain('expiry');

    fixture.componentRef.setInput('initial', newDraft('schedule', { grant: 'g1' }));
    fixture.detectChanges();
    expect(cmp['fields']().map((f: { key: string }) => f.key)).toContain('date');

    fixture.componentRef.setInput('initial', newDraft('vest', { grant: 'g1' }));
    fixture.detectChanges();
    expect(cmp['fields']().map((f: { key: string }) => f.key)).toContain('schedule');

    fixture.componentRef.setInput(
      'initial',
      newDraft('exercise', { grant: 'g1', currency: 'USD' }),
    );
    fixture.detectChanges();
    expect(cmp['fields']().map((f: { key: string }) => f.key)).toContain('fees');
  });

  it('locks the rate that payroll gives on an RSU vest and leaves the tax editable', () => {
    const { fixture, cmp } = setup(null, false, 'RSU');
    fixture.componentRef.setInput('initial', newDraft('vest', { grant: 'g1', currency: 'USD' }));
    fixture.detectChanges();
    const frozen = () =>
      cmp['fields']()
        .filter((f) => f.frozen)
        .map((f) => f.key);
    expect(frozen()).toEqual([]);
    cmp['set']('quantity', '10');
    cmp['set']('fmv', '50');
    cmp['set']('perquisite', '42500');
    expect(frozen()).toEqual(['fx']);
    cmp['set']('taxRate', '31.2');
    expect(frozen()).toEqual(['fx']);
    expect(cmp['draft']().fields).toMatchObject({ fx: '85', taxUnits: '3.12' });
    expect(cmp['calculatedTax']()).toBe('₹13,260.00');
    cmp['set']('perquisite', '');
    expect(frozen()).toEqual([]);
  });

  it('manages sale lot allocations for grants and espp and saves sales/records', async () => {
    const { fixture, cmp, save, saveSale, remove } = setup();
    const closed = vi.fn();
    fixture.componentInstance.closed.subscribe(closed);

    fixture.componentRef.setInput(
      'initial',
      newDraft('sale', {
        portfolio: 'p1',
        security: 'sec1',
        date: '2026-08-01',
        currency: 'USD',
        fx: '85',
        price: '20',
      }),
    );
    fixture.detectChanges();

    expect(cmp['availableLots']()).toHaveLength(1);
    const firstKey = cmp['draft']().allocations[0].key;
    cmp['changeAllocation'](firstKey, 'lot', 'ev1');
    expect(cmp['isExerciseLot']('ev1')).toBe(true);
    cmp['addAllocation']();
    expect(cmp['draft']().allocations).toHaveLength(2);
    expect(cmp['allocationOptions'](cmp['draft']().allocations[1])).toHaveLength(0);
    cmp['removeAllocation'](cmp['draft']().allocations[1].key);

    // Missing quantity triggers allocationError
    await cmp['save']();
    expect(cmp['allocationError']()).toBe(true);
    expect(saveSale).not.toHaveBeenCalled();

    cmp['changeAllocation'](firstKey, 'quantity', '2');
    await cmp['save']();
    expect(saveSale).toHaveBeenCalledTimes(1);
    expect(closed).toHaveBeenCalledTimes(1);

    // Switch to ESPP sale lots and update security/exercise fields
    fixture.componentRef.setInput('saleLots', 'espp');
    fixture.detectChanges();
    expect(cmp['availableLots']()[0].id).toBe('espp:pur1');

    fixture.componentRef.setInput(
      'initial',
      newDraft('exercise', {
        grant: '',
        date: '2026-08-01',
        quantity: '2',
        currency: 'USD',
        fx: '85',
        fmv: '15',
        price: '10',
      }),
    );
    fixture.detectChanges();
    cmp['set']('grant', 'g1');
    expect(cmp['draft']().fields['price']).toBe('10');
    cmp['set']('currency', 'INR');
    expect(cmp['draft']().fields['price']).toBe('');
    cmp['set']('price', '10');

    await cmp['save']();
    expect(save).toHaveBeenCalledTimes(1);

    await cmp['remove']();
    expect(remove).toHaveBeenCalledTimes(1);
  });

  it('surfaces validation, server, and thrown errors', async () => {
    const { fixture, cmp } = setup('Save failed');
    fixture.componentRef.setInput('initial', newDraft('company', { name: '', market: 'US' }));
    fixture.detectChanges();
    await cmp['save']();
    expect(cmp['fieldErrors']()['name']).toBeDefined();

    fixture.componentRef.setInput(
      'initial',
      newDraft('company', { name: 'Sample', market: 'US', symbol: 'SMPL' }),
    );
    fixture.detectChanges();
    await cmp['save']();
    expect(cmp['error']()).toBe('Save failed');

    TestBed.resetTestingModule();
    const thrown = setup(null, true);
    thrown.fixture.componentRef.setInput(
      'initial',
      newDraft('company', { name: 'Sample', market: 'US', symbol: 'SMPL' }),
    );
    thrown.fixture.detectChanges();
    await thrown.cmp['save']();
    expect(thrown.cmp['error']()).toBe(
      'Could not save. The server had a problem. Try again in a minute.',
    );
  });
});
