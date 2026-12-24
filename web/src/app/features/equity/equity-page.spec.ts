import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap } from '@angular/router';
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
import { HoldingsService } from '../../core/data/holdings.service';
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

const schedule: EquitySchedule = {
  id: 'sch1',
  owner_id: 'o1',
  portfolio_id: 'p1',
  grant_id: 'g1',
  scheduled_on: '2026-12-01',
  quantity: 10,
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
  tax(): { value: number | null; note: string };
  unscheduled(): number;
  columns(): { header: string }[];
}

describe('EquityPage', () => {
  function setup(mode: 'grants' | 'espp', changes: Record<string, unknown> = {}) {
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
      ...changes,
    });

    TestBed.configureTestingModule({
      imports: [EquityPage],
      providers: [
        {
          provide: ActivatedRoute,
          useValue: {
            snapshot: { data: { equityPage: mode }, queryParamMap: convertToParamMap({}) },
          },
        },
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
        {
          provide: HoldingsService,
          useValue: {
            prices: signal([
              { market: 'US', symbol: 'SMPL', close: 12.5, price_date: '2026-10-30' },
            ]),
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
    expect(cmp['rows']()[0]).toMatchObject({ quote: '$12.50', date: '2026-10-30' });
    expect(cmp['columns']()[1].header).toBe('Price as of');

    cmp['add']('grant');
    expect(cmp['draft']().kind).toBe('grant');
    cmp['edit'](cmp['rows']()[0]);
    expect(cmp['draft']().editing).toBe(true);
  });

  it('tags rows only with the company, portfolio or type that tells them apart', () => {
    const single = setup('grants');
    single.fixture.detectChanges();
    expect((single.cmp['rows']() as { tags: string[] }[])[0].tags).toEqual([]);
    expect(single.fixture.nativeElement.textContent).not.toContain('Sample Corp · SMPL · Me');
    TestBed.resetTestingModule();

    const other = { ...security, id: 'sec2', name: 'Sample Networks', symbol: 'SNET' };
    const { fixture, cmp } = setup('grants', {
      securities: [security, other],
      grants: [grant, { ...grant, id: 'g2', security_id: 'sec2', kind: 'RSU', label: '2025 RSU' }],
    });
    fixture.detectChanges();
    const tags = (cmp['rows']() as { name: string; tags: string[] }[])
      .map((row) => [row.name, ...row.tags].join('|'))
      .sort();
    // Both grants sit in one portfolio, so the portfolio never repeats; the symbol stays on Companies.
    expect(tags).toEqual(['2024 Options|Sample Corp|ESOP', '2025 RSU|Sample Networks|RSU']);
  });

  it('labels each card date and colours its status', () => {
    const { fixture, cmp } = setup('grants');
    fixture.detectChanges();
    const api = cmp as unknown as {
      dateLabel(row: { status: string }): string;
      statusTone(status: string): string;
    };
    expect(api.dateLabel({ status: 'Partially vested' })).toBe('Granted');
    const shown = (cmp as unknown as { shownStatus(row: { status: string }): string }).shownStatus;
    expect(shown.call(cmp, { status: 'Partially vested' })).toBe('');
    expect(shown.call(cmp, { status: 'Expired' })).toBe('Expired');
    cmp['changeView']('Vesting');
    expect(api.dateLabel({ status: 'Vested' })).toBe('Vested');
    expect(api.dateLabel({ status: 'Scheduled' })).toBe('Due');
    expect(api.statusTone('Overdue')).toBe('down');
    expect(api.statusTone('Vested')).toBe('up');
    expect(api.statusTone('Partially vested')).toBe('plain');
  });

  it('says what is missing instead of showing zero tax or no vesting panel', () => {
    const { fixture, cmp } = setup('grants', {
      grants: [{ ...grant, kind: 'RSU', grant_price: null, expires_on: null }],
      schedule: [],
      events: [{ ...vest, schedule_id: null, tax_units: 2 }],
    });
    fixture.detectChanges();
    const text = (fixture.nativeElement as HTMLElement).textContent;

    expect(cmp['tax']()).toEqual({ value: null, note: 'No amount on 1 entry' });
    expect(cmp['unscheduled']()).toBe(12);
    expect(text).toContain('No vesting dates added');
    expect(text).not.toContain('Options exercised');
    expect(text).not.toContain('Purchase cost');
    expect(cmp['columns']().map((column) => column.header)).toEqual([
      'Grant',
      'Date',
      'Granted',
      'Vested',
      'Pending',
      'Held',
      'Current value',
    ]);
  });

  it('keeps a tax amount entered as zero and says so', () => {
    const { fixture, cmp } = setup('grants', {
      events: [{ ...vest, tax_units: 2, tax_paid_inr: 0 }],
    });
    fixture.detectChanges();
    expect(cmp['tax']()).toEqual({ value: 0, note: 'Entered as ₹0 on 1 entry' });
  });

  it('keeps option figures when the selection includes an ESOP', () => {
    const { fixture } = setup('grants');
    fixture.detectChanges();
    const text = (fixture.nativeElement as HTMLElement).textContent;

    expect(text).toContain('Options exercised');
    expect(text).toContain('Purchase cost');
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
