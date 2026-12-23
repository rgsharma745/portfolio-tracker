import { TestBed } from '@angular/core/testing';
import { ChartPoint, LineChart } from './line-chart';

describe('LineChart', () => {
  const render = (points: ChartPoint[]) => {
    const fixture = TestBed.createComponent(LineChart);
    fixture.componentRef.setInput('points', points);
    fixture.componentRef.setInput('label', 'Mutual Funds');
    fixture.detectChanges();
    const host = fixture.nativeElement as HTMLElement;
    return {
      key: Array.from(host.querySelectorAll('.key span'), (el) => el.textContent),
      name: host.querySelector('canvas')?.getAttribute('aria-label'),
    };
  };

  it('shows a key and names the latest invested amount when the points carry one', () => {
    const { key, name } = render([
      { date: '2026-11-01', value: 100, invested: null },
      { date: '2026-11-02', value: 120, invested: 90 },
    ]);
    expect(key).toEqual(['Value', 'Invested']);
    expect(name).toContain('(₹120), invested ₹90');
  });

  it('stays a single unlabelled line without invested amounts', () => {
    const { key, name } = render([
      { date: '2026-11-01', value: 100, invested: null },
      { date: '2026-11-02', value: 120 },
    ]);
    expect(key).toEqual([]);
    expect(name).not.toContain('invested');
  });
});
