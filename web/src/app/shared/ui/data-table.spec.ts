import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Sort } from '../format/sort';
import { BreakpointService } from '../layout/breakpoint.service';
import { CardTemplate, CellTemplate, Column, DataTable, DetailTemplate } from './data-table';

interface Row {
  id: string;
  name: string;
  value: number | null;
}

@Component({
  imports: [DataTable, CardTemplate, CellTemplate],
  template: `
    <app-data-table
      label="Things"
      [rows]="rows()"
      [columns]="columns"
      [footer]="footer()"
      [sort]="sort()"
      [rowTestId]="testId"
      (sortChange)="sort.set($event)"
    >
      <ng-template appCell="name" let-row>
        <strong class="name">{{ row.name }}</strong>
      </ng-template>
      <ng-template appCard let-row>
        <p class="card">{{ row.name }}</p>
      </ng-template>
    </app-data-table>
  `,
})
class Host {
  readonly rows = signal<Row[]>([
    { id: 'a', name: 'Alpha', value: 1500 },
    { id: 'b', name: 'Beta', value: null },
  ]);
  readonly footer = signal<Record<string, unknown> | null>({ value: 1500 });
  readonly sort = signal<Sort>({ key: 'value', order: -1 });
  readonly testId = (row: Row) => 'thing-' + row.id;
  readonly columns: Column<Row>[] = [
    { key: 'name', header: 'Name' },
    { key: 'value', header: 'Value', type: 'money' },
  ];
}

@Component({
  imports: [DataTable, DetailTemplate],
  template: `
    <app-data-table
      label="Things"
      [rows]="rows()"
      [columns]="columns"
      [hasDetail]="hasDetail"
      [detailName]="name"
      [rowClickable]="true"
      (rowOpen)="opened.push($event.id)"
    >
      <ng-template appDetail let-row>More about {{ row.name }}</ng-template>
    </app-data-table>
  `,
})
class DetailHost {
  readonly rows = signal<Row[]>([
    { id: 'a', name: 'Alpha', value: 1500 },
    { id: 'b', name: 'Beta', value: null },
  ]);
  readonly columns: Column<Row>[] = [{ key: 'name', header: 'Name' }];
  readonly opened: string[] = [];
  readonly hasDetail = (row: Row) => row.value !== null;
  readonly name = (row: Row) => row.name;
}

function render(mobile: boolean) {
  TestBed.configureTestingModule({
    imports: [Host],
    providers: [{ provide: BreakpointService, useValue: { isMobile: signal(mobile) } }],
  });
  const fixture = TestBed.createComponent(Host);
  return { fixture, el: fixture.nativeElement as HTMLElement };
}

describe('DataTable', () => {
  it('renders a labelled table with formatted cells and a totals row', async () => {
    const { fixture, el } = render(false);
    await fixture.whenStable();
    const table = el.querySelector('table');
    expect(table?.getAttribute('aria-label')).toBe('Things');
    expect(el.querySelector('tbody')?.textContent).toContain('₹1,500');
    expect(el.querySelector('tfoot')?.textContent).toContain('Total');
  });

  it.each([
    { mobile: false, tag: 'TR' },
    { mobile: true, tag: 'LI' },
  ])('puts the row test id on each $tag', async ({ mobile, tag }) => {
    const { fixture, el } = render(mobile);
    await fixture.whenStable();
    const rows = [...el.querySelectorAll('[data-testid^="thing-"]')];
    expect(rows.map((r) => r.getAttribute('data-testid'))).toEqual(['thing-a', 'thing-b']);
    expect(rows.every((r) => r.tagName === tag)).toBe(true);
  });

  it('keeps rendering when rows change', async () => {
    const { fixture, el } = render(false);
    await fixture.whenStable();
    fixture.componentInstance.rows.update((rows) => [
      ...rows,
      { id: 'c', name: 'Gamma', value: 10 },
    ]);
    fixture.componentInstance.footer.set({ value: 1510 });
    await fixture.whenStable();
    expect(el.querySelector('tbody')?.textContent).toContain('Gamma');
  });

  it('sorts from the column headers through the page', async () => {
    const { fixture, el } = render(false);
    await fixture.whenStable();
    const header = (name: string) =>
      [...el.querySelectorAll('th')].find((th) => th.textContent?.includes(name))!;
    expect(header('Value').getAttribute('aria-sort')).toBe('descending');
    expect(header('Value').getAttribute('scope')).toBe('col');
    expect(header('Name').hasAttribute('aria-sort')).toBe(false);
    expect(el.querySelector('[aria-label="Things scroll area"]')?.getAttribute('tabindex')).toBe(
      '0',
    );
    header('Value').querySelector('button')!.click();
    await fixture.whenStable();
    expect(fixture.componentInstance.sort()).toEqual({ key: 'value', order: 1 });
    expect(header('Value').getAttribute('aria-sort')).toBe('ascending');
    header('Name').querySelector('button')!.click();
    expect(fixture.componentInstance.sort()).toEqual({ key: 'name', order: 1 });
    await fixture.whenStable();
    expect(header('Value').hasAttribute('aria-sort')).toBe(false);
  });

  it('opens the details of one row across the full width without opening the row', async () => {
    TestBed.configureTestingModule({
      imports: [DetailHost],
      providers: [{ provide: BreakpointService, useValue: { isMobile: signal(false) } }],
    });
    const fixture = TestBed.createComponent(DetailHost);
    const el = fixture.nativeElement as HTMLElement;
    await fixture.whenStable();
    const buttons = el.querySelectorAll<HTMLButtonElement>('.detail-toggle');
    expect(buttons).toHaveLength(1);
    const [button] = buttons;
    expect(button.getAttribute('aria-label')).toBe('Details for Alpha');
    expect(button.getAttribute('aria-expanded')).toBe('false');
    expect(el.textContent).not.toContain('More about Alpha');

    button.click();
    await fixture.whenStable();
    const panel = el.querySelector('.detail-cell');
    expect(panel?.textContent).toContain('More about Alpha');
    expect(panel?.getAttribute('colspan')).toBe('2');
    expect(button.getAttribute('aria-expanded')).toBe('true');
    expect(button.getAttribute('aria-controls')).toBe(panel?.id);
    expect(fixture.componentInstance.opened).toEqual([]);

    button.click();
    await fixture.whenStable();
    expect(el.querySelector('.detail-cell')).toBeNull();

    // With nothing to show, the column goes away too.
    fixture.componentInstance.rows.set([{ id: 'b', name: 'Beta', value: null }]);
    await fixture.whenStable();
    expect(el.querySelectorAll('th')).toHaveLength(1);
  });

  it('renders cards on mobile', async () => {
    const { fixture, el } = render(true);
    await fixture.whenStable();
    expect(el.querySelectorAll('.card')).toHaveLength(2);
    expect(el.querySelector('ul')?.getAttribute('aria-label')).toBe('Things');
  });
});
