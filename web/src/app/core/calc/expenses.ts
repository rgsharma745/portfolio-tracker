import { monthStart } from './cards';
import { daysInMonth, inPortfolios, isoDate, parseIsoDate } from './common';

/**
 * Expenses and income (docs/DATA_MODEL.md, "Expenses"). An entry counts for the calendar month
 * and year of its date, and its category says whether it is an expense or income. None of this is
 * part of net worth.
 */

export type EntryKind = 'expense' | 'income';

export interface ExpenseCategoryInput {
  id: string;
  name: string;
  kind: string;
}

export interface ExpenseEntryInput {
  portfolio_id: string;
  category_id: string;
  /** `YYYY-MM-DD`. */
  spent_on: string;
  amount: number;
  recurring_id: string | null;
  recurring_month: string | null;
}

export interface BudgetInput {
  portfolio_id: string;
  category_id: string;
  /** First day of the month the amount applies from. */
  from_month: string;
  /** Null ends the budget. */
  amount: number | null;
}

export interface RecurringInput {
  id: string;
  portfolio_id: string;
  day_of_month: number;
  start_month: string;
  end_month: string | null;
  is_active: boolean;
}

export interface CashFlow {
  income: number;
  spent: number;
  /** income − spent. */
  saved: number;
  /** Saved as a percentage of income; null without income. */
  savingsRate: number | null;
  count: number;
}

export interface CategoryMonthRow {
  id: string;
  name: string;
  spent: number;
  count: number;
  budget: number | null;
  /** budget − spent; null without a budget. */
  left: number | null;
  /** Spent as a percentage of the budget, not capped; null without a budget. */
  used: number | null;
  over: boolean;
}

export interface BudgetTotals {
  budget: number;
  /** Spent in the categories that have a budget. */
  spent: number;
  left: number;
  /** Categories that went over. */
  over: number;
}

export type RecurringStatus = 'added' | 'due' | 'upcoming';

export interface CategoryYearRow {
  id: string;
  name: string;
  kind: EntryKind;
  total: number;
  count: number;
  /** Percentage of the year's expenses, or of its income. */
  share: number;
}

/** Half a paisa: adding amounts as numbers can leave a tiny remainder that is not overspending. */
const TOLERANCE = 0.005;

export function entryKind(kind: string): EntryKind {
  return kind === 'income' ? 'income' : 'expense';
}

/** Entries dated in the month that starts on `month`. */
export function inMonth<T extends { spent_on: string }>(entries: readonly T[], month: string): T[] {
  return entries.filter((e) => e.spent_on.startsWith(month.slice(0, 7)));
}

/** Income, expenses and what was saved. Entries must already be limited to the scope and period. */
export function cashFlow(
  entries: readonly Pick<ExpenseEntryInput, 'category_id' | 'amount'>[],
  categories: readonly ExpenseCategoryInput[],
): CashFlow {
  const incomeIds = new Set(categories.filter((c) => c.kind === 'income').map((c) => c.id));
  let income = 0;
  let spent = 0;
  for (const e of entries) {
    if (incomeIds.has(e.category_id)) income += e.amount;
    else spent += e.amount;
  }
  const saved = income - spent;
  return {
    income,
    spent,
    saved,
    savingsRate: income > 0 ? (saved / income) * 100 : null,
    count: entries.length,
  };
}

/**
 * The budget of a category in a month: each portfolio's latest amount from that month or before,
 * added up. Null when no portfolio has one.
 */
export function budgetFor(
  budgets: readonly BudgetInput[],
  portfolioIds: readonly string[],
  categoryId: string,
  month: string,
): number | null {
  const latest = new Map<string, BudgetInput>();
  for (const b of inPortfolios(budgets, portfolioIds)) {
    if (b.category_id !== categoryId || b.from_month > month) continue;
    const known = latest.get(b.portfolio_id);
    if (!known || b.from_month > known.from_month) latest.set(b.portfolio_id, b);
  }
  const amounts = [...latest.values()].flatMap((b) => (b.amount === null ? [] : [b.amount]));
  return amounts.length ? amounts.reduce((sum, amount) => sum + amount, 0) : null;
}

