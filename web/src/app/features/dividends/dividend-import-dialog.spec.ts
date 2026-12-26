import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Dividend, DividendInput, DividendsService } from '../../core/data/dividends.service';
import { PortfolioService } from '../../core/data/portfolio.service';
import { DividendImportDialog } from './dividend-import-dialog';
import type { PlannedDividend } from './dividend-import';

interface DialogTestApi {
  show(): void;
  read(file: File | undefined): Promise<void>;
  import(): Promise<void>;
  choose(row: PlannedDividend, include: boolean): void;
  selectPortfolio(id: string): void;
  plan(): PlannedDividend[];
  columns(): { key: string }[];
  saveLabel(): string;
  status(): string;
  fileError(): string;
  zeroRowsNote(): string;
  dialog: { open(): boolean; error(): string | null; form(): { portfolioId: string | null } };
}

const NO_TAX = { exchange_rate: null, amount_usd_after_tax: null, amount_inr_after_tax: null };
const ROW = 'IN,SAMPLEIN,2026-06-11,100,';
const csv = (...rows: string[]) =>
  new File(
    [['Market,Symbol,Date received,Amount (INR),Amount (USD)', ...rows].join('\n')],
    'dividends.csv',
  );
const savedRow: Dividend = {
  id: 'd1',
  owner_id: 'o1',
  portfolio_id: 'p1',
  market: 'IN',
  symbol: 'SAMPLEIN',
  paid_on: '2026-06-11',
  amount_inr: 100,
  amount_usd: null,
  ...NO_TAX,
  created_at: '',
  updated_at: '',
};

