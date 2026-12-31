import {
  BudgetInput,
  ExpenseEntryInput,
  RecurringInput,
  budgetFor,
  budgetTotals,
  cashFlow,
  categoryMonth,
  defaultEntryDate,
  entryKind,
  expenseYear,
  inMonth,
  recurringDate,
  recurringStatus,
} from './expenses';

const categories = [
  { id: 'food', name: 'Food', kind: 'expense' },
  { id: 'rent', name: 'Rent', kind: 'expense' },
  { id: 'fun', name: 'Fun', kind: 'expense' },
  { id: 'pay', name: 'Salary', kind: 'income' },
];

function entry(
  category_id: string,
  amount: number,
  spent_on: string,
  over: Partial<ExpenseEntryInput> = {},
): ExpenseEntryInput {
  return {
    portfolio_id: 'p1',
    category_id,
    amount,
    spent_on,
    recurring_id: null,
    recurring_month: null,
    ...over,
  };
}

function budget(amount: number | null, from_month: string, portfolio_id = 'p1'): BudgetInput {
  return { portfolio_id, category_id: 'food', from_month, amount };
}

describe('cashFlow', () => {
  it('subtracts expenses from income and gives the savings rate', () => {
    const rows = [entry('pay', 1000, '2027-01-01'), entry('food', 250, '2027-01-02')];
    expect(cashFlow(rows, categories)).toEqual({
      income: 1000,
      spent: 250,
      saved: 750,
      savingsRate: 75,
      count: 2,
    });
  });

  it('has no savings rate without income, and a negative one when overspent', () => {
    expect(cashFlow([entry('food', 10, '2027-01-02')], categories).savingsRate).toBeNull();
    const overspent = [entry('pay', 100, '2027-01-01'), entry('food', 150, '2027-01-02')];
    expect(cashFlow(overspent, categories).savingsRate).toBe(-50);
  });
});

describe('inMonth', () => {
  it('keeps New Year entries apart', () => {
    const rows = [entry('food', 1, '2026-12-31'), entry('food', 2, '2027-01-01')];
    expect(inMonth(rows, '2026-12-01').map((e) => e.amount)).toEqual([1]);
    expect(inMonth(rows, '2027-01-01').map((e) => e.amount)).toEqual([2]);
  });
});

describe('budgetFor', () => {
  const budgets = [
    budget(5000, '2027-01-01'),
    budget(6000, '2027-03-01'),
    budget(null, '2027-05-01'),
  ];

  it('uses the latest amount up to the month, so past months keep theirs', () => {
    const of = (month: string) => budgetFor(budgets, ['p1'], 'food', month);
    expect(['2026-12-01', '2027-02-01', '2027-03-01', '2027-05-01'].map(of)).toEqual([
      null,
      5000,
      6000,
      null,
    ]);
    expect(budgetFor([...budgets].reverse(), ['p1'], 'food', '2027-04-01')).toBe(6000);
  });

  it('adds up the portfolios in scope', () => {
    const both = [...budgets, budget(1000, '2027-02-01', 'p2')];
    expect(budgetFor(both, ['p1', 'p2'], 'food', '2027-03-01')).toBe(7000);
    expect(budgetFor(both, ['p2'], 'food', '2027-03-01')).toBe(1000);
    expect(budgetFor(both, ['p1'], 'rent', '2027-03-01')).toBeNull();
  });
});

describe('categoryMonth', () => {
  const rows = categoryMonth(
    [
      entry('food', 700, '2027-01-03'),
      entry('food', 400, '2027-01-31'),
      entry('food', 9, '2027-02-01'),
      entry('rent', 2000, '2027-01-01'),
      entry('rent', 5, '2027-01-01', { portfolio_id: 'p2' }),
      entry('pay', 9000, '2027-01-01'),
    ],
    categories,
    [budget(1000, '2027-01-01'), { ...budget(300, '2027-01-01'), category_id: 'fun' }],
    ['p1'],
    '2027-01-01',
  );

  it('lists expense categories with spending or a budget, largest first', () => {
    expect(rows.map((r) => [r.id, r.spent, r.count])).toEqual([
      ['rent', 2000, 1],
      ['food', 1100, 2],
      ['fun', 0, 0],
    ]);
  });

  it('compares spending with the budget', () => {
    expect(rows[0]).toMatchObject({ budget: null, left: null, used: null, over: false });
    expect(rows[1]).toMatchObject({ budget: 1000, left: -100, over: true });
    expect(rows[1].used).toBeCloseTo(110);
    expect(rows[2]).toMatchObject({ left: 300, used: 0, over: false });
  });

  it('totals only the budgeted categories', () => {
    expect(budgetTotals(rows)).toEqual({ budget: 1300, spent: 1100, left: 200, over: 1 });
    expect(budgetTotals([rows[0]])).toBeNull();
  });

  it('does not call a rounding remainder overspending', () => {
    const exact = categoryMonth(
      [entry('food', 0.1, '2027-01-01'), entry('food', 0.2, '2027-01-01')],
      categories,
      [budget(0.3, '2027-01-01')],
      ['p1'],
      '2027-01-01',
    );
    expect(exact[0].over).toBe(false);
  });
});

