import {
  EntryKind,
  RecurringStatus,
  entryKind,
  recurringDate,
  recurringStatus,
} from '../../core/calc/expenses';
import {
  ExpenseCategory,
  ExpenseEntry,
  ExpenseEntryInput,
  RecurringExpense,
} from '../../core/data/expenses.service';
import { formatDate, formatMonth } from '../../shared/format/number';
import { PaidBy, paidByLabel, paidByValue } from './expense-forms';

export interface EntryRow {
  id: string;
  entry: ExpenseEntry;
  /** `YYYY-MM-DD`, also the default sort key. */
  date: string;
  dateLabel: string;
  categoryId: string;
  category: string;
  kind: EntryKind;
  amount: number;
  paidBy: PaidBy;
  paidByLabel: string;
  note: string;
  portfolio: string;
}

export function entryRows(
  entries: readonly ExpenseEntry[],
  categories: readonly ExpenseCategory[],
  portfolioNames: ReadonlyMap<string, string>,
  cardNames: ReadonlyMap<string, string>,
): EntryRow[] {
  const byId = new Map(categories.map((c) => [c.id, c]));
  return entries.map((entry) => {
    const category = byId.get(entry.category_id);
    const paidBy = paidByValue(entry);
    return {
      id: entry.id,
      entry,
      date: entry.spent_on,
      dateLabel: formatDate(entry.spent_on),
      categoryId: entry.category_id,
      category: category?.name ?? '',
      kind: entryKind(category?.kind ?? 'expense'),
      amount: entry.amount,
      paidBy,
      paidByLabel: paidByLabel(paidBy, cardNames),
      note: entry.note ?? '',
      portfolio: portfolioNames.get(entry.portfolio_id) ?? '',
    };
  });
}

export interface RecurringRow {
  id: string;
  item: RecurringExpense;
  category: string;
  kind: EntryKind;
  amount: number;
  /** When it falls in the month shown. */
  date: string;
  dateLabel: string;
  paidByLabel: string;
  note: string;
  portfolio: string;
  status: RecurringStatus | null;
  statusLabel: string;
}

/** Recurring items as they stand in `month`. */
export function recurringRows(
  items: readonly RecurringExpense[],
  entries: readonly ExpenseEntry[],
  categories: readonly ExpenseCategory[],
  portfolioNames: ReadonlyMap<string, string>,
  cardNames: ReadonlyMap<string, string>,
  month: string,
  today: string,
): RecurringRow[] {
  const byId = new Map(categories.map((c) => [c.id, c]));
  return items.map((item) => {
    const category = byId.get(item.category_id);
    const date = recurringDate(item, month);
    const status = recurringStatus(item, entries, month, today);
    return {
      id: item.id,
      item,
      category: category?.name ?? '',
      kind: entryKind(category?.kind ?? 'expense'),
      amount: item.amount,
      date,
      dateLabel: formatDate(date),
      paidByLabel: paidByLabel(paidByValue(item), cardNames),
      note: item.note ?? '',
      portfolio: portfolioNames.get(item.portfolio_id) ?? '',
      status,
      statusLabel: status ? STATUS_LABELS[status] : inactiveLabel(item, month),
    };
  });
}

const STATUS_LABELS: Record<RecurringStatus, string> = {
  added: 'Added',
  due: 'Due',
  upcoming: 'Upcoming',
};

function inactiveLabel(item: RecurringExpense, month: string): string {
  if (month < item.start_month) return `Starts ${formatMonth(item.start_month)}`;
  if (item.end_month && month > item.end_month) return `Ended ${formatMonth(item.end_month)}`;
  return 'Paused';
}

/** The entry a recurring item becomes in a month. */
export function entryFromRecurring(item: RecurringExpense, month: string): ExpenseEntryInput {
  return {
    portfolio_id: item.portfolio_id,
    category_id: item.category_id,
    spent_on: recurringDate(item, month),
    amount: item.amount,
    paid_by: item.paid_by,
    card_id: item.card_id,
    note: item.note,
    recurring_id: item.id,
    recurring_month: month,
  };
}
