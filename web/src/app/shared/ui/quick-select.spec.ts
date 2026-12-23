import { TestBed } from '@angular/core/testing';
import { QuickSelect } from './quick-select';

describe('QuickSelect', () => {
  it('names the group and emits the chosen option', async () => {
    const fixture = TestBed.createComponent(QuickSelect);
    fixture.componentRef.setInput('label', 'Rows to import');
    fixture.componentRef.setInput('options', [
      { value: 'all', label: 'Select all' },
      { value: 'none', label: 'Clear all' },
    ]);
    await fixture.whenStable();
    const host = fixture.nativeElement as HTMLElement;
    expect(host.getAttribute('role')).toBe('group');
    expect(host.getAttribute('aria-label')).toBe('Rows to import');
    const picked: string[] = [];
    fixture.componentInstance.pick.subscribe((value) => picked.push(value));
    host.querySelectorAll('button')[1].click();
    expect(picked).toEqual(['none']);
  });
});
