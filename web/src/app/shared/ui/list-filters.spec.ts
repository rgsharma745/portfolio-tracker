import { TestBed } from '@angular/core/testing';
import { ListFilters, listFilter, multiFilter } from './list-filters';

describe('ListFilters', () => {
  function setup() {
    const fixture = TestBed.createComponent(ListFilters);
    const root = fixture.nativeElement as HTMLElement;
    const saved: string[] = [];
    const markets = ['All', 'India', 'US'];
    const options = (labels: string[]) => labels.map((value) => ({ value, label: value }));
    const set = (value: string) => saved.push(value);
    fixture.componentRef.setInput('filters', [
      listFilter('Market', options(markets), 'India', set),
      listFilter(
        'Stock',
        (draft) =>
          options(draft['Market'] === 'US' ? ['All', 'US sample'] : ['All', 'India sample']),
        'India sample',
        set,
      ),
    ]);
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
    expect(root.querySelector('.bar')?.children).toHaveLength(2);
    expect(root.querySelectorAll('.bar > button')).toHaveLength(2);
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
  it('clears applied and pending choices and closes without a second tap', () => {
    const { root, click, saved, sort } = setup();
    click('label:last-child input');
    click('footer button');
    expect(root.querySelector('dialog')?.open).toBe(false);
    expect(saved).toEqual(['All', 'All']);
    expect(sort()).toEqual({ key: 'value', order: -1 });
  });

  function setupMulti(picked: string[] = []) {
    const fixture = TestBed.createComponent(ListFilters);
    const root = fixture.nativeElement as HTMLElement;
    const select = vi.fn();
    const labels = ['All types', 'Stocks', 'RSU', 'ESPP'];
    fixture.componentRef.setInput('filters', [
      multiFilter(
        'Type',
        labels.map((value) => ({ value, label: value })),
        picked,
        select,
      ),
    ]);
    fixture.detectChanges();
    const sheet = root.querySelector('dialog')!;
    sheet.showModal = () => sheet.setAttribute('open', '');
    sheet.close = () => sheet.removeAttribute('open');
    const click = (element: HTMLElement | null) => {
      element!.click();
      fixture.detectChanges();
    };
    const boxes = () => [...root.querySelectorAll<HTMLInputElement>('.choices input')];
    const box = (label: string) => boxes()[labels.indexOf(label)];
    const ticked = () => labels.filter((label) => box(label).checked);
    const chips = () => [...root.querySelectorAll<HTMLElement>('.selections button')];
    click(root.querySelector('.bar button'));
    const apply = () => click(root.querySelector('.apply'));
    return { root, select, click, box, ticked, chips, apply };
  }
  it('takes several choices, in the order of the list', () => {
    const { root, select, click, box, ticked, chips, apply } = setupMulti();
    expect(root.querySelector('.choices')?.getAttribute('role')).toBe('group');
    expect(ticked()).toEqual(['All types']);
    // It cannot be unticked on its own
    click(box('All types'));
    expect(ticked()).toEqual(['All types']);
    click(box('ESPP'));
    click(box('Stocks'));
    expect(ticked()).toEqual(['Stocks', 'ESPP']);
    expect(chips()).toHaveLength(2);
    expect(select).not.toHaveBeenCalled();
    apply();
    expect(select).toHaveBeenCalledWith(['Stocks', 'ESPP']);
  });
  it('drops one choice by its chip, and all of them with the first choice', () => {
    const { root, click, box, ticked, chips } = setupMulti(['Stocks', 'RSU']);
    expect(root.querySelector('.badge')?.textContent).toBe('1');
    click(chips()[0]);
    expect(ticked()).toEqual(['RSU']);
    click(box('RSU'));
    expect(ticked()).toEqual(['All types']);
    click(box('ESPP'));
    click(box('All types'));
    expect(ticked()).toEqual(['All types']);
    expect(chips()).toHaveLength(0);
  });
  it('treats every choice ticked as no filter, and clears', () => {
    const all = setupMulti(['Stocks', 'RSU']);
    all.click(all.box('ESPP'));
    all.apply();
    expect(all.select).toHaveBeenCalledWith([]);
    const cleared = setupMulti(['RSU']);
    cleared.click(cleared.root.querySelector('footer button'));
    expect(cleared.select).toHaveBeenCalledWith([]);
  });
});
