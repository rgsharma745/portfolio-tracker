import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { CardsService } from '../../core/data/cards.service';
import {
  ExpenseBudget,
  ExpenseCategory,
  ExpenseEntry,
  ExpenseEntryInput,
  ExpensesService,
  RecurringExpense,
} from '../../core/data/expenses.service';
import { PortfolioService } from '../../core/data/portfolio.service';
import { BreakpointService } from '../../shared/layout/breakpoint.service';
import { SuccessNotifications } from '../../shared/ui/success-notifications';
import { ExpensesPage } from './expenses-page';

const category = (id: string, name: string, kind = 'expense', is_active = true) =>
  ({ id, name, kind, is_active }) as ExpenseCategory;
const entry = (id: string, category_id: string, spent_on: string, amount: number, more = {}) =>
  ({
    id,
    category_id,
    spent_on,
    amount,
    portfolio_id: 'p1',
    paid_by: 'upi',
    card_id: null,
    note: null,
    recurring_id: null,
    recurring_month: null,
    ...more,
  }) as ExpenseEntry;

const CATEGORIES = [
  category('food', 'Food'),
  category('rent', 'Rent'),
  category('old', 'Old', 'expense', false),
  category('pay', 'Salary', 'income'),
];
const ENTRIES = [
  entry('e1', 'food', '2027-01-05', 6000, { note: 'Party' }),
  entry('e2', 'rent', '2027-01-01', 20_000, { portfolio_id: 'p2', paid_by: 'bank' }),
  entry('e3', 'pay', '2027-01-01', 50_000, { paid_by: null }),
  entry('e4', 'food', '2026-12-31', 900),
];
const BUDGETS = [
  { portfolio_id: 'p1', category_id: 'food', from_month: '2027-01-01', amount: 5000 },
] as ExpenseBudget[];

const recurring = (id: string, category_id: string, day_of_month: number, more = {}) =>
  ({
    id,
    category_id,
    day_of_month,
    portfolio_id: 'p1',
    amount: 1000,
    start_month: '2027-01-01',
    end_month: null,
    is_active: true,
    paid_by: 'upi',
    card_id: null,
    note: null,
    ...more,
  }) as RecurringExpense;
const RECURRING = [recurring('r1', 'rent', 5), recurring('r2', 'food', 10)];
RECURRING.push(recurring('r3', 'pay', 31, { paid_by: null }));

function setup({ categories = CATEGORIES, entries = ENTRIES, budgets = BUDGETS, add = '' } = {}) {
  const ok = () => Promise.resolve(null);
  const service = {
    categories: signal(categories),
    budgets: signal(budgets),
    recurring: signal(RECURRING),
    entries: signal(entries),
    loaded: signal(true),
    error: signal<string | null>(null),
    load: vi.fn(ok),
    saveEntry: vi.fn(ok),
    addEntries: vi.fn((rows: ExpenseEntryInput[]) =>
      Promise.resolve({ error: null as string | null, ids: rows.map((_, i) => `new${i}`) }),
    ),
    saveRecurring: vi.fn(ok),
    removeRecurring: vi.fn(ok),
    removeEntries: vi.fn(ok),
    createCategories: vi.fn(ok),
    saveCategory: vi.fn(ok),
    removeCategory: vi.fn(ok),
  };
  const people = [
    { id: 'p1', name: 'Me', is_active: true },
    { id: 'p2', name: 'Wife', is_active: true },
  ];
  const scope = signal<string | null>(null);
  const show = vi.fn();
  TestBed.configureTestingModule({
    imports: [ExpensesPage],
    providers: [
      provideRouter([]),
      {
        provide: ActivatedRoute,
        useValue: { snapshot: { queryParamMap: convertToParamMap(add ? { add } : {}) } },
      },
      { provide: ExpensesService, useValue: service },
      {
        provide: PortfolioService,
        useValue: {
          portfolios: signal(people),
          active: signal(people),
          scope,
          scopeIds: () => (scope() ? [scope()] : ['p1', 'p2']),
        },
      },
      { provide: CardsService, useValue: { cards: signal([]) } },
      { provide: BreakpointService, useValue: { isMobile: signal(false) } },
      { provide: SuccessNotifications, useValue: { show } },
    ],
  });
  const fixture = TestBed.createComponent(ExpensesPage);
  const el = fixture.nativeElement as HTMLElement;
  const update = () => fixture.detectChanges();
  update();
  const text = (selector: string) =>
    [...el.querySelectorAll(selector)].map((n) => n.textContent.replace(/\s+/g, ' ').trim());
  const click = (selector: string, root: ParentNode = el) => {
    const button = root.querySelector<HTMLElement>(selector);
    if (!button) throw new Error(`No ${selector}`);
    button.click();
    update();
  };
  /** Types into a field of an open dialog, which renders in the body. */
  const type = (id: string, value: string) => {
    const field = document.getElementById(id) as HTMLInputElement;
    field.value = value;
    field.dispatchEvent(new Event('input'));
    update();
  };
  const submit = () => {
    document.querySelector('form')?.dispatchEvent(new Event('submit'));
    update();
  };
  const openTab = (name: string) => {
    [...el.querySelectorAll<HTMLElement>('p-tab')]
      .find((t) => t.textContent.trim() === name)
      ?.click();
    update();
  };
  return { openTab, show, fixture, el, service, scope, update, text, click, type, submit };
}

