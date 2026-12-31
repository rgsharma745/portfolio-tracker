import { computed, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { navQuotes } from '../../core/calc/mf';
import { CamsService } from '../../core/data/cams.service';
import { ConnectionsService } from '../../core/data/connections.service';
import { HoldingsService, MfHolding } from '../../core/data/holdings.service';
import { LastSyncs } from '../../core/data/last-sync';
import { MfTransactionsService } from '../../core/data/mf-transactions.service';
import { PortfolioService } from '../../core/data/portfolio.service';
import { BreakpointService } from '../../shared/layout/breakpoint.service';
import { MfPage } from './mf-page';

const holding = (id: string, portfolio_id: string, code: string | null): MfHolding => ({
  id,
  owner_id: 'o',
  portfolio_id,
  scheme_code: code,
  scheme_name: `Fund ${id}`,
  folio: null,
  units: 10,
  invested: 400,
  created_at: '',
  updated_at: '',
});

function render(mobile: boolean, lastSyncs: LastSyncs = {}, scope: string | null = null) {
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
  const mf = signal([holding('a', 'me', '100'), holding('b', 'wife', null)]);
  const navs = signal([
    {
      scheme_code: '100',
      nav: 50,
      nav_date: '2026-11-03',
      prev_nav: 49,
      category: 'Equity Scheme - Flexi Cap Fund',
    },
  ]);
  TestBed.configureTestingModule({
    imports: [MfPage],
    providers: [
      provideRouter([]),
      {
        provide: HoldingsService,
        useValue: {
          mf,
          mfXirr: signal([]),
          loaded: signal(true),
          error: signal(null),
          navs,
          navQuotes: computed(() => navQuotes(navs())),
          saveMf: vi.fn(),
          remove: vi.fn(),
        },
      },
      {
        provide: PortfolioService,
        useValue: {
          portfolios: signal([
            { id: 'me', name: 'Me', is_active: true },
            { id: 'wife', name: 'Wife', is_active: true },
          ]),
          active: signal([
            { id: 'me', name: 'Me', is_active: true },
            { id: 'wife', name: 'Wife', is_active: true },
          ]),
          scope: signal(scope),
          scopeIds: signal(['me', 'wife']),
        },
      },
      {
        provide: MfTransactionsService,
        useValue: {
          transactions: signal([]),
          loaded: signal(true),
          loading: signal(false),
          error: signal(null),
          load: vi.fn(),
        },
      },
      {
        provide: CamsService,
        useValue: {
          syncs: signal([]),
          lastSyncs: signal(lastSyncs),
          now: signal(Date.parse('2026-11-04T10:00:00Z')),
        },
      },
      {
        provide: ConnectionsService,
        useValue: { camsPortfolios: signal([{ label: 'Me', value: 'me' }]) },
      },
      { provide: BreakpointService, useValue: { isMobile: signal(mobile) } },
    ],
  });
  const fixture = TestBed.createComponent(MfPage);
  return { fixture, mf, navs, el: fixture.nativeElement as HTMLElement };
}

describe('MfPage', () => {
  afterEach(() => vi.unstubAllGlobals());

  for (const mobile of [false, true]) {
    it(`lists funds with tags and totals (${mobile ? 'mobile' : 'desktop'})`, async () => {
      const { fixture, el, mf } = render(mobile);
      await fixture.whenStable();
      expect(el.textContent).toContain('Fund a');
      if (!mobile) {
        const headers = Array.from(el.querySelectorAll('th'), (cell) => cell.textContent.trim());
        expect(headers).toContain('XIRR');
      }
      expect(el.textContent).not.toContain('XIRR by folio');
      expect(
        el.querySelector('button[aria-label="Quote warning: No NAV available."]'),
      ).not.toBeNull();
      expect(el.textContent).toContain('1 fund has no NAV yet');
      mf.update((rows) => [...rows, holding('c', 'me', '100')]);
      await fixture.whenStable();
      expect(el.textContent).toContain('Fund c');
    });
  }

  it('shows the last CAMS import of the selected portfolio only', async () => {
    const last = { a1: { at: '2026-11-04T09:00:00.000Z', portfolioId: 'me' } };
    const { fixture, el } = render(false, last, 'me');
    await fixture.whenStable();
    expect(el.querySelector('app-synced-chip time')?.getAttribute('datetime')).toBe(last.a1.at);
    TestBed.resetTestingModule();
    const other = render(false, last, 'wife');
    await other.fixture.whenStable();
    expect(other.el.querySelector('app-synced-chip')).toBeNull();
  });

  for (const mobile of [false, true]) {
    it(`shows the allocation by category (${mobile ? 'mobile' : 'desktop'})`, async () => {
      const { fixture, el, mf, navs } = render(mobile);
      const router = TestBed.inject(Router);
      const navigate = vi.spyOn(router, 'navigate').mockResolvedValue(true);
      mf.update((rows) => [...rows, holding('c', 'me', '200')]);
      navs.update((rows) => [...rows, { ...rows[0], scheme_code: '200', nav: 150, category: '' }]);
      await fixture.whenStable();
      expect(el.querySelector('app-mf-allocation')).toBeNull();

      const tab = Array.from(el.querySelectorAll<HTMLElement>('p-tab')).find((t) =>
        t.textContent.includes('Allocation'),
      )!;
      tab.click();
      await fixture.whenStable();
      expect(navigate).toHaveBeenCalledWith(
        [],
        expect.objectContaining({ queryParams: { view: 'allocation' } }),
      );
      const view = el.querySelector('app-mf-allocation')!;
      const text = view.textContent.replace(/\s+/g, ' ');
      expect(text).toContain('1 fund has no AMFI category yet');
      expect(text).toContain('Flexi Cap');
      expect(view.querySelector('.bar')!.getAttribute('aria-label')).toBe(
        'Not classified ₹1,500 (75%), Equity ₹500 (25%)',
      );
      // The fund without a NAV is left out, so the total is the page's current value.
      if (!mobile) {
        const totals = Array.from(view.querySelectorAll('tfoot td'), (td) => td.textContent.trim());
        expect(totals.slice(0, 5)).toEqual(['Total', '2', '₹2,000', '100%', '₹800']);
        expect(view.querySelectorAll('.detail-toggle')).toHaveLength(2);
      } else {
        expect(view.querySelectorAll('details')).toHaveLength(2);
      }
    });
  }
});
