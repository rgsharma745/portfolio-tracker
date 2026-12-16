import { TestBed } from '@angular/core/testing';
import { MobileFilters, mobileFilter } from './mobile-filters';

describe('MobileFilters', () => {
  function setup() {
    const fixture = TestBed.createComponent(MobileFilters);
    const root = fixture.nativeElement as HTMLElement;
    const saved: string[] = [];
    const markets = ['All', 'India', 'US'];
    const options = (labels: string[]) => labels.map((value) => ({ value, label: value }));
    const set = (value: string) => saved.push(value);
    fixture.componentRef.setInput('filters', [
      mobileFilter('Market', options(markets), 'India', set),
      mobileFilter(
        'Stock',
        (draft) =>
          options(draft['Market'] === 'US' ? ['All', 'US sample'] : ['All', 'India sample']),
        'India sample',
        set,
      ),
    ]);
    fixture.componentRef.setInput('count', 1);
    fixture.componentRef.setInput('noun', 'stock');
    fixture.componentRef.setInput('defaultKey', 'value');
    fixture.componentRef.setInput('sort', { key: 'name', order: 1 });
    fixture.componentRef.setInput('sortOptions', [
      { value: 'name', label: 'Name' },
      { value: 'value', label: 'Value' },
    ]);
    fixture.detectChanges();
    const sheet = root.querySelector('dialog')!;
    sheet.showModal = () => sheet.setAttribute('open', '');
    sheet.close = () => sheet.removeAttribute('open');
    const click = (selector: string) => {
      root.querySelector<HTMLElement>(selector)!.click();
      fixture.detectChanges();
    };
    click('.bar button');
    return { root, saved, click, sort: fixture.componentInstance.sort };
  }
  it('keeps draft changes local and clears invalid dependent choices on apply', () => {
    const { root, saved, click } = setup();
    expect(root.querySelector('.summary')?.textContent).toContain('1 stock');
    click('label:last-child input');
    click('.groups button:last-child');
    expect(root.querySelector('.choices')?.textContent).toContain('US sample');
    expect(saved).toEqual([]);
    click('.apply');
    expect(saved).toEqual(['US', 'All']);
  });
  it('removes chips independently and restores the applied choices on cancel', () => {
    const { root, click, sort, saved } = setup();
    const chips = () =>
      Array.from(root.querySelectorAll('.selections button'), (b) => b.textContent?.trim());
    expect(chips()).toEqual(['Name', 'India', 'India sample']);
    click('.selections button:first-child');
    expect(chips()).toEqual(['India', 'India sample']);
    click('.selections button:last-child');
    expect(chips()).toEqual(['India']);
    click('header button');
    click('.bar button');
    expect(chips()).toEqual(['Name', 'India', 'India sample']);
    click('.selections button:last-child');
    click('.apply');
    expect(saved).toEqual(['All']);
    expect(sort()).toEqual({ key: 'name', order: 1 });
  });
  it('discards a pending reset on close and resets both filters and sort when applied', () => {
    const { click, saved, sort } = setup();
    click('footer button');
    click('header button');
    click('.bar button');
    click('.apply');
    expect(saved).toEqual([]);
    expect(sort()).toEqual({ key: 'name', order: 1 });
    click('.bar button');
    click('footer button');
    click('.apply');
    expect(saved).toEqual(['All', 'All']);
    expect(sort()).toEqual({ key: 'value', order: -1 });
  });
});
