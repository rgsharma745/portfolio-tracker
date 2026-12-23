import { provideRouter } from '@angular/router';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { NpsService, type NpsContribution, type NpsHolding } from '../../core/data/nps.service';
import { PortfolioService } from '../../core/data/portfolio.service';
import {
  NpsPage,
  xirrText,
  type AccountView,
  type ContributionRow,
  type SchemeRow,
} from './nps-page';

interface NpsPageTestApi {
  visible(): ContributionRow[];
  footer(): { amount: number };
  addContribution(c?: 'self' | 'employer'): void;
  editContribution(row: ContributionRow): void;
  saveContribution(): void;
  removeContribution(): void;
  addAccount(): void;
  addScheme(a: AccountView): void;
  editScheme(row: SchemeRow): void;
  saveScheme(): void;
  removeScheme(): void;
  updateUnits(a: AccountView): void;
  setLineUnits(id: string, units: string): void;
  saveUnits(): void;
  clearFilters(): void;
  selectTab(value: string): void;
  showYear(fy: number): void;
  tab(): string;
  columns(): { key: string }[];
  accounts(): AccountView[];
  schemeRows(): SchemeRow[];
  fyFilter: { set(v: number | null): void };
  contributorFilter: { set(v: string | null): void };
  contributionDialog: { open(): boolean; editingId(): string | null };
  schemeDialog: { open(): boolean; editingId(): string | null };
  unitsDialog: { open(): boolean };
}

const holding: NpsHolding = {
  id: 'h1',
  owner_id: 'o1',
  portfolio_id: 'p1',
  account: 'PRAN-1',
  scheme_class: 'E',
  scheme_code: 'SM001001',
  scheme_name: 'Sample Scheme E',
  units: 100,
  units_as_of: '2026-11-01',
  created_at: '',
  updated_at: '',
};

const contribution: NpsContribution = {
  id: 'c1',
  owner_id: 'o1',
  portfolio_id: 'p1',
  account: 'PRAN-1',
  contribution_date: '2026-06-01',
  contributor: 'self',
  amount: 5000,
  created_at: '',
  updated_at: '',
};

