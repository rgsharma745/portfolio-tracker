import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { PortfolioService } from '../../core/data/portfolio.service';
import { PpfService, type PpfEntry } from '../../core/data/ppf.service';
import { PpfPage, type PpfRow } from './ppf-page';

interface PpfPageTestApi {
  visible(): PpfRow[];
  thisYearNote(): string;
  addAccount(): void;
  add(type?: 'investment' | 'interest'): void;
  edit(row: PpfRow): void;
  clearFilters(): void;
  save(): void;
  remove(): void;
  fyFilter: { set(v: number | null): void };
  accountFilter: { set(v: string): void };
  dialog: { open(): boolean };
}

const entry: PpfEntry = {
  id: 'e1',
  owner_id: 'o1',
  portfolio_id: 'p1',
  account: 'SBI PPF',
  entry_type: 'investment',
  entry_date: '2026-06-01',
  amount: 50000,
  created_at: '',
  updated_at: '',
};

describe('PpfPage', () => {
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

    TestBed.configureTestingModule({
      imports: [PpfPage],
      providers: [
        {
          provide: PpfService,
          useValue: {
            loaded: signal(true),
            error: signal(null),
            entries: signal([entry]),
            save,
            remove,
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
    const fixture = TestBed.createComponent(PpfPage);
    return {
      fixture,
      cmp: fixture.componentInstance as unknown as PpfPageTestApi,
      save,
      remove,
    };
  }

  it('computes year note, filters entries, and submits add/edit/remove dialogs', async () => {
    const { fixture, cmp, save, remove } = setup();
    fixture.detectChanges();

    expect(cmp.visible()).toHaveLength(1);
    expect(cmp.thisYearNote()).toContain('left of');

    cmp.fyFilter.set(2020);
    expect(cmp.visible()).toHaveLength(0);
    cmp.clearFilters();
    expect(cmp.visible()).toHaveLength(1);

    cmp.addAccount();
    expect(cmp.dialog.open()).toBe(true);
    cmp.add('interest');
    cmp.edit(cmp.visible()[0]);
    cmp.save();
    await vi.waitFor(() => expect(save).toHaveBeenCalledTimes(1));
    await vi.waitFor(() => expect(cmp.dialog.open()).toBe(false));

    cmp.edit(cmp.visible()[0]);
    cmp.remove();
    await vi.waitFor(() => expect(remove).toHaveBeenCalledTimes(1));
  });
});
