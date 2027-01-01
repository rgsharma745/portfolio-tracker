import {
  ExpenseBudget,
  ExpenseCategory,
  ExpenseEntry,
  RecurringExpense,
} from '../../core/data/expenses.service';
import {
  amountError,
  categoryFormFrom,
  emptyCategoryForm,
  emptyEntryForm,
  emptyRecurringForm,
  entryFormFrom,
  paidByColumns,
  paidByLabel,
  paidByOptions,
  paidByValue,
  recurringFormFrom,
  validateCategoryForm,
  validateEntryForm,
  validateRecurringForm,
} from './expense-forms';
import { entryFromRecurring, entryRows, recurringRows } from './expense-rows';

const TODAY = '2027-01-10';
const NAMES = new Map([['c1', 'Sample Card']]);

describe('paid by', () => {
  it.each([
    [{ paid_by: 'upi', card_id: null }, 'upi', 'UPI'],
    [{ paid_by: 'debit', card_id: null }, 'debit', 'Debit card'],
    [{ paid_by: 'card', card_id: 'c1' }, 'card:c1', 'Sample Card'],
    [{ paid_by: 'card', card_id: null }, 'card', 'Other card'],
    [{ paid_by: null, card_id: null }, '', ''],
  ])('keeps %o as one value', (columns, value, label) => {
    expect(paidByValue(columns)).toBe(value);
    expect(paidByColumns(value)).toEqual(columns);
    expect(paidByLabel(value, NAMES)).toBe(label);
  });

  it('offers active cards, and the chosen one even when retired or gone', () => {
    const cards = [
      { id: 'c1', is_active: true },
      { id: 'c2', is_active: false },
    ];
    const values = (chosen: string) => paidByOptions(cards, NAMES, chosen).map((o) => o.value);
    expect(values('upi')).toEqual(['upi', 'cash', 'debit', 'bank', 'card:c1', 'card']);
    expect(values('card:c2')).toContain('card:c2');
    expect(values('card:gone')).toContain('card:gone');
  });
});

describe('entry form', () => {
  const valid = {
    ...emptyEntryForm('expense', 'p1', TODAY),
    categoryId: 'food',
    amount: '₹1,250.50',
    note: '  Weekly shop ',
  };

  it('starts an expense with UPI and an income without a way of paying', () => {
    expect(emptyEntryForm('expense', 'p1', TODAY).paidBy).toBe('upi');
    expect(emptyEntryForm('income', 'p1', TODAY).paidBy).toBe('');
  });

  it('turns typed text into a row', () => {
    expect(validateEntryForm(valid, TODAY)).toEqual({
      errors: {},
      value: {
        portfolio_id: 'p1',
        category_id: 'food',
        spent_on: TODAY,
        amount: 1250.5,
        paid_by: 'upi',
        card_id: null,
        note: 'Weekly shop',
      },
    });
    expect(validateEntryForm({ ...valid, kind: 'income' }, TODAY).value?.paid_by).toBeNull();
  });

  it('asks for what is missing', () => {
    const { errors, value } = validateEntryForm(emptyEntryForm('expense', '', ''), TODAY);
    expect(value).toBeNull();
    expect(errors).toEqual({
      amount: 'Enter the amount.',
      categoryId: 'Choose a category.',
      portfolioId: 'Choose a portfolio.',
      date: 'Pick the date.',
    });
  });

  it('refuses future dates and long notes', () => {
    const form = { ...valid, date: '2027-01-11', note: 'x'.repeat(201) };
    expect(validateEntryForm(form, TODAY).errors).toEqual({
      date: 'Must not be in the future.',
      note: 'Use at most 200 characters.',
    });
  });

  it.each([
    [null, 'Enter the amount.'],
    [Number.NaN, 'Enter a number, e.g. 1250.50.'],
    [-5, 'Must be zero or more.'],
    [0, 'Must be more than zero.'],
    [0.004, 'Must be more than zero.'],
    [1e12, 'This amount is too large.'],
    [0.01, undefined],
  ])('checks the amount %s', (amount, message) => {
    expect(amountError(amount)).toBe(message);
  });

  it('opens a saved entry and lists it with its names', () => {
    const entry = {
      id: 'e1',
      portfolio_id: 'p1',
      category_id: 'food',
      spent_on: TODAY,
      amount: 99.5,
      paid_by: 'card',
      card_id: 'c1',
      note: null,
    } as ExpenseEntry;
    expect(entryFormFrom(entry, 'expense')).toMatchObject({
      amount: '99.5',
      paidBy: 'card:c1',
      note: '',
    });
    const food = { id: 'food', name: 'Food', kind: 'expense' } as ExpenseCategory;
    expect(entryRows([entry], [food], new Map([['p1', 'Me']]), NAMES)[0]).toMatchObject({
      category: 'Food',
      kind: 'expense',
      paidByLabel: 'Sample Card',
      portfolio: 'Me',
      dateLabel: '10 Jan 2027',
    });
  });
});

