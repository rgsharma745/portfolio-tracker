import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import type { StockReturn } from '../../core/calc/stock-trades';
import { PortfolioService } from '../../core/data/portfolio.service';
import { StockTradesService } from '../../core/data/stock-trades.service';
import type { ListFilter } from '../../shared/ui/list-filters';
import type { SoldStockRow } from './sold-stock-rows';
import { SoldStocksPanel } from './sold-stocks-panel';

interface PanelTestApi {
  search: { set(value: string): void };
  visible(): SoldStockRow[];
  totals(): unknown;
  listFilters(): ListFilter[];
  columns(): { key: string }[];
}

const stock = (symbol: string, over: Partial<StockReturn> = {}): StockReturn => ({
  portfolio_id: 'p1',
  symbol,
  bought: 500,
  sold: 600,
  lastTrade: '2026-01-01',
  tradeShares: 0,
  heldShares: 0,
  matches: true,
  xirr: 0.2,
  ...over,
});

function setup(stocks: StockReturn[], scope: string | null = 'p1') {
  const service = {
    loaded: signal(true),
    error: signal<string | null>(null),
    load: vi.fn(() => Promise.resolve()),
  };
  const portfolios = signal([{ id: 'p1', name: 'Me' }]);
  TestBed.configureTestingModule({
    imports: [SoldStocksPanel],
    providers: [
      { provide: StockTradesService, useValue: service },
      { provide: PortfolioService, useValue: { portfolios, scope: signal(scope) } },
    ],
  });
  const fixture = TestBed.createComponent(SoldStocksPanel);
  fixture.componentRef.setInput('stocks', stocks);
  fixture.detectChanges();
  return {
    fixture,
    service,
    el: fixture.nativeElement as HTMLElement,
    panel: fixture.componentInstance as unknown as PanelTestApi,
  };
}

describe('SoldStocksPanel', () => {
  const LOSS = stock('LOSSCO', { sold: 400, lastTrade: '2026-05-01', xirr: null });

  it('lists the latest sale first, with profit and totals', () => {
    const { panel, el } = setup([stock('GAINCO'), LOSS]);
    expect(panel.visible().map((r) => [r.symbol, r.pl])).toEqual([
      ['LOSSCO', -100],
      ['GAINCO', 100],
    ]);
    expect(panel.totals()).toEqual({ count: 2, bought: 1000, sold: 1000, pl: 0 });
    expect(el.textContent).toContain('—');
    expect(el.textContent).toContain('20.00%');
    expect(panel.columns().map(({ key }) => key)).not.toContain('portfolio');
  });

  it('searches and filters by returns', () => {
    const { panel } = setup([stock('GAINCO'), LOSS], null);
    expect(panel.columns().map(({ key }) => key)).toContain('portfolio');
    panel.search.set('gain');
    expect(panel.visible().map((r) => r.symbol)).toEqual(['GAINCO']);
    panel.search.set('');
    panel
      .listFilters()[0]
      .options({})
      .find((o) => o.value === 'losers')
      ?.apply();
    expect(panel.visible().map((r) => r.symbol)).toEqual(['LOSSCO']);
  });

  it('shows the empty and error states', () => {
    const { el, fixture, service, panel } = setup([]);
    expect(el.textContent).toContain('No fully sold stocks yet.');
    expect(panel.totals()).toBeNull();
    service.loaded.set(false);
    service.error.set('failed');
    fixture.detectChanges();
    expect(el.textContent).toContain('Could not load your trades');
  });
});
