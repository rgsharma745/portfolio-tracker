import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { PfService, type PfCompany, type PfEntry } from '../../core/data/pf.service';
import { PortfolioService } from '../../core/data/portfolio.service';
import { PfPage, comparePfCompanies, rowTitle, type PfRow } from './pf-page';

interface PfPageTestApi {
  visible(): PfRow[];
  addNextFor(company: string, portfolioId: string): void;
  addCompany(): void;
  addInterestFor(company: string, portfolioId: string): void;
  setType(type: 'monthly' | 'interest'): void;
  setCompany(company: string): void;
  edit(row: PfRow): void;
  editCompany(c: PfCompany): void;
  clearFilters(): void;
  save(): void;
  remove(): void;
  saveCompany(): void;
  companyFilter: { set(v: string): void };
  fyFilter: { set(v: number | null): void };
  dialog: { open(): boolean };
  companyDialog: { open(): boolean };
}

const company: PfCompany = {
  id: 'c1',
  owner_id: 'o1',
  portfolio_id: 'p1',
  company: 'Sample Co',
  start_date: '2025-01-01',
  exit_date: null,
  created_at: '',
  updated_at: '',
};

const entry: PfEntry = {
  id: 'e1',
  owner_id: 'o1',
  portfolio_id: 'p1',
  company: 'Sample Co',
  contribution_type: 'monthly',
  wage_month: 'Nov',
  wage_year: 2026,
  transaction_date: '2026-12-01',
  employee_amount: 1000,
  employer_amount: 1000,
  pension_amount: 500,
  created_at: '',
  updated_at: '',
};

describe('PfPage', () => {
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
    const save = vi.fn(() => Promise.resolve(null));
    const remove = vi.fn(() => Promise.resolve(null));
    const saveCompany = vi.fn(() => Promise.resolve(null));

    TestBed.configureTestingModule({
      imports: [PfPage],
      providers: [
        {
          provide: PfService,
          useValue: {
            loaded: signal(true),
            error: signal(null),
            entries: signal([entry]),
            companies: signal([company, { ...company, id: 'c2', company: 'Other' }]),
            save,
            remove,
            saveCompany,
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
    const fixture = TestBed.createComponent(PfPage);
    return {
      fixture,
      cmp: fixture.componentInstance as unknown as PfPageTestApi,
      save,
      remove,
      saveCompany,
    };
  }

  it('sorts companies and formats row titles', () => {
    expect(rowTitle({ type: 'interest', wageLabel: null })).toBe('Interest');
    expect(rowTitle({ type: 'monthly', wageLabel: 'Nov 2026' })).toBe('Nov 2026');
    expect(
      comparePfCompanies(
        { company: 'A', start_date: '2025-01-01', exit_date: null },
        { company: 'B', start_date: '2026-01-01', exit_date: '2026-06-01' },
      ),
    ).toBe(-1);
  });

  it('filters entries and opens/submits entry and company dialogs', async () => {
    const { fixture, cmp, save, remove, saveCompany } = setup();
    fixture.detectChanges();

    expect(cmp.visible()).toHaveLength(1);
    cmp.companyFilter.set('p1:Other');
    expect(cmp.visible()).toHaveLength(0);
    cmp.companyFilter.set('out-of-scope:Other');
    expect(cmp.visible()).toHaveLength(1);
    cmp.clearFilters();
    expect(cmp.visible()).toHaveLength(1);

    cmp.addNextFor('Sample Co', 'p1');
    expect(cmp.dialog.open()).toBe(true);
    cmp.setType('interest');
    cmp.setCompany('Sample Co');
    cmp.addInterestFor('Sample Co', 'p1');
    cmp.edit(cmp.visible()[0]);
    cmp.save();
    await vi.waitFor(() => expect(save).toHaveBeenCalledTimes(1));

    cmp.edit(cmp.visible()[0]);
    cmp.remove();
    await vi.waitFor(() => expect(remove).toHaveBeenCalledTimes(1));

    cmp.addCompany();
    expect(cmp.companyDialog.open()).toBe(true);
    cmp.editCompany(company);
    cmp.saveCompany();
    await vi.waitFor(() => expect(saveCompany).toHaveBeenCalledTimes(1));
  });
});
