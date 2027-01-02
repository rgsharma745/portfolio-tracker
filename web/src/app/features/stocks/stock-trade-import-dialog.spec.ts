import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { PortfolioService } from '../../core/data/portfolio.service';
import {
  StockTrade,
  StockTradeInput,
  StockTradesService,
} from '../../core/data/stock-trades.service';
import type { PlannedTrade } from './stock-trade-import';
import { StockTradeImportDialog } from './stock-trade-import-dialog';

interface DialogTestApi {
  show(): void;
  close(): void;
  read(file: File | undefined): Promise<void>;
  import(): Promise<void>;
  choose(row: PlannedTrade, include: boolean): void;
  chooseMany(pick: 'all' | 'none'): void;
  selectPortfolio(id: string): void;
  plan(): PlannedTrade[];
  columns(): { key: string }[];
  saveLabel(): string;
  status(): string;
  fileError(): string;
  otherSegmentsNote(): string;
  rowSummary(row: PlannedTrade): string;
  dialog: { open(): boolean; error(): string | null };
}

const ROW = 'EQ,SAMPLEIN,10,529.45,03-10-2024,buy';
const csv = (...rows: string[]) =>
  new File(
    [['segment,tradingsymbol,quantity,price,order_execution_time,trade_type', ...rows].join('\n')],
    'trades.csv',
  );
const input: StockTradeInput = {
  portfolio_id: 'p1',
  symbol: 'SAMPLEIN',
  entry_date: '2024-10-03',
  side: 'buy',
  quantity: 10,
  price: 529.45,
  instrument_id: null,
  trade_id: null,
  order_id: null,
  external_trade_type: null,
};
const savedRow = {
  ...input,
  id: 't1',
  owner_id: 'o1',
  created_at: '',
  updated_at: '',
} as StockTrade;

describe('StockTradeImportDialog', () => {
  function setup(saved: StockTrade[] = [], scope: string | null = 'p1') {
    const entries = signal(saved);
    const error = signal<string | null>(null);
    const load = vi.fn(() => Promise.resolve());
    const importMany = vi.fn((rows: StockTradeInput[]) =>
      Promise.resolve<string | null>(rows.length ? null : 'empty'),
    );
    const active = [
      { id: 'p1', name: 'Me', is_active: true },
      { id: 'p2', name: 'Family', is_active: true },
    ];
    TestBed.configureTestingModule({
      imports: [StockTradeImportDialog],
      providers: [
        { provide: StockTradesService, useValue: { entries, error, load, importMany } },
        { provide: PortfolioService, useValue: { active: signal(active), scope: signal(scope) } },
      ],
    });
    const component = TestBed.createComponent(StockTradeImportDialog)
      .componentInstance as unknown as DialogTestApi;
    component.show();
    return { component, entries, error, load, importMany };
  }

  it('imports only the new rows, in one write, and closes', async () => {
    const { component, importMany } = setup([savedRow]);
    await component.read(csv(ROW, ROW));
    expect(component.saveLabel()).toBe('Import 1 trade');
    expect(component.status()).toBe('1 trade ready to import. 1 not ticked.');
    expect(component.rowSummary(component.plan()[0])).toBe(
      'SAMPLEIN · 3 Oct 2024 · Buy · 10 at ₹529.45',
    );
    await component.import();
    expect(importMany).toHaveBeenCalledExactlyOnceWith([
      { ...input, id: expect.any(String) as string },
    ]);
    expect(component.dialog.open()).toBe(false);
  });

  it('adds IDs to saved trades when there is nothing new', async () => {
    const { component, importMany } = setup([savedRow]);
    await component.read(
      new File(
        [
          'segment,tradingsymbol,quantity,price,order_execution_time,trade_type,trade_id,order_id\n',
          `${ROW},1000001,1000000000000000001`,
        ],
        'trades.csv',
      ),
    );
    expect(component.saveLabel()).toBe('Add IDs to 1 trade');
    expect(component.status()).toBe(
      '0 trades ready to import. 1 not ticked. Order and trade IDs will be added to 1 saved trade.',
    );
    await component.import();
    expect(importMany).toHaveBeenCalledExactlyOnceWith([
      { ...input, id: 't1', trade_id: '1000001', order_id: '1000000000000000001' },
    ]);
  });

  it('asks for a portfolio, a file and something new', async () => {
    const { component, importMany } = setup([savedRow], null);
    await component.import();
    expect(component.dialog.error()).toBe('Choose a portfolio.');
    component.selectPortfolio('p1');
    await component.import();
    expect(component.dialog.error()).toBe('Choose a valid trades CSV.');
    await component.read(csv(ROW));
    await component.import();
    expect(component.dialog.error()).toBe('Tick at least one trade to import.');
    expect(importMany).not.toHaveBeenCalled();
    component.choose(component.plan()[0], true);
    await component.import();
    expect(importMany).toHaveBeenCalledOnce();
  });

  it('compares with the chosen portfolio', async () => {
    const { component } = setup([savedRow], null);
    await component.read(csv(ROW));
    expect(component.columns().map(({ key }) => key)).not.toContain('status');
    component.selectPortfolio('p1');
    expect(component.columns().map(({ key }) => key)).toContain('status');
    expect(component.plan()[0].saved).toBe(true);
    component.selectPortfolio('p2');
    expect(component.plan()[0].saved).toBe(false);
  });

  it('ticks and clears every row at once', async () => {
    const { component } = setup([savedRow]);
    await component.read(csv(ROW, ROW));
    component.chooseMany('all');
    expect(component.saveLabel()).toBe('Import 2 trades');
    component.chooseMany('none');
    expect(component.saveLabel()).toBe('Import trades');
  });

  it('says how many rows belong to other segments', async () => {
    const { component } = setup();
    await component.read(csv(ROW));
    expect(component.otherSegmentsNote()).toBe('');
    await component.read(csv(ROW, 'FO,SMPLFUT,1,1,03-10-2024,buy'));
    expect(component.otherSegmentsNote()).toBe('1 row is left out because its segment is not EQ.');
    await component.read(csv(ROW, 'FO,A,1,1,03-10-2024,buy', 'FO,B,1,1,03-10-2024,buy'));
    expect(component.otherSegmentsNote()).toBe(
      '2 rows are left out because their segment is not EQ.',
    );
  });

  it('shows why a file cannot be read', async () => {
    const { component } = setup();
    await component.read(csv('EQ,SAMPLEIN,0,1,03-10-2024,buy'));
    expect(component.fileError()).toBe('CSV row 2 needs more than zero for quantity.');
    await component.read(new File(['x'.repeat(1024 * 1024 + 1)], 'big.csv'));
    expect(component.fileError()).toBe('Choose a CSV file smaller than 1 MB.');
    await component.read(undefined);
    expect(component.fileError()).toBe('');
  });

  it('stops when the saved trades changed after the review, or cannot be checked', async () => {
    const { component, entries, error, load, importMany } = setup();
    await component.read(csv(ROW));
    load.mockImplementationOnce(() => {
      entries.set([savedRow]);
      return Promise.resolve();
    });
    await component.import();
    expect(component.dialog.error()).toContain('Your saved trades have changed.');
    component.choose(component.plan()[0], true);
    error.set('down');
    await component.import();
    expect(component.dialog.error()).toBe('Could not check your saved trades. Try again.');
    expect(importMany).not.toHaveBeenCalled();
    component.close();
    expect(component.dialog.open()).toBe(false);
  });
});
