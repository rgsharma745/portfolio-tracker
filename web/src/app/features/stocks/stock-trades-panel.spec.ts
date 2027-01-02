import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { HoldingsService } from '../../core/data/holdings.service';
import { PortfolioService } from '../../core/data/portfolio.service';
import {
  StockTrade,
  StockTradeInput,
  StockTradesService,
} from '../../core/data/stock-trades.service';
import type { ListFilter } from '../../shared/ui/list-filters';
import type { StockTradeRow } from './stock-trade-rows';
import { StockTradesPanel } from './stock-trades-panel';

interface PanelTestApi {
  search: { set(value: string): void };
  visible(): StockTradeRow[];
  totals(): { count: number; bought: number; sold: number } | null;
  listFilters(): ListFilter[];
  columns(): { key: string }[];
  knownSymbols(): string[];
  add(): void;
  edit(row: StockTradeRow): void;
  save(): void;
  remove(): void;
  dialog: {
    open(): boolean;
    form(): { portfolioId: string; symbol: string };
    set(key: string, value: string): void;
  };
}

const trade = (id: string, over: Partial<StockTrade> = {}): StockTrade => ({
  id,
  owner_id: 'o1',
  portfolio_id: 'p1',
  symbol: 'SAMPLEIN',
  entry_date: '2025-05-01',
  side: 'buy',
  quantity: 10,
  price: 100,
  instrument_id: null,
  trade_id: null,
  order_id: null,
  external_trade_type: null,
  created_at: '',
  updated_at: '',
  ...over,
});
const TRADES = [
  trade('a'),
  trade('b', { entry_date: '2026-03-31', side: 'sell', quantity: 4, price: 150.1234 }),
  trade('c', { entry_date: '2026-04-01', symbol: 'SMPL' }),
  trade('d', { portfolio_id: 'p2', symbol: 'OTHER' }),
];

function setup(scope: string | null = 'p1') {
  const service = {
    entries: signal(TRADES),
    mappings: signal([]),
    symbolMap: signal<ReadonlyMap<string, string>>(new Map()),
    loaded: signal(true),
    error: signal<string | null>(null),
    load: vi.fn(() => Promise.resolve()),
    save: vi.fn((row: StockTradeInput, id?: string) =>
      Promise.resolve<string | null>(row.symbol || id ? null : 'empty'),
    ),
    remove: vi.fn((id: string) => Promise.resolve<string | null>(id ? null : 'empty')),
  };
  const all = [
    { id: 'p1', name: 'Me', is_active: true },
    { id: 'p2', name: 'Family', is_active: true },
  ];
  TestBed.configureTestingModule({
    imports: [StockTradesPanel],
    providers: [
      { provide: StockTradesService, useValue: service },
      {
        provide: HoldingsService,
        useValue: {
          stocks: signal([
            { market: 'IN', symbol: 'HELD' },
            { market: 'US', symbol: 'USONLY' },
          ]),
        },
      },
      {
        provide: PortfolioService,
        useValue: {
          active: signal(all),
          portfolios: signal(all),
          scope: signal(scope),
          scopeIds: signal(scope ? [scope] : ['p1', 'p2']),
        },
      },
    ],
  });
  const fixture = TestBed.createComponent(StockTradesPanel);
  fixture.detectChanges();
  return {
    fixture,
    service,
    el: fixture.nativeElement as HTMLElement,
    panel: fixture.componentInstance as unknown as PanelTestApi,
  };
}

const ids = (panel: PanelTestApi) => panel.visible().map(({ id }) => id);