describe('recurring items', () => {
  const item: RecurringInput = {
    id: 'r1',
    portfolio_id: 'p1',
    day_of_month: 31,
    start_month: '2027-01-01',
    end_month: '2027-04-01',
    is_active: true,
  };

  it('moves a missing day to the last of the month', () => {
    const dates = ['2027-01-01', '2027-02-01', '2028-02-01'].map((m) => recurringDate(item, m));
    expect(dates).toEqual(['2027-01-31', '2027-02-28', '2028-02-29']);
  });

  it('is due from its date and only within its months', () => {
    const status = (month: string, today: string) => recurringStatus(item, [], month, today);
    expect(status('2027-02-01', '2027-02-27')).toBe('upcoming');
    expect(status('2027-02-01', '2027-02-28')).toBe('due');
    expect(status('2027-01-01', '2027-06-01')).toBe('due');
    expect(status('2026-12-01', '2027-06-01')).toBeNull();
    expect(status('2027-05-01', '2027-06-01')).toBeNull();
    expect(recurringStatus({ ...item, end_month: null }, [], '2030-01-01', '2030-02-01')).toBe(
      'due',
    );
  });

  it('is added once per month, even after it was paused', () => {
    const added = [{ recurring_id: 'r1', recurring_month: '2027-01-01' }];
    const paused = { ...item, is_active: false };
    expect(recurringStatus(item, added, '2027-01-01', '2027-02-28')).toBe('added');
    expect(recurringStatus(item, added, '2027-02-01', '2027-02-28')).toBe('due');
    expect(recurringStatus(paused, added, '2027-01-01', '2027-02-28')).toBe('added');
    expect(recurringStatus(paused, added, '2027-02-01', '2027-02-28')).toBeNull();
  });
});

describe('expenseYear', () => {
  const year = expenseYear(
    [
      entry('food', 100, '2026-12-31'),
      entry('pay', 1000, '2027-01-01'),
      entry('food', 100, '2027-01-05'),
      entry('rent', 300, '2027-12-31'),
    ],
    categories,
    2027,
  );

  it('has twelve months and the year total', () => {
    expect(year.months).toHaveLength(12);
    expect(year.months[0]).toMatchObject({
      month: '2027-01-01',
      income: 1000,
      spent: 100,
      saved: 900,
    });
    expect(year.months[5]).toMatchObject({ count: 0, savingsRate: null });
    expect(year.months[11].spent).toBe(300);
    expect(year.totals).toMatchObject({ income: 1000, spent: 400, saved: 600, savingsRate: 60 });
  });

  it('lists expenses first and shares each category within its own kind', () => {
    expect(year.categories.map((c) => [c.id, c.kind, c.total, c.share])).toEqual([
      ['rent', 'expense', 300, 75],
      ['food', 'expense', 100, 25],
      ['pay', 'income', 1000, 100],
    ]);
  });
});

it('defaults a new entry to today, or the end of an earlier month', () => {
  expect(defaultEntryDate('2027-02-01', '2027-02-10')).toBe('2027-02-10');
  expect(defaultEntryDate('2027-03-01', '2027-02-10')).toBe('2027-02-10');
  expect(defaultEntryDate('2027-01-01', '2027-02-10')).toBe('2027-01-31');
});

it('reads any other kind as an expense', () => {
  expect([entryKind('income'), entryKind('expense'), entryKind('')]).toEqual([
    'income',
    'expense',
    'expense',
  ]);
});
