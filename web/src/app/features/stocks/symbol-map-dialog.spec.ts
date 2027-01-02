import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { HoldingsService } from '../../core/data/holdings.service';
import { StockTradesService } from '../../core/data/stock-trades.service';
import { SymbolMapDialog } from './symbol-map-dialog';

interface DialogTestApi {
  showList(): void;
  listOpen(): boolean;
  add(): void;
  edit(row: unknown): void;
  save(): void;
  remove(): void;
  tradeSymbols(): string[];
  heldSymbols(): string[];
  dialog: { open(): boolean; error(): string | null; set(key: string, value: string): void };
}

function setup() {
  const service = {
    entries: signal([{ symbol: 'OLDCO' }, { symbol: 'OLDCO' }, { symbol: 'HELDCO' }]),
    mappings: signal([{ id: 'm1', trade_symbol: 'AAA', holding_symbol: 'BBB' }]),
    saveMapping: vi.fn(() => Promise.resolve<string | null>(null)),
    removeMapping: vi.fn(() => Promise.resolve<string | null>(null)),
  };
  const stocks = signal([
    { market: 'IN', symbol: 'HELDCO' },
    { market: 'US', symbol: 'USONLY' },
  ]);
  TestBed.configureTestingModule({
    imports: [SymbolMapDialog],
    providers: [
      { provide: StockTradesService, useValue: service },
      { provide: HoldingsService, useValue: { stocks } },
    ],
  });
  const fixture = TestBed.createComponent(SymbolMapDialog);
  fixture.detectChanges();
  return { service, api: fixture.componentInstance as unknown as DialogTestApi };
}

describe('SymbolMapDialog', () => {
  it('suggests traded symbols that are not held, and held Indian ones', () => {
    const { api } = setup();
    expect(api.tradeSymbols()).toEqual(['OLDCO']);
    expect(api.heldSymbols()).toEqual(['HELDCO']);
  });

  it('adds a mapping, with the form in place of the list', async () => {
    const { api, service } = setup();
    api.showList();
    expect(api.listOpen()).toBe(true);
    api.add();
    expect(api.listOpen()).toBe(false);
    api.dialog.set('tradeSymbol', 'oldco');
    api.dialog.set('holdingSymbol', 'HELDCO');
    api.save();
    await vi.waitFor(() => expect(api.listOpen()).toBe(true));
    expect(service.saveMapping).toHaveBeenCalledWith(
      { trade_symbol: 'OLDCO', holding_symbol: 'HELDCO' },
      undefined,
    );
  });

  it('edits and deletes, and keeps the form open when a save fails', async () => {
    const { api, service } = setup();
    service.saveMapping.mockResolvedValueOnce('Could not save. Try again.');
    api.edit(service.mappings()[0]);
    api.save();
    await vi.waitFor(() => expect(api.dialog.error()).toBe('Could not save. Try again.'));
    expect(service.saveMapping).toHaveBeenCalledWith(expect.anything(), 'm1');
    api.remove();
    await vi.waitFor(() => expect(api.dialog.open()).toBe(false));
    expect(service.removeMapping).toHaveBeenCalledWith('m1');
  });
});