describe('StockTradesPanel', () => {
  it('lists the trades in scope, newest first, with their totals', () => {
    const { panel } = setup();
    expect(ids(panel)).toEqual(['c', 'b', 'a']);
    expect(panel.totals()).toEqual({ count: 3, bought: 2000, sold: 600.4936 });
    expect(panel.columns().map(({ key }) => key)).not.toContain('portfolio');
  });

  it('lists a renamed stock under its current symbol, and finds it by either', () => {
    const { panel, service, fixture, el } = setup();
    service.entries.set([
      trade('new', { symbol: 'NEWCO', instrument_id: 'i1', entry_date: '2026-04-01' }),
      trade('old', { symbol: 'OLDCO', instrument_id: 'i1' }),
    ]);
    fixture.detectChanges();
    expect(panel.visible().map((r) => [r.symbol, r.tradedAs])).toEqual([
      ['NEWCO', null],
      ['NEWCO', 'OLDCO'],
    ]);
    expect(el.textContent).toContain('Traded as OLDCO');
    panel.search.set('oldco');
    expect(ids(panel)).toEqual(['old']);
    panel.search.set('newco');
    expect(ids(panel)).toEqual(['new', 'old']);
    panel.edit(panel.visible()[1]);
    expect(panel.dialog.form().symbol).toBe('OLDCO');
  });

  it('lists a mapped trade under the holding symbol', () => {
    const { panel, service } = setup();
    service.symbolMap.set(new Map([['SMPL', 'HELD']]));
    expect(panel.visible()[0]).toMatchObject({ id: 'c', symbol: 'HELD', tradedAs: 'SMPL' });
  });

  it('shows the portfolio under All', () => {
    const { panel } = setup(null);
    expect(panel.visible()).toHaveLength(4);
    expect(panel.columns().map(({ key }) => key)).toContain('portfolio');
  });

  it('searches and filters, and adds up only the rows shown', () => {
    const { panel } = setup();
    const pick = (label: string, value: string | number) =>
      panel
        .listFilters()
        .find((f) => f.label === label)
        ?.options({})
        .find((o) => o.value === value)
        ?.apply();
    pick('Financial year', 2025);
    expect(ids(panel)).toEqual(['b', 'a']);
    pick('Side', 'sell');
    expect(ids(panel)).toEqual(['b']);
    expect(panel.totals()).toMatchObject({ count: 1, bought: 0 });
    pick('Side', '');
    pick('Financial year', 'all');
    pick('Stock', 'SMPL');
    expect(ids(panel)).toEqual(['c']);
    pick('Stock', '');
    panel.search.set('samp');
    expect(ids(panel)).toEqual(['b', 'a']);
    panel.search.set('nothing');
    expect(panel.totals()).toBeNull();
  });

  it('adds, edits and deletes a trade', async () => {
    const { panel, service } = setup();
    panel.add();
    expect(panel.dialog.form().portfolioId).toBe('p1');
    panel.dialog.set('symbol', 'smpl');
    panel.dialog.set('quantity', '5');
    panel.dialog.set('price', '0');
    panel.save();
    await vi.waitFor(() => expect(panel.dialog.open()).toBe(false));
    expect(service.save.mock.calls[0]).toEqual([
      expect.objectContaining({ symbol: 'SMPL', quantity: 5, price: 0, side: 'buy' }),
      undefined,
    ]);

    panel.edit(panel.visible()[0]);
    expect(panel.dialog.form().symbol).toBe('SMPL');
    panel.save();
    await vi.waitFor(() => expect(panel.dialog.open()).toBe(false));
    expect(service.save.mock.calls[1][1]).toBe('c');

    panel.edit(panel.visible()[1]);
    panel.remove();
    await vi.waitFor(() => expect(service.remove).toHaveBeenCalledExactlyOnceWith('b'));
  });

  it('suggests Indian symbols that are held or traded', () => {
    expect(setup().panel.knownSymbols()).toEqual(['HELD', 'OTHER', 'SAMPLEIN', 'SMPL']);
  });

  it('shows its own error with a retry when the trades cannot load', () => {
    const { fixture, el, service } = setup();
    service.loaded.set(false);
    service.error.set('Could not load your stock trades.');
    fixture.detectChanges();
    expect(el.textContent).toContain('Could not load your trades');
    [...el.querySelectorAll('button')]
      .find(
        (button) =>
          button.textContent?.includes('Try again') || button.textContent?.includes('Retry'),
      )
      ?.click();
    expect(service.load).toHaveBeenCalledOnce();
  });
});
