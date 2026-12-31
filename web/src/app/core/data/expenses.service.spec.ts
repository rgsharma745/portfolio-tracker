import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { AuthService } from '../auth/auth.service';
import { ExpensesService } from './expenses.service';
import { SUPABASE } from './supabase.client';

type Failure = { code: string } | null;
interface Call {
  table: string;
  op: string;
  args: unknown[];
}

const OPS = [
  'select',
  'order',
  'range',
  'eq',
  'in',
  'single',
  'insert',
  'update',
  'upsert',
  'delete',
];
const WRITES = ['insert', 'update', 'upsert', 'delete'];

/** Records every call. `fail` picks the error of a write to a table, or of a read (`select`). */
function setup(fail: (table: string, op: string) => Failure = () => null, signedIn = false) {
  const calls: Call[] = [];
  const from = (table: string) => {
    let write = '';
    let single = false;
    const builder: Record<string, unknown> = {
      then: (resolve: (v: unknown) => void) => {
        const error = fail(table, write || 'select');
        const row = { id: `${table}-1` };
        const data = single ? row : [row];
        resolve({ data: error ? null : data, error });
      },
    };
    for (const op of OPS) {
      builder[op] = (...args: unknown[]) => {
        calls.push({ table, op, args });
        if (WRITES.includes(op)) write = op;
        if (op === 'single') single = true;
        return builder;
      };
    }
    return builder;
  };
  const isSignedIn = signal(signedIn);
  TestBed.configureTestingModule({
    providers: [
      { provide: SUPABASE, useValue: { from } },
      { provide: AuthService, useValue: { isSignedIn } },
    ],
  });
  const sent = (table: string, op: string) =>
    calls.filter((c) => c.table === table && c.op === op).map((c) => c.args);
  return { service: TestBed.inject(ExpensesService), isSignedIn, sent };
}

const ENTRY = { portfolio_id: 'p1', category_id: 'c1', spent_on: '2027-01-02', amount: 50 };
const CATEGORY = { name: 'Food', kind: 'expense', is_active: true };
const BUDGET = { portfolio_id: 'p1', from_month: '2027-01-01', amount: 500 };

describe('ExpensesService', () => {
  it('loads all four tables and clears them on sign-out', async () => {
    const { service, isSignedIn } = setup(undefined, true);
    TestBed.tick();
    await vi.waitFor(() => expect(service.loaded()).toBe(true));
    const all = () => [
      ...service.categories(),
      ...service.budgets(),
      ...service.recurring(),
      ...service.entries(),
    ];
    expect(all()).toHaveLength(4);
    isSignedIn.set(false);
    TestBed.tick();
    expect(all()).toEqual([]);
    expect(service.loaded()).toBe(false);
  });

  it.each(['expense_categories', 'expense_budgets', 'recurring_expenses', 'expense_entries'])(
    'reports an error when %s cannot be read',
    async (broken) => {
      const { service } = setup((table) => (table === broken ? { code: '500' } : null));
      await service.load();
      expect(service.error()).toBe('Could not load your expenses.');
      expect(service.loaded()).toBe(false);
    },
  );

  it('never moves an entry or a recurring item to another portfolio', async () => {
    const { service, sent } = setup();
    const item = {
      portfolio_id: 'p1',
      category_id: 'c1',
      amount: 5,
      day_of_month: 1,
      start_month: 'x',
    };
    expect(await service.saveEntry(ENTRY)).toBeNull();
    expect(await service.saveEntry(ENTRY, 'e1')).toBeNull();
    expect(await service.saveRecurring(item)).toBeNull();
    expect(await service.saveRecurring(item, 'r1')).toBeNull();
    expect(sent('expense_entries', 'insert')).toEqual([[ENTRY]]);
    expect(sent('expense_entries', 'update')[0][0]).not.toHaveProperty('portfolio_id');
    expect(sent('recurring_expenses', 'insert')).toEqual([[item]]);
    expect(sent('recurring_expenses', 'update')[0][0]).not.toHaveProperty('portfolio_id');
  });

  it('adds recurring entries in one insert and returns their ids for undo', async () => {
    const { service, sent } = setup();
    expect(await service.addEntries([ENTRY, ENTRY])).toEqual({
      error: null,
      ids: ['expense_entries-1'],
    });
    expect(sent('expense_entries', 'insert')).toHaveLength(1);
    expect(await service.removeEntries(['expense_entries-1'])).toBeNull();
    expect(sent('expense_entries', 'in')).toEqual([['id', ['expense_entries-1']]]);
  });

  it('says when a recurring item was already added', async () => {
    const { service } = setup((_, op) => (op === 'insert' ? { code: '23505' } : null));
    expect(await service.addEntries([ENTRY])).toEqual({
      error: 'Already added for this month. Refresh the page.',
      ids: [],
    });
  });

  it('saves a new category with its budget', async () => {
    const { service, sent } = setup();
    expect(await service.saveCategory(CATEGORY, [BUDGET])).toBeNull();
    expect(sent('expense_budgets', 'upsert')).toEqual([
      [
        [{ ...BUDGET, category_id: 'expense_categories-1' }],
        { onConflict: 'portfolio_id,category_id,from_month' },
      ],
    ]);
  });

  it('keeps the kind of an existing category and leaves an unchanged budget alone', async () => {
    const { service, sent } = setup();
    expect(await service.saveCategory(CATEGORY, [], 'c1')).toBeNull();
    expect(sent('expense_categories', 'update')).toEqual([[{ name: 'Food', is_active: true }]]);
    expect(sent('expense_budgets', 'upsert')).toEqual([]);
  });

  it('explains duplicate names, a failed budget and a used category', async () => {
    const duplicate = setup((_, op) => (op === 'insert' ? { code: '23505' } : null)).service;
    expect(await duplicate.saveCategory(CATEGORY, [BUDGET])).toMatch(/already exists/);
    expect(await duplicate.createCategories([CATEGORY])).toMatch(/already exists/);

    TestBed.resetTestingModule();
    const budget = setup((_, op) => (op === 'upsert' ? { code: '500' } : null)).service;
    expect(await budget.saveCategory(CATEGORY, [BUDGET])).toMatch(/not its budget/);

    TestBed.resetTestingModule();
    const used = setup((_, op) => (op === 'delete' ? { code: '23503' } : null)).service;
    expect(await used.removeCategory('c1')).toMatch(/Turn off Active/);
    expect(await used.removeRecurring('r1')).toBe('Could not save. Try again.');
  });

  it('creates and removes categories and recurring items', async () => {
    const { service, sent } = setup();
    expect(await service.createCategories([CATEGORY])).toBeNull();
    expect(await service.removeCategory('c1')).toBeNull();
    expect(await service.removeRecurring('r1')).toBeNull();
    expect(sent('expense_categories', 'delete')).toHaveLength(1);
    expect(sent('recurring_expenses', 'delete')).toHaveLength(1);
  });
});
