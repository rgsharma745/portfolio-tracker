import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { CardsService } from '../../core/data/cards.service';
import { EquityService } from '../../core/data/equity.service';
import { FdService } from '../../core/data/fd.service';
import { HoldingsService } from '../../core/data/holdings.service';
import { NpsService } from '../../core/data/nps.service';
import { PfService } from '../../core/data/pf.service';
import { PortfolioService } from '../../core/data/portfolio.service';
import { PpfService } from '../../core/data/ppf.service';
import { SnapshotsService } from '../../core/data/snapshots.service';
import { OverviewPage } from './overview-page';

interface OverviewPageTestApi {
  loaded(): boolean;
  error(): string | null;
  balanceGroups(): { title: string; rows: { label: string; value: number | null }[] }[];
  allocation(): { key: string; value: number }[];
  summaryRows(): { id: string; value: number }[];
  summaryFooter(): { name: string } | null;
  retry(): void;
}

describe('OverviewPage', () => {
  function setup(loaded = true, errorMsg: string | null = null) {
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

    const loadFns = {
      holdings: vi.fn(() => Promise.resolve()),
      equity: vi.fn(() => Promise.resolve()),
      cards: vi.fn(() => Promise.resolve()),
      pf: vi.fn(() => Promise.resolve()),
      ppf: vi.fn(() => Promise.resolve()),
      nps: vi.fn(() => Promise.resolve()),
      fd: vi.fn(() => Promise.resolve()),
    };

    TestBed.configureTestingModule({
      imports: [OverviewPage],
      providers: [
        provideRouter([]),
        {
          provide: HoldingsService,
          useValue: {
            loaded: signal(loaded),
            error: signal(errorMsg),
            mf: signal([
              {
                id: 'm1',
                owner_id: 'o1',
                portfolio_id: 'p1',
                scheme_code: '100',
                scheme_name: 'Sample Fund',
                folio: null,
                units: 10,
                invested: 400,
                created_at: '',
                updated_at: '',
              },
            ]),
            navQuotes: signal(new Map([['100', { price: 50, date: '2026-12-01', prev: 49 }]])),
            stocks: signal([]),
            foreignCash: () => ({ usd: 0, inr: 0, negative: false }),
            priceQuotes: signal(new Map()),
            usdInr: signal(85),
            savings: signal([
              {
                id: 's1',
                owner_id: 'o1',
                portfolio_id: 'p1',
                bank: 'Sample Bank',
                label: 'Main',
                balance: 1000,
                notes: null,
                created_at: '',
                updated_at: '',
              },
            ]),
            load: loadFns.holdings,
          },
        },
        {
          provide: CardsService,
          useValue: {
            loaded: signal(loaded),
            error: signal(null),
            bills: signal([]),
            load: loadFns.cards,
          },
        },
        {
          provide: PfService,
          useValue: {
            loaded: signal(loaded),
            error: signal(null),
            entries: signal([]),
            load: loadFns.pf,
          },
        },
        {
          provide: PpfService,
          useValue: {
            loaded: signal(loaded),
            error: signal(null),
            entries: signal([]),
            load: loadFns.ppf,
          },
        },
        {
          provide: NpsService,
          useValue: {
            loaded: signal(loaded),
            error: signal(null),
            holdings: signal([]),
            contributions: signal([]),
            navs: signal([]),
            load: loadFns.nps,
          },
        },
        {
          provide: FdService,
          useValue: {
            loaded: signal(loaded),
            error: signal(null),
            deposits: signal([]),
            load: loadFns.fd,
          },
        },
        {
          provide: EquityService,
          useValue: {
            lotsLoaded: signal(loaded),
            lotSecurities: signal([]),
            lotsError: signal(null),
            lots: signal([]),
            esppLots: signal([]),
            walletValues: signal([{ id: 'w1', portfolio_id: 'p1', value_inr: 250 }]),
            loadLots: loadFns.equity,
          },
        },
        {
          provide: SnapshotsService,
          useValue: { snapshots: signal([]), loaded: signal(true), error: signal(null) },
        },
        {
          provide: PortfolioService,
          useValue: {
            active: signal([
              { id: 'p1', name: 'Me', is_active: true },
              { id: 'p2', name: 'Spouse', is_active: true },
            ]),
            scopeIds: signal(['p1', 'p2']),
          },
        },
      ],
    });
    const fixture = TestBed.createComponent(OverviewPage);
    return {
      fixture,
      cmp: fixture.componentInstance as unknown as OverviewPageTestApi,
      loadFns,
    };
  }

  it('computes balance groups, allocation, and multi-portfolio summary', () => {
    const { fixture, cmp } = setup();
    fixture.detectChanges();

    expect(cmp.loaded()).toBe(true);
    expect(cmp.error()).toBeNull();
    expect(cmp.balanceGroups()).toHaveLength(2);
    expect(cmp.allocation().map((a) => a.key)).toEqual(['Funds & stocks', 'Cash & deposits']);
    expect(cmp.summaryRows()).toHaveLength(2);
    expect(cmp.summaryFooter()?.name).toBe('Family total');
  });

  it('surfaces errors and retries all services', () => {
    const { fixture, cmp, loadFns } = setup(false, 'Load failed');
    fixture.detectChanges();

    expect(cmp.loaded()).toBe(false);
    expect(cmp.error()).toBe('Load failed');
    cmp.retry();
    expect(loadFns.holdings).toHaveBeenCalledTimes(1);
    expect(loadFns.equity).toHaveBeenCalledTimes(1);
    expect(loadFns.cards).toHaveBeenCalledTimes(1);
    expect(loadFns.pf).toHaveBeenCalledTimes(1);
    expect(loadFns.ppf).toHaveBeenCalledTimes(1);
    expect(loadFns.nps).toHaveBeenCalledTimes(1);
    expect(loadFns.fd).toHaveBeenCalledTimes(1);
  });
});