/** Expense categories with spending or a budget in the month, largest spending first. */
export function categoryMonth(
  entries: readonly ExpenseEntryInput[],
  categories: readonly ExpenseCategoryInput[],
  budgets: readonly BudgetInput[],
  portfolioIds: readonly string[],
  month: string,
): CategoryMonthRow[] {
  const selected = inMonth(inPortfolios(entries, portfolioIds), month);
  return categories
    .filter((c) => c.kind !== 'income')
    .map((c) => {
      const own = selected.filter((e) => e.category_id === c.id);
      const spent = own.reduce((sum, e) => sum + e.amount, 0);
      const budget = budgetFor(budgets, portfolioIds, c.id, month);
      return {
        id: c.id,
        name: c.name,
        spent,
        count: own.length,
        budget,
        left: budget === null ? null : budget - spent,
        used: budget === null ? null : (spent / budget) * 100,
        over: budget !== null && spent - budget > TOLERANCE,
      };
    })
    .filter((row) => row.count > 0 || row.budget !== null)
    .sort((a, b) => b.spent - a.spent || a.name.localeCompare(b.name));
}

/** Totals over the categories with a budget, or null when none has one. */
export function budgetTotals(rows: readonly CategoryMonthRow[]): BudgetTotals | null {
  const budgeted = rows.filter((row) => row.budget !== null);
  if (!budgeted.length) return null;
  const budget = budgeted.reduce((sum, row) => sum + (row.budget ?? 0), 0);
  const spent = budgeted.reduce((sum, row) => sum + row.spent, 0);
  return { budget, spent, left: budget - spent, over: budgeted.filter((row) => row.over).length };
}

/** The date a recurring item falls on in a month; a missing day becomes the month's last. */
export function recurringDate(item: Pick<RecurringInput, 'day_of_month'>, month: string): string {
  const { year, month: m } = parseIsoDate(month);
  return isoDate(year, m, Math.min(item.day_of_month, daysInMonth(year, m)));
}

/**
 * Whether a recurring item still needs adding for `month`: added already, due (its date has come)
 * or upcoming. Null when it does not apply: paused, or outside its months. An item added for the
 * month counts as added even if it was paused or shortened later.
 */
export function recurringStatus(
  item: RecurringInput,
  entries: readonly Pick<ExpenseEntryInput, 'recurring_id' | 'recurring_month'>[],
  month: string,
  today: string,
): RecurringStatus | null {
  if (entries.some((e) => e.recurring_id === item.id && e.recurring_month === month)) {
    return 'added';
  }
  if (!item.is_active || month < item.start_month) return null;
  if (item.end_month !== null && month > item.end_month) return null;
  return recurringDate(item, month) <= today ? 'due' : 'upcoming';
}

/** January to December and the totals per category. Entries must be limited to the scope. */
export function expenseYear(
  entries: readonly ExpenseEntryInput[],
  categories: readonly ExpenseCategoryInput[],
  year: number,
) {
  const selected = entries.filter((e) => e.spent_on.startsWith(`${year}-`));
  const months = Array.from({ length: 12 }, (_, index) => {
    const month = isoDate(year, index + 1, 1);
    return { month, ...cashFlow(inMonth(selected, month), categories) };
  });
  const totals = cashFlow(selected, categories);
  const rows = categories
    .map((c): CategoryYearRow => {
      const own = selected.filter((e) => e.category_id === c.id);
      const total = own.reduce((sum, e) => sum + e.amount, 0);
      const kind = entryKind(c.kind);
      const whole = kind === 'income' ? totals.income : totals.spent;
      const share = whole > 0 ? (total / whole) * 100 : 0;
      return { id: c.id, name: c.name, kind, total, count: own.length, share };
    })
    .filter((row) => row.count > 0)
    // Expenses first ('expense' sorts before 'income'), then the largest
    .sort(
      (a, b) => a.kind.localeCompare(b.kind) || b.total - a.total || a.name.localeCompare(b.name),
    );
  return { months, totals, categories: rows };
}

/** The date a new entry starts with: today, or the last day of an earlier month being viewed. */
export function defaultEntryDate(month: string, today: string): string {
  if (month >= monthStart(today)) return today;
  return recurringDate({ day_of_month: 31 }, month);
}