describe('NpsPage', () => {
  function setup() {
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
    const saveHolding = vi.fn(() => Promise.resolve(null));
    const removeHolding = vi.fn(() => Promise.resolve(null));
    const updateUnits = vi.fn(() => Promise.resolve(null));
    const saveContribution = vi.fn(() => Promise.resolve(null));
    const removeContribution = vi.fn(() => Promise.resolve(null));

    TestBed.configureTestingModule({
      imports: [NpsPage],
      providers: [
        provideRouter([]),
        {
          provide: NpsService,
          useValue: {
            loaded: signal(true),
            error: signal(null),
            holdings: signal([holding]),
            contributions: signal([contribution]),
            navs: signal([
              { scheme_code: 'SM001001', nav: 25, nav_date: '2026-12-01', prev_nav: 24 },
            ]),
            xirrRows: signal([
              {
                owner_id: 'o1',
                scope: 'all',
                portfolio_id: null,
                account: null,
                xirr: 0.12,
                as_of: '2026-12-01',
              },
            ]),
            saveHolding,
            removeHolding,
            updateUnits,
            saveContribution,
            removeContribution,
          },
        },
        {
          provide: PortfolioService,
          useValue: {
            active: signal([{ id: 'p1', name: 'Me', is_active: true }]),
            portfolios: signal([{ id: 'p1', name: 'Me', is_active: true }]),
            scope: signal('p1'),
            scopeIds: signal(['p1']),
          },
        },
      ],
    });
    const fixture = TestBed.createComponent(NpsPage);
    return {
      fixture,
      cmp: fixture.componentInstance as unknown as NpsPageTestApi,
      saveHolding,
      removeHolding,
      updateUnits,
      saveContribution,
      removeContribution,
    };
  }

  it('formats xirrText and renders accounts, schemes, and contributions', () => {
    expect(xirrText(null)).toBe('—');
    expect(xirrText(0.12)).toBe('+12.00%');

    const { fixture, cmp } = setup();
    fixture.detectChanges();

    expect(cmp.accounts()).toHaveLength(1);
    expect(cmp.visible()).toHaveLength(1);
    expect(cmp.footer().amount).toBe(5000);
    // One account: its name is in the account panel, not on every contribution.
    expect(cmp.columns().map((c) => c.key)).not.toContain('account');

    cmp.fyFilter.set(2025);
    cmp.contributorFilter.set('employer');
    expect(cmp.visible()).toHaveLength(0);
    cmp.clearFilters();
    expect(cmp.visible()).toHaveLength(1);
  });

  it('shows each account as a statement from contributions to value', () => {
    const { fixture } = setup();
    fixture.detectChanges();

    const root = fixture.nativeElement as HTMLElement;
    const rows = [...root.querySelectorAll('.statement > div')].map((row) => [
      row.querySelector('dt')?.textContent?.trim(),
      row.querySelector('dd')?.textContent?.trim(),
    ]);
    expect(rows).toEqual([
      ['Self', '₹5,000'],
      ['Employer', '₹0'],
      ['Invested', '₹5,000'],
      ['P&L', '-₹2,500'],
      ['Value', '₹2,500'],
    ]);
  });

  it('opens the contributions of a financial year and clears the filter on return', () => {
    const { fixture, cmp } = setup();
    fixture.detectChanges();

    cmp.contributorFilter.set('employer');
    cmp.showYear(2026);
    expect(cmp.tab()).toBe('contributions');
    expect(cmp.visible()).toHaveLength(1);
    cmp.showYear(2025);
    expect(cmp.visible()).toHaveLength(0);

    cmp.selectTab('years');
    cmp.selectTab('contributions');
    expect(cmp.visible()).toHaveLength(1);
  });

  it('opens and submits contribution, scheme, and units dialogs', async () => {
    const {
      fixture,
      cmp,
      saveContribution,
      removeContribution,
      saveHolding,
      removeHolding,
      updateUnits,
    } = setup();
    fixture.detectChanges();

    cmp.addContribution('employer');
    expect(cmp.contributionDialog.open()).toBe(true);
    cmp.editContribution(cmp.visible()[0]);
    cmp.saveContribution();
    await vi.waitFor(() => expect(saveContribution).toHaveBeenCalledTimes(1));

    cmp.editContribution(cmp.visible()[0]);
    cmp.removeContribution();
    await vi.waitFor(() => expect(removeContribution).toHaveBeenCalledTimes(1));

    cmp.addAccount();
    expect(cmp.schemeDialog.open()).toBe(true);
    cmp.addScheme(cmp.accounts()[0]);
    cmp.editScheme({
      id: 'h1',
      holding,
      name: 'Sample Scheme E',
      schemeClass: 'Scheme E',
      account: 'PRAN-1',
      portfolio: 'Me',
      units: 100,
      nav: 25,
      navDate: '2026-12-01',
      stale: false,
      value: 2500,
      dayChange: 100,
    });
    cmp.saveScheme();
    await vi.waitFor(() => expect(saveHolding).toHaveBeenCalledTimes(1));
    await vi.waitFor(() => expect(cmp.schemeDialog.open()).toBe(false));

    cmp.editScheme({
      id: 'h1',
      holding,
      name: 'Sample Scheme E',
      schemeClass: 'Scheme E',
      account: 'PRAN-1',
      portfolio: 'Me',
      units: 100,
      nav: 25,
      navDate: '2026-12-01',
      stale: false,
      value: 2500,
      dayChange: 100,
    });
    cmp.removeScheme();
    await vi.waitFor(() => expect(removeHolding).toHaveBeenCalledTimes(1));

    cmp.updateUnits(cmp.accounts()[0]);
    expect(cmp.unitsDialog.open()).toBe(true);
    cmp.setLineUnits('h1', '110');
    cmp.saveUnits();
    await vi.waitFor(() => expect(updateUnits).toHaveBeenCalledTimes(1));
  });
});
