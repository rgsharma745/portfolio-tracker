import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute } from '@angular/router';
import {
  EquityService,
  type EquityEvent,
  type EquityGrant,
  type EquityLot,
  type EquitySale,
  type EquitySaleDetail,
  type EquitySchedule,
  type EquitySecurity,
  type EsppLot,
} from '../../core/data/equity.service';
import { PortfolioService } from '../../core/data/portfolio.service';
import { RefreshService } from '../../core/data/refresh.service';
import { EquityPage } from './equity-page';

const security: EquitySecurity = {
  id: 'sec1',
  owner_id: 'o1',
  name: 'Sample Corp',
  market: 'US',
  symbol: 'SMPL',
  currency: 'USD',
  private_price: null,
  private_price_date: null,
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

const schedule: EquitySchedule = {
  id: 'sch1',
  owner_id: 'o1',
  portfolio_id: 'p1',
  grant_id: 'g1',
  scheduled_on: '2026-12-01',
  quantity: 10,
};

const vest: EquityEvent = {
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
  tax_units: 0,
  tax_paid_inr: null,
  quantity: 8,
};

const lot: EquityLot = {
  id: 'ev1',
  owner_id: 'o1',
  portfolio_id: 'p1',
  grant_id: 'g1',
  schedule_id: 'sch1',
  security_id: 'sec1',
  grant_kind: 'ESOP',
  kind: 'vest',
  occurred_on: '2025-06-01',
  allotted_on: '2025-06-01',
  currency: 'USD',
  quantity: 8,
  tax_units: 0,
  sold_units: 2,
  held_units: 6,
  held_basis_inr: 7650,
  gross_fmv: 120,
  fmv: 15,
  fx: 85,
  fees: 0,
  purchase_price: null,
  basis_per_share_inr: 1275,
  purchase_cost_inr: null,
  perquisite: null,
  acquisition_expenses_inr: null,
  tax_paid_inr: null,
  current_price: 20,
  current_fx: 85,
  price_date: '2026-10-01',
  value_inr: 10200,
  unrealized_inr: 2550,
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
  brokerage: 1,
  other_fees: 0,
  bank_inr: null,
  bank_on: null,
  notes: null,
};

const saleDetail: EquitySaleDetail = {
  id: 'sd1',
  owner_id: 'o1',
  portfolio_id: 'p1',
  sale_id: 's1',
  security_id: 'sec1',
  grant_id: 'g1',
  event_id: 'ev1',
  espp_purchase_id: null,
  sold_on: '2026-08-01',
  allotted_on: '2025-06-01',
  currency: 'USD',
  quantity: 2,
  total_quantity: 2,
  gross: 44,
  net: 43,
  sale_net: 43,
  deductions: 0,
  sale_payout: 43,
  basis_inr: 2550,
  bank_inr: 3655,
  sale_bank_inr: null,
  bank_on: null,
  realized_inr: 1105,
  return_percent: 43.33,
  effective_fx: 85,
  holding_days: 426,
  classification: 'LTCG',
  exercise_deduction: 0,
  tax_deduction: 0,
  payout: 43,
  fx: 85,
  tax_basis_inr: null,
  tax_realized_inr: null,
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

interface EquityPageTestApi {
  rows(): unknown[];
  canRecordSale(): boolean;
  upcoming(): unknown[];
  changeView(view: string | number | undefined): void;
  view(): string;
  footer(): unknown;
  realizedNote(): string;
  add(kind: string): void;
  edit(row: unknown): void;
  draft(): { kind: string; editing: boolean };
  walletTotal(): number | null;
}

describe('EquityPage', () => {
  function setup(mode: 'grants' | 'espp') {
    vi.stubGlobal(
      'ResizeObserver',
      class {
        observe() {
          /* noop */
        }
        unobserve() {
          /* noop */
        }
        disconnect() {
          /* noop */
        }
      },
    );
    const load = vi.fn(() => Promise.resolve());
    const ledger = signal({
      securities: [security],
      grants: [grant],
      schedule: [schedule],
      events: [vest],
      lots: [lot],
      sales: [sale],
      saleDetails: [saleDetail],
      wallets: [
        {
          id: 'w1',
          owner_id: 'o1',
          portfolio_id: 'p1',
          security_id: 'sec1',
          currency: 'USD',
          mode: 'pooled',
          tracked_from: '2026-01-01',
        },
      ],
      offerings: [],
      entries: [],
      purchases: [],
      activity: [],
    });

    TestBed.configureTestingModule({
      imports: [EquityPage],
      providers: [
        { provide: ActivatedRoute, useValue: { snapshot: { data: { equityPage: mode } } } },
        {
          provide: EquityService,
          useValue: {
            ledger,
            esppLots: signal([esppLot]),
            walletValues: signal([{ id: 'w1', value_inr: 5000 }]),
            loaded: signal(true),
            error: signal(null),
            load,
          },
        },
        {
          provide: PortfolioService,
          useValue: {
            active: signal([{ id: 'p1', name: 'Me', is_active: true }]),
            scope: signal('p1'),
            scopeIds: signal(['p1']),
          },
        },
        RefreshService,
      ],
    });
    const fixture = TestBed.createComponent(EquityPage);
    return { fixture, cmp: fixture.componentInstance as unknown as EquityPageTestApi, load };
  }

  it('switches across Grants, Vesting, Exercises, Sales, and Companies views', () => {
    const { fixture, cmp } = setup('grants');
    fixture.detectChanges();

    expect(cmp['rows']()).toHaveLength(1);
    expect(cmp['canRecordSale']()).toBe(true);
    expect(cmp['upcoming']()).toHaveLength(1);

    cmp['changeView']('Vesting');
    expect(cmp['rows']().length).toBeGreaterThanOrEqual(1);

    cmp['changeView']('Exercises');
    expect(cmp['rows']()).toHaveLength(0);

    cmp['changeView']('Sales');
    expect(cmp['rows']()).toHaveLength(1);
    expect(cmp['footer']()).toEqual({ name: 'Total', quantity: 2, value: 1105 });
    expect(cmp['realizedNote']()).toBe('Includes sales at trade FX');

    cmp['changeView']('Companies');
    expect(cmp['rows']()).toHaveLength(1);

    cmp['add']('grant');
    expect(cmp['draft']().kind).toBe('grant');
    cmp['edit'](cmp['rows']()[0]);
    expect(cmp['draft']().editing).toBe(true);
  });

  it('handles espp mode wallet totals and sale eligibility', () => {
    const { fixture, cmp } = setup('espp');
    fixture.detectChanges();

    expect(cmp['walletTotal']()).toBe(5000);
    expect(cmp['canRecordSale']()).toBe(true);
    cmp['changeView']('Offerings');
    expect(cmp['rows']()).toEqual([]);
  });

  it('rejects tab values outside the active page views', () => {
    const { fixture, cmp } = setup('espp');
    fixture.detectChanges();

    expect(() => cmp['changeView'](undefined)).toThrow('Unsupported equity tab value: undefined');
    expect(() => cmp['changeView'](1)).toThrow('Unsupported equity tab value: 1');
    expect(cmp['view']()).toBe('Offerings');
  });
});