describe('DividendImportDialog', () => {
  function setup(saved: Dividend[] = [], scope: string | null = 'p1') {
    const entries = signal(saved);
    const error = signal<string | null>(null);
    const load = vi.fn(() => Promise.resolve());
    const importMany = vi.fn((rows: DividendInput[]) =>
      Promise.resolve<string | null>(rows.length ? null : 'empty'),
    );
    const active = [
      { id: 'p1', name: 'Me', is_active: true },
      { id: 'p2', name: 'Family', is_active: true },
    ];
    TestBed.configureTestingModule({
      imports: [DividendImportDialog],
      providers: [
        { provide: DividendsService, useValue: { entries, error, load, importMany } },
        { provide: PortfolioService, useValue: { active: signal(active), scope: signal(scope) } },
      ],
    });
    const component = TestBed.createComponent(DividendImportDialog)
      .componentInstance as unknown as DialogTestApi;
    component.show();
    return { component, entries, error, load, importMany };
  }

  it('imports the new rows in one write and closes', async () => {
    const { component, importMany } = setup([savedRow]);
    await component.read(csv(ROW, 'US,SMPL,2026-09-11,1700,20'));
    expect(component.saveLabel()).toBe('Import 1 dividend');
    expect(component.status()).toBe('1 dividend ready to import. 1 not ticked.');
    await component.import();
    expect(importMany).toHaveBeenCalledExactlyOnceWith([
      {
        portfolio_id: 'p1',
        market: 'US',
        symbol: 'SMPL',
        paid_on: '2026-09-11',
        amount_inr: 1700,
        amount_usd: 20,
        ...NO_TAX,
      },
    ]);
    expect(component.dialog.open()).toBe(false);
  });

  it('asks for a portfolio, a file and something new', async () => {
    const { component, importMany } = setup([savedRow], null);
    await component.import();
    expect(component.dialog.error()).toBe('Choose a portfolio.');
    component.selectPortfolio('p1');
    await component.import();
    expect(component.dialog.error()).toBe('Choose a valid dividends CSV.');
    await component.read(csv(ROW));
    await component.import();
    expect(component.dialog.error()).toBe('Tick at least one dividend to import.');
    expect(importMany).not.toHaveBeenCalled();
    component.choose(component.plan()[0], true);
    await component.import();
    expect(importMany).toHaveBeenCalledOnce();
  });

  it('keeps the row order of the file and shows only the columns the file needs', async () => {
    const { component } = setup([savedRow], null);
    await component.read(csv('IN,SMPL,2026-09-11,50,', ROW));
    const keys = () => component.columns().map((column) => column.key);
    expect(keys()).toEqual(['include', 'symbol', 'market', 'paid_on', 'amount_inr']);
    component.selectPortfolio('p1');
    expect(keys()).toContain('status');
    expect(component.plan().map((row) => [row.index, row.saved])).toEqual([
      [0, false],
      [1, true],
    ]);
    component.choose(component.plan()[1], true);
    expect(component.plan().map((row) => row.index)).toEqual([0, 1]);
    await component.read(csv('US,SMPL,2026-09-11,1700,20'));
    expect(keys()).toContain('amount_usd');
  });

  it('imports an INDmoney report with its rate and after-tax amounts', async () => {
    const { component, importMany } = setup();
    const report = [
      'Name,Symbol,Date,Exchange Rate,USD Amount,INR Amount,USD Amount after Tax,INR Amount after Tax',
      'Sample Networks,SMPL,2026-09-11,85,10,850,7.5,637.5',
      'Sample Networks,SMPL,2026-06-11,85,0,0,0,0',
    ];
    await component.read(new File([report.join('\n')], 'dividends.csv'));
    expect(component.columns().map((column) => column.key)).toEqual(
      expect.arrayContaining(['after_tax', 'exchange_rate']),
    );
    expect(component.zeroRowsNote()).toBe('1 row with a zero amount is left out.');
    await component.import();
    expect(importMany).toHaveBeenCalledExactlyOnceWith([
      {
        portfolio_id: 'p1',
        market: 'US',
        symbol: 'SMPL',
        paid_on: '2026-09-11',
        amount_inr: 850,
        amount_usd: 10,
        exchange_rate: 85,
        amount_usd_after_tax: 7.5,
        amount_inr_after_tax: 637.5,
      },
    ]);
  });

  it('leaves out a new row that is unticked', async () => {
    const { component, importMany } = setup();
    await component.read(csv(ROW, 'US,SMPL,2026-09-11,1700,20'));
    component.choose(component.plan()[0], false);
    expect(component.saveLabel()).toBe('Import 1 dividend');
    await component.import();
    expect(importMany).toHaveBeenCalledExactlyOnceWith([expect.objectContaining({ market: 'US' })]);
  });

  it('forgets rows chosen again when the portfolio changes', async () => {
    const { component } = setup([savedRow]);
    await component.read(csv(ROW));
    component.choose(component.plan()[0], true);
    component.selectPortfolio('p2');
    expect(component.plan()[0]).toMatchObject({ saved: false, included: true });
    component.selectPortfolio('p1');
    expect(component.plan()[0]).toMatchObject({ saved: true, included: false });
  });

  it('stops when the saved dividends changed since the preview', async () => {
    const { component, entries, load, importMany } = setup();
    await component.read(csv(ROW));
    load.mockImplementation(() => {
      entries.set([savedRow]);
      return Promise.resolve();
    });
    await component.import();
    expect(importMany).not.toHaveBeenCalled();
    expect(component.dialog.error()).toContain('Your saved dividends have changed.');
    expect(component.plan()[0].saved).toBe(true);
  });

  it('writes nothing when the saved dividends cannot be read, and keeps a failed import open', async () => {
    const { component, error, importMany } = setup();
    await component.read(csv(ROW));
    error.set('Could not load your dividends.');
    await component.import();
    expect(importMany).not.toHaveBeenCalled();
    expect(component.dialog.error()).toContain('Could not check your saved dividends.');

    error.set(null);
    importMany.mockResolvedValueOnce('Could not save. Try again.');
    await component.import();
    expect(component.dialog.error()).toBe('Could not save. Try again.');
    expect(component.dialog.open()).toBe(true);
  });

  it('reports a bad or oversized file and clears the preview', async () => {
    const { component } = setup();
    await component.read(csv(ROW));
    await component.read(csv('UK,A,2026-06-11,1,'));
    expect(component.fileError()).toContain('CSV row 2 needs IN or US');
    expect(component.plan()).toEqual([]);
    await component.read(new File(['x'.repeat(1024 * 1024 + 1)], 'big.csv'));
    expect(component.fileError()).toBe('Choose a CSV file smaller than 1 MB.');
    await component.read(undefined);
    expect(component.fileError()).toBe('');
  });
});
