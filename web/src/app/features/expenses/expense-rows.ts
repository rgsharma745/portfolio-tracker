import { EntryKind, entryKind } from '../../core/calc/expenses';
import { ExpenseCategory, ExpenseEntry } from '../../core/data/expenses.service';
import { formatDate } from '../../shared/format/number';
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