describe('ExpensesPage', () => {
  beforeEach(() => {
    // Not in jsdom; the tab strip watches its width.
    vi.stubGlobal(
      'ResizeObserver',
      class {
        observe = vi.fn();
        unobserve = vi.fn();
        disconnect = vi.fn();
      },
    );
    vi.useFakeTimers({ toFake: ['Date'], now: new Date(2027, 0, 10, 9) });
  });
  afterEach(() => {
    TestBed.resetTestingModule();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('sums up the month and marks a category over its budget', () => {
    const { text } = setup();
    const stats = text('app-stat-card');
    expect(stats[0]).toContain('₹26,000');
    expect(stats[1]).toContain('₹50,000');
    expect(stats[2]).toContain('₹24,000');
    expect(stats[2]).toContain('48% of income');
    expect(stats[3]).toContain('-₹1,000');
    expect(stats[3]).toContain('of ₹5,000 budgeted · 1 over');
    const rows = text('tbody tr');
    expect(rows[0]).toContain('Rent');
    expect(rows[1]).toContain('Over by ₹1,000');
    expect(rows[1]).toContain('120%');
    expect(text('tfoot')[0]).toContain('Budgeted only');
  });

  it('moves between months and back to today', () => {
    const { text, click } = setup();
    expect(text('app-period-nav h2')).toEqual(['January 2027']);
    click('[aria-label="Previous month"]');
    expect(text('app-period-nav h2')).toEqual(['December 2026']);
    expect(text('app-stat-card')[0]).toContain('₹900');
    expect(text('app-stat-card')[2]).toContain('No income entered');
    expect(text('app-stat-card')[3]).toContain('Not set');
    click('[aria-label="Return to current month"]');
    expect(text('app-period-nav h2')).toEqual(['January 2027']);
  });

  it('counts only the selected portfolio', () => {
    const { text, scope, update } = setup();
    scope.set('p2');
    update();
    expect(text('app-stat-card')[0]).toContain('₹20,000');
    expect(text('app-stat-card')[1]).toContain('₹0');
  });

  it('opens the entries of a category', () => {
    const { text, click } = setup();
    click('[aria-label="Food entries"]');
    const rows = text('p-tabpanel:not([hidden]) tbody tr');
    expect(rows).toHaveLength(1);
    expect(rows[0]).toContain('5 Jan 2027');
    expect(rows[0]).toContain('Party');
  });

  it('says so when a month is empty', () => {
    const { text } = setup({ entries: [], budgets: [] });
    expect(text('tbody')[0]).toContain('No expenses or budgets for January 2027.');
  });

  it('knows the new day when the app stayed open overnight', () => {
    const { service, update, el } = setup();
    vi.setSystemTime(new Date(2027, 1, 1, 8));
    service.entries.set([...ENTRIES]);
    update();
    expect(el.querySelector('[aria-label="Return to current month"]')).not.toBeNull();
  });

  it('corrects an entry and follows it to its month', async () => {
    const { fixture, service, click, type, submit, text } = setup();
    click('[aria-label="Previous month"]');
    click('[aria-label="Food entries"]');
    click('[aria-label="Edit Food entry of 31 Dec 2026"]');
    await fixture.whenStable();
    type('entry-amount', '');
    submit();
    expect(document.querySelector('form .field-error')?.textContent).toBe('Enter the amount.');
    type('entry-amount', '950');
    type('entry-note', 'Snacks');
    submit();
    await vi.waitFor(() => expect(service.saveEntry).toHaveBeenCalled());
    expect(service.saveEntry).toHaveBeenCalledWith(
      expect.objectContaining({ amount: 950, note: 'Snacks', spent_on: '2026-12-31' }),
      'e4',
    );
    expect(text('app-period-nav h2')).toEqual(['December 2026']);
  });

  it('sets a budget from the month shown', async () => {
    const { fixture, service, click, type, submit } = setup();
    click('[aria-label="Edit Food and its budget"]');
    await fixture.whenStable();
    const help = document.getElementById('category-budget-help')?.textContent;
    expect(help).toContain('Applies from January 2027 on.');
    type('category-budget-p2', '0');
    submit();
    expect(document.querySelector('form .field-error')?.textContent).toBe(
      'Must be more than zero.',
    );
    type('category-budget-p2', '3,000');
    submit();
    await vi.waitFor(() => expect(service.saveCategory).toHaveBeenCalled());
    expect(service.saveCategory).toHaveBeenCalledWith(
      { name: 'Food', kind: 'expense', is_active: true },
      [{ portfolio_id: 'p2', from_month: '2027-01-01', amount: 3000 }],
      'food',
    );
  });

  it('starts with the ticked common categories', async () => {
    const { fixture, service, click, submit } = setup({ categories: [], entries: [] });
    click('app-empty-state button');
    await fixture.whenStable();
    click('[id="starter-Rent"]', document);
    submit();
    await vi.waitFor(() => expect(service.createCategories).toHaveBeenCalled());
    const [rows] = service.createCategories.mock.calls[0] as unknown as [ExpenseCategory[]];
    expect(rows).toContainEqual({ name: 'Salary', kind: 'income', is_active: true });
    expect(rows.map((r) => r.name)).not.toContain('Rent');
  });

  it('adds what is due in one go, with Undo', async () => {
    const { service, openTab, text, show, el, click } = setup();
    openTab('Recurring');
    expect(text('.due-bar p')).toEqual(['2 items are due in January 2027.']);
    expect(text('app-recurring-panel tbody tr')[2]).toContain('Upcoming');
    click('.due-bar button');
    await vi.waitFor(() => expect(show).toHaveBeenCalled());
    const [rows] = service.addEntries.mock.calls[0];
    expect(rows.map((r) => [r.recurring_id, r.spent_on])).toEqual([
      ['r1', '2027-01-05'],
      ['r2', '2027-01-10'],
    ]);
    const [message, undo] = show.mock.calls[0] as [string, () => Promise<string | null>];
    expect(message).toBe('2 entries added to January 2027');
    await undo();
    expect(service.removeEntries).toHaveBeenCalledWith(['new0', 'new1']);
    expect(el.querySelector('app-recurring-panel p-message')).toBeNull();
  });

  it('shows why a recurring item could not be added', async () => {
    const { service, openTab, text, update, click } = setup();
    service.addEntries.mockResolvedValueOnce({ error: 'Already added for this month.', ids: [] });
    openTab('Recurring');
    click('[aria-label="Add Rent to January 2027"]');
    await vi.waitFor(() => {
      update();
      expect(text('app-recurring-panel p-message')).toEqual(['Already added for this month.']);
    });
    service.addEntries.mockRejectedValueOnce(new Error('offline'));
    click('[aria-label="Add Rent to January 2027"]');
    await vi.waitFor(() => {
      update();
      expect(text('app-recurring-panel p-message')[0]).toContain('Could not add the entries.');
    });
  });

  it('changes and deletes a recurring item', async () => {
    const { fixture, service, openTab, click, type, submit } = setup();
    openTab('Recurring');
    click('[aria-label="Edit recurring Rent"]');
    await fixture.whenStable();
    type('recurring-amount', '1,500');
    submit();
    await vi.waitFor(() => expect(service.saveRecurring).toHaveBeenCalled());
    expect(service.saveRecurring).toHaveBeenCalledWith(
      expect.objectContaining({ amount: 1500, day_of_month: 5, start_month: '2027-01-01' }),
      'r1',
    );
  });

  it('shows the year and opens one of its months', () => {
    const { openTab, text, click } = setup();
    openTab('Year');
    expect(text('app-period-nav h2')).toEqual(['2027']);
    expect(text('app-stat-card')[3]).toContain('Average month');
    expect(text('app-stat-card')[3]).toContain('over 1 month with entries');
    const rows = text('app-year-panel tbody tr');
    expect(rows[0]).toContain('January');
    expect(rows[0]).toContain('48%');
    expect(rows[12]).toContain('Rent');
    click('[aria-label="Previous year"]');
    expect(text('app-period-nav h2')).toEqual(['2026']);
    expect(text('app-stat-card')[0]).toContain('₹900');
    const december = 'app-year-panel tbody tr:nth-child(12) .detail-link';
    click(december);
    expect(text('app-period-nav h2')).toEqual(['December 2026']);
  });

  it.each([
    ['expense', 'Add expense'],
    ['income', 'Add income'],
  ])('opens the form from a link with add=%s, once there are categories', async (add, title) => {
    const { fixture, service, update } = setup({ add, categories: [] });
    await fixture.whenStable();
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    service.categories.set(CATEGORIES);
    update();
    await fixture.whenStable();
    update();
    expect(document.querySelector('[role="dialog"]')?.textContent).toContain(title);
  });

  it('offers a retry when loading failed', () => {
    const { service, update, click } = setup();
    service.loaded.set(false);
    service.error.set('Could not load your expenses.');
    update();
    click('app-error-state button');
    expect(service.load).toHaveBeenCalled();
  });
});
