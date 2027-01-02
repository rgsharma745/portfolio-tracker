import { TestBed } from '@angular/core/testing';
import { compactHoldings } from '../../shared/ui/compact-holdings';
import { StockCard } from './stock-card';
import type { StockRow } from './stock-rows';

const row = (over: Partial<StockRow> = {}): StockRow =>
  ({
    id: 's',
    name: 'Sample Industries',
    symbol: 'SAMPLEIN',
    companyName: 'Sample Industries',
    portfolio: 'Me',
    currency: 'INR',
    quantity: 30,
    avgPrice: 2131,
    invested: 63_930,
    price: 2390,
    priceDate: '2026-11-10',
    value: 71_700,
    valueInr: 71_700,
    pl: 7770,
    plPercent: 12.15,
    dayChange: 850,
    dayChangePercent: 1.2,
    stale: false,
    xirr: null,
    shareWarning: null,
    ...over,
  }) as StockRow;

function render(r: StockRow) {
  const fixture = TestBed.createComponent(StockCard);
  fixture.componentRef.setInput('row', r);
  fixture.detectChanges();
  const el = fixture.nativeElement as HTMLElement;
  const text = el.textContent?.replace(/\s+/g, ' ').trim() ?? '';
  return { fixture, el, text };
}

describe('StockCard', () => {
  afterEach(() => compactHoldings.set(false));

  it('shows the XIRR only when there is one', () => {
    expect(render(row()).text).not.toContain('XIRR');
    expect(render(row({ xirr: 0.1234 })).text).toContain('XIRR +12.34%');
  });

  it('shows the company under the symbol, unless it repeats it', () => {
    expect(render(row()).el.querySelector('.subtitle')?.textContent?.trim()).toBe(
      'Sample Industries',
    );
    const same = render(row({ companyName: 'SampleIN' }));
    expect(same.el.querySelector('.subtitle')).toBeNull();
  });

  it('keeps the name, value, P&L % and today’s move in a compact row', () => {
    compactHoldings.set(true);
    const { text } = render(row());
    expect(text).toBe('SAMPLEIN ₹71,700 P&L +12.15% 1 Day +₹850');
  });

  it('lays out quantity, average, P&L %, value, invested and today’s move', () => {
    const { text, el } = render(row());
    expect(text).toContain('Qty. 30');
    expect(text).toContain('Avg. ₹2,131.00');
    expect(text).toContain('+12.15%');
    expect(text).toContain('SAMPLEIN');
    expect(text).toContain('₹71,700');
    expect(text).toContain('Invested ₹63,930');
    expect(text).toContain('LTP ₹2,390.00');
    expect(text).toContain('1 Day Change +₹850 (+1.20%)');
    // Only the gain is coloured, not what the holding is worth.
    expect(el.querySelector('.value')?.className).not.toMatch(/app-(up|down)/);
  });

  it('leaves out the average and today’s move when they are unknown', () => {
    const { text, el } = render(
      row({ avgPrice: null, dayChange: null, dayChangePercent: null, pl: -10 }),
    );
    expect(text).not.toContain('Avg.');
    expect(text).not.toContain('1 Day Change');
    expect(el.querySelector('.value')?.className).not.toMatch(/app-(up|down)/);
  });

  it('opens the stock when tapped', () => {
    const { fixture, el } = render(row());
    const opened = vi.fn();
    fixture.componentInstance.open.subscribe(opened);
    el.querySelector('button')?.click();
    expect(opened).toHaveBeenCalledTimes(1);
  });
});