describe('recurring form', () => {
  const form = {
    ...emptyRecurringForm('p1', '2027-01-31'),
    categoryId: 'rent',
    amount: '20000',
  };

  it('takes the day and the months from the dates', () => {
    const months = (lastDate: string) => validateRecurringForm({ ...form, lastDate }).value;
    expect(months('')).toMatchObject({
      day_of_month: 31,
      start_month: '2027-01-01',
      end_month: null,
      paid_by: 'upi',
      note: null,
    });
    // It falls on the 28th in February, so a last date before that leaves February out
    expect(months('2027-02-28')?.end_month).toBe('2027-02-01');
    expect(months('2027-02-27')?.end_month).toBe('2027-01-01');
  });

  it('refuses a last date before the first and asks for what is missing', () => {
    expect(validateRecurringForm({ ...form, lastDate: '2027-01-30' }).errors).toEqual({
      lastDate: 'Must not be before the first date.',
    });
    expect(validateRecurringForm(emptyRecurringForm('', '')).errors).toEqual({
      amount: 'Enter the amount.',
      categoryId: 'Choose a category.',
      portfolioId: 'Choose a portfolio.',
      date: 'Pick the date.',
    });
  });

  it('opens a saved item with the dates it was saved with', () => {
    const value = validateRecurringForm({ ...form, lastDate: '2027-06-30' }).value;
    const item = { ...value, id: 'r1' } as RecurringExpense;
    expect(recurringFormFrom(item, 'expense')).toMatchObject({
      date: '2027-01-31',
      lastDate: '2027-06-30',
      amount: '20000',
    });
  });
});

describe('recurring rows', () => {
  const item = {
    id: 'r1',
    portfolio_id: 'p1',
    category_id: 'rent',
    amount: 20_000,
    day_of_month: 31,
    start_month: '2027-02-01',
    end_month: '2027-04-01',
    is_active: true,
    paid_by: 'bank',
    card_id: null,
    note: 'Flat',
  } as RecurringExpense;
  const label = (
    month: string,
    more: Partial<RecurringExpense> = {},
    entries: ExpenseEntry[] = [],
  ) =>
    recurringRows([{ ...item, ...more }], entries, [], new Map(), NAMES, month, '2027-03-31')[0]
      .statusLabel;

  it('says where each item stands in the month', () => {
    expect(label('2027-01-01')).toBe('Starts February 2027');
    expect(label('2027-03-01')).toBe('Due');
    expect(label('2027-04-01')).toBe('Upcoming');
    expect(label('2027-05-01')).toBe('Ended April 2027');
    expect(label('2027-03-01', { is_active: false })).toBe('Paused');
    const added = { recurring_id: 'r1', recurring_month: '2027-03-01' } as ExpenseEntry;
    expect(label('2027-03-01', {}, [added])).toBe('Added');
  });

  it('becomes an entry on the last day of a short month', () => {
    expect(entryFromRecurring(item, '2027-02-01')).toEqual({
      portfolio_id: 'p1',
      category_id: 'rent',
      spent_on: '2027-02-28',
      amount: 20_000,
      paid_by: 'bank',
      card_id: null,
      note: 'Flat',
      recurring_id: 'r1',
      recurring_month: '2027-02-01',
    });
  });
});

describe('category form', () => {
  const category = {
    id: 'food',
    name: 'Food',
    kind: 'expense',
    is_active: true,
  } as ExpenseCategory;
  const budgets = [
    { portfolio_id: 'p1', category_id: 'food', from_month: '2027-01-01', amount: 5000 },
  ] as ExpenseBudget[];

  it('saves only the budgets that changed, from the month shown', () => {
    const form = categoryFormFrom(category, budgets, ['p1', 'p2'], '2027-02-01');
    expect(form.budgets).toEqual({ p1: '5000', p2: '' });
    const check = (p1: string, p2: string) =>
      validateCategoryForm({ ...form, budgets: { p1, p2 } }, form.budgets, '2027-02-01').value
        ?.budgets;
    expect(check('5,000', '')).toEqual([]);
    expect(check('6000', '')).toEqual([
      { portfolio_id: 'p1', from_month: '2027-02-01', amount: 6000 },
    ]);
    expect(check('', '700')).toEqual([
      { portfolio_id: 'p1', from_month: '2027-02-01', amount: null },
      { portfolio_id: 'p2', from_month: '2027-02-01', amount: 700 },
    ]);
  });

  it('checks the name and the budget, and ignores a budget typed for income', () => {
    const form = { ...emptyCategoryForm(), budgets: { p1: '0' } };
    expect(validateCategoryForm(form, {}, '2027-01-01').errors).toEqual({
      name: 'Enter a name, e.g. Groceries.',
      budgets: 'Check the budget.',
    });
    const long = { ...form, name: 'x'.repeat(41), kind: 'income' as const };
    expect(validateCategoryForm(long, {}, '2027-01-01').errors).toEqual({
      name: 'Use at most 40 characters.',
    });
    const income = validateCategoryForm({ ...long, name: 'Salary' }, {}, '2027-01-01');
    expect(income.value?.budgets).toEqual([]);
  });
});
