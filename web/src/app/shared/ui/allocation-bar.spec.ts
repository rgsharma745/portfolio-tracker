import { TestBed } from '@angular/core/testing';
import { AllocationBar, type AllocationSlice } from './allocation-bar';

describe('AllocationBar', () => {
  const parts: AllocationSlice[] = [
    { key: 'mf', label: 'Mutual Funds', value: 60000, share: 60 },
    { key: 'stocks', label: 'Stocks', value: 40000, share: 40 },
  ];

  it('renders bar blocks, legend items, and accessible summary', () => {
    TestBed.configureTestingModule({ imports: [AllocationBar] });
    const fixture = TestBed.createComponent(AllocationBar);
    fixture.componentRef.setInput('parts', parts);
    fixture.componentRef.setInput('order', ['mf', 'stocks']);
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    const bar = el.querySelector('.bar');
    expect(bar?.getAttribute('aria-label')).toContain('Mutual Funds');
    expect(el.querySelectorAll('.block')).toHaveLength(2);
    expect(el.querySelectorAll('.legend li')).toHaveLength(2);
    expect(el.textContent).toContain('60%');
  });
});
