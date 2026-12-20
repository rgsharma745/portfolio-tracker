import { listFilter } from '../../shared/ui/list-filters';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import {
  EquityService,
  type EsppActivity,
  type EsppEntry,
  type EsppLot,
  type EsppOffering,
  type EsppPurchase,
  type EsppWallet,
} from '../../core/data/equity.service';
import { PortfolioService } from '../../core/data/portfolio.service';
import { EsppPanel } from './espp-panel';

const wallet: EsppWallet = {
  id: 'w1',
  owner_id: 'o1',
  portfolio_id: 'p1',
  security_id: 'sec1',
  currency: 'USD',
  mode: 'offering',
  tracked_from: '2026-01-01',
};

const offering: EsppOffering = {
  id: 'off1',
  owner_id: 'o1',
  portfolio_id: 'p1',
  wallet_id: 'w1',
  label: 'H1 2026',
  starts_on: '2026-01-01',
  ends_on: '2026-12-31',
  first_purchase_on: '2026-03-31',
  second_purchase_on: '2026-09-30',
  reference: 'REF-1',
};

const entry: EsppEntry = {
  id: 'ent1',
  owner_id: 'o1',
  portfolio_id: 'p1',
  wallet_id: 'w1',
  offering_id: 'off1',
  to_offering_id: null,
  kind: 'deduction',
  posted_on: '2026-02-01',
  amount: 500,
  reference: 'PAY-1',
};

const purchase: EsppPurchase = {
  id: 'pur1',
  owner_id: 'o1',
  portfolio_id: 'p1',
  wallet_id: 'w1',
  offering_id: 'off1',
  scheduled_on: '2026-03-31',
  purchased_on: '2026-03-31',
  delivered_on: '2026-04-02',
  quantity: 10,
  price: 15,
  fees: 1,
  currency: 'USD',
  funded_on: '2026-03-31',
  wallet_amount: 151,
  refund_on: '2026-04-01',
  refund_amount: 10,
  tax_paid_inr: null,
  tax_units: null,
  actual_cost_inr: 12000,
  reference: 'BRK-1',
  reported_gain_inr: 2500,
  payroll_fmv: 18,
  payroll_fx: 85,
  payroll_fx_on: '2026-03-31',
  payroll_cost_inr: 11900,
  tax_basis_inr: 14400,
};

const activity: EsppActivity[] = [
  {
    id: 'ent1',
    owner_id: 'o1',
    portfolio_id: 'p1',
    wallet_id: 'w1',
    offering_id: 'off1',
    kind: 'deduction',
    posted_on: '2026-02-01',
    amount: 500,
    reference: 'PAY-1',
  },
  {
    id: 'pur1',
    owner_id: 'o1',
    portfolio_id: 'p1',
    wallet_id: 'w1',
    offering_id: 'off1',
    kind: 'purchase',
    posted_on: '2026-03-31',
    amount: -151,
    reference: 'BRK-1',
  },
];

const lot: EsppLot = {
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
  cost_inr: 12000,
  held_basis_inr: 12000,
  tax_basis_inr: 14400,
  basis_per_share_inr: 1200,
  current_price: 20,
  current_fx: 85,
  value_inr: 17000,
};

interface EsppPanelTestApi {
  rows(): { details: { label: string }[] }[];
  tableColumns(): { key: string }[];
  walletName(w: EsppWallet): string;
  balance(): number;
  statementDate: { set(v: string): void };
  statementBalance: { set(v: string): void; (): string };
  reconciliation(): { balance: number; difference: number } | null;
  offeringFilter: { set(v: string): void; (): string };
  changeWallet(id: string): void;
  add(table: string): void;
  edit(table: string, entity: unknown): void;
  draft(): { table: string; editing: boolean };
}

describe('EsppPanel', () => {
  function setup(offerings = [offering]) {
    const ledger = signal({
      securities: [
        {
          id: 'sec1',
          owner_id: 'o1',
          name: 'Sample Corp',
          market: 'US',
          symbol: 'SMPL',
          currency: 'USD',
          private_price: null,
          private_price_date: null,
        },
      ],
      grants: [],
      schedule: [],
      events: [],
      lots: [],
      sales: [],
      saleDetails: [],
      wallets: [wallet],
      offerings,
      entries: [entry],
      purchases: [purchase],
      activity,
    });
    TestBed.configureTestingModule({
      imports: [EsppPanel],
      providers: [
        { provide: EquityService, useValue: { ledger, esppLots: signal([lot]) } },
        {
          provide: PortfolioService,
          useValue: {
            active: signal([{ id: 'p1', name: 'Me', is_active: true }]),
            scope: signal('p1'),
            scopeIds: signal(['p1']),
          },
        },
      ],
    });
    const fixture = TestBed.createComponent(EsppPanel);
    fixture.componentRef.setInput(
      'companyFilter',
      listFilter('Company', [{ label: 'All companies', value: '' }], '', () => undefined),
    );
    return { fixture, cmp: fixture.componentInstance as unknown as EsppPanelTestApi };
  }

  it('builds rows for Offerings, Wallet, and Purchases and computes reconciliation', () => {
    const { fixture, cmp } = setup();

    fixture.componentRef.setInput('section', 'Offerings');
    fixture.detectChanges();
    expect(cmp['rows']()).toHaveLength(1);
    expect(cmp['walletName'](wallet)).toBe('Sample Corp · Me · USD');

    fixture.componentRef.setInput('section', 'Wallet');
    fixture.detectChanges();
    expect(cmp['rows']()).toHaveLength(2);
    expect(cmp['balance']()).toBe(349);
    cmp['statementDate'].set('2026-04-01');
    cmp['statementBalance'].set('300');
    expect(cmp['reconciliation']()).toEqual({ balance: 349, difference: 49 });

    fixture.componentRef.setInput('section', 'Purchases');
    fixture.detectChanges();
    expect(cmp['rows']()).toHaveLength(1);
    expect(
      cmp['rows']()[0].details.some((d: { label: string }) => d.label === 'Reported tax basis'),
    ).toBe(true);
  });

  it('drops the start date only when every offering name already shows its dates', () => {
    const dated = { ...offering, label: '01/01/2026 - 31/12/2026' };
    const keys = (offerings: EsppOffering[]) => {
      TestBed.resetTestingModule();
      const { fixture, cmp } = setup(offerings);
      fixture.detectChanges();
      return cmp['tableColumns']().map((column) => column.key);
    };
    expect(keys([dated])).toEqual(['label', 'first', 'second']);
    expect(keys([offering])).toContain('date');
    expect(keys([dated, { ...offering, id: 'off2' }])).toContain('date');
  });

  it('opens add/edit drafts and resets filters on wallet change', () => {
    const { fixture, cmp } = setup();
    fixture.detectChanges();

    cmp['offeringFilter'].set('off1');
    cmp['statementBalance'].set('100');
    cmp['changeWallet']('w1');
    expect(cmp['offeringFilter']()).toBe('');
    expect(cmp['statementBalance']()).toBe('');

    cmp['add']('espp_offerings');
    expect(cmp['draft']().table).toBe('espp_offerings');

    cmp['edit']('espp_purchases', purchase);
    expect(cmp['draft']().editing).toBe(true);
  });
});
