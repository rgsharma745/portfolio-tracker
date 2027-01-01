import { addMonths, monthStart } from '../../core/calc/cards';
import { EntryKind, budgetFor, entryKind, recurringDate } from '../../core/calc/expenses';
import {
  ExpenseBudget,
  ExpenseBudgetInput,
  ExpenseCategory,
  ExpenseCategoryInput,
  ExpenseEntry,
  ExpenseEntryInput,
  RecurringExpense,
  RecurringExpenseInput,
} from '../../core/data/expenses.service';
import { numberInputText, parseDecimal } from '../../shared/format/number';
import { FormErrors, nonNegative, onlyErrors } from '../../shared/format/validation';

export const CATEGORY_NAME_MAX = 40;
export const NOTE_MAX = 200;
/** The column is `numeric(14,2)`. */
const AMOUNT_LIMIT = 1e12;
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const CARD_PREFIX = 'card:';

interface PaidByColumns {
  paid_by?: string | null;
  card_id?: string | null;
}

/**
 * How something was paid, as one select value: `upi`, `cash`, `debit`, `bank`, `card` (a card that
 * is not saved here, or was deleted) or `card:<id>`.
 */
export function paidByValue(row: PaidByColumns): string {
  if (row.card_id) return CARD_PREFIX + row.card_id;
  return row.paid_by ?? '';
}

export function paidByColumns(value: string): { paid_by: string | null; card_id: string | null } {
  if (value.startsWith(CARD_PREFIX)) {
    return { paid_by: 'card', card_id: value.slice(CARD_PREFIX.length) };
  }
  return { paid_by: value || null, card_id: null };
}

const PAID_BY_LABELS: Record<string, string> = {
  upi: 'UPI',
  cash: 'Cash',
  debit: 'Debit card',
  bank: 'Bank transfer',
  card: 'Other card',
};

export function paidByLabel(value: string, cardNames: ReadonlyMap<string, string>): string {
  if (value.startsWith(CARD_PREFIX)) {
    return cardNames.get(value.slice(CARD_PREFIX.length)) ?? PAID_BY_LABELS['card'];
  }
  return PAID_BY_LABELS[value] ?? '';
}

interface CardChoice {
  id: string;
  is_active: boolean;
}

/** UPI, cash, debit card, bank, then the active cards. The one chosen stays, also when it was retired. */
export function paidByOptions(
  cards: readonly CardChoice[],
  cardNames: ReadonlyMap<string, string>,
  chosen: string,
): { label: string; value: string }[] {
  const saved = cards
    .map((card) => ({ value: CARD_PREFIX + card.id, active: card.is_active }))
    .filter((card) => card.active || card.value === chosen)
    .map((card) => card.value);
  if (chosen.startsWith(CARD_PREFIX) && !saved.includes(chosen)) saved.push(chosen);
  return ['upi', 'cash', 'debit', 'bank', ...saved, 'card'].map((value) => ({
    value,
    label: paidByLabel(value, cardNames),
  }));
}

/** Error text for a required amount above zero that the database can hold. */
export function amountError(value: number | null): string | undefined {
  const error = nonNegative(value, 'the amount');
  if (error || value === null) return error;
  // The database rounds to the paisa, so anything smaller would become zero.
  if (value < 0.01) return 'Must be more than zero.';
  return value >= AMOUNT_LIMIT ? 'This amount is too large.' : undefined;
}

export function noteError(note: string): string | undefined {
  return note.trim().length > NOTE_MAX ? `Use at most ${NOTE_MAX} characters.` : undefined;
}

export interface EntryForm {
  kind: EntryKind;
  portfolioId: string;
  categoryId: string;
  date: string;
  amount: string;
  paidBy: string;
  note: string;
}

export function emptyEntryForm(kind: EntryKind, portfolioId: string, date: string): EntryForm {
  const paidBy = kind === 'expense' ? 'upi' : '';
  return { kind, portfolioId, categoryId: '', date, amount: '', paidBy, note: '' };
}

export function entryFormFrom(entry: ExpenseEntry, kind: EntryKind): EntryForm {
  return {
    kind,
    portfolioId: entry.portfolio_id,
    categoryId: entry.category_id,
    date: entry.spent_on,
    amount: numberInputText(entry.amount),
    paidBy: paidByValue(entry),
    note: entry.note ?? '',
  };
}

export function validateEntryForm(
  form: EntryForm,
  today: string,
): { errors: FormErrors<EntryForm>; value: ExpenseEntryInput | null } {
  const amount = parseDecimal(form.amount);
  const errors = onlyErrors<EntryForm>({
    amount: amountError(amount),
    categoryId: form.categoryId ? undefined : 'Choose a category.',
    portfolioId: form.portfolioId ? undefined : 'Choose a portfolio.',
    date: entryDateError(form.date, today),
    note: noteError(form.note),
  });
  if (Object.keys(errors).length || amount === null) return { errors, value: null };
  return {
    errors: {},
    value: {
      portfolio_id: form.portfolioId,
      category_id: form.categoryId,
      spent_on: form.date,
      amount,
      ...paidByColumns(form.kind === 'expense' ? form.paidBy : ''),
      note: form.note.trim() || null,
    },
  };
}

function entryDateError(date: string, today: string): string | undefined {
  if (!ISO_DATE.test(date)) return 'Pick the date.';
  return date > today ? 'Must not be in the future.' : undefined;
}

/** `date` is the first date it falls on, which also gives the day of the month. */
export interface RecurringForm extends EntryForm {
  /** The last date it can fall on, or '' when it has no end. */
  lastDate: string;
  isActive: boolean;
}

export function emptyRecurringForm(portfolioId: string, date: string): RecurringForm {
  return { ...emptyEntryForm('expense', portfolioId, date), lastDate: '', isActive: true };
}

export function recurringFormFrom(item: RecurringExpense, kind: EntryKind): RecurringForm {
  return {
    kind,
    portfolioId: item.portfolio_id,
    categoryId: item.category_id,
    date: recurringDate(item, item.start_month),
    amount: numberInputText(item.amount),
    paidBy: paidByValue(item),
    note: item.note ?? '',
    lastDate: item.end_month ? recurringDate(item, item.end_month) : '',
    isActive: item.is_active,
  };
}

export function validateRecurringForm(form: RecurringForm): {
  errors: FormErrors<RecurringForm>;
  value: RecurringExpenseInput | null;
} {
  const amount = parseDecimal(form.amount);
  const errors = onlyErrors<RecurringForm>({
    amount: amountError(amount),
    categoryId: form.categoryId ? undefined : 'Choose a category.',
    portfolioId: form.portfolioId ? undefined : 'Choose a portfolio.',
    date: ISO_DATE.test(form.date) ? undefined : 'Pick the date.',
    lastDate:
      form.lastDate && form.lastDate < form.date ? 'Must not be before the first date.' : undefined,
    note: noteError(form.note),
  });
  if (Object.keys(errors).length || amount === null) return { errors, value: null };
  const day = Number(form.date.slice(8, 10));
  return {
    errors: {},
    value: {
      portfolio_id: form.portfolioId,
      category_id: form.categoryId,
      amount,
      day_of_month: day,
      start_month: monthStart(form.date),
      end_month: form.lastDate ? lastMonth(day, form.lastDate) : null,
      is_active: form.isActive,
      ...paidByColumns(form.kind === 'expense' ? form.paidBy : ''),
      note: form.note.trim() || null,
    },
  };
}

/** The last month whose date is not after `lastDate`. */
function lastMonth(day: number, lastDate: string): string {
  const month = monthStart(lastDate);
  return recurringDate({ day_of_month: day }, month) <= lastDate ? month : addMonths(month, -1);
}

export interface CategoryForm {
  name: string;
  kind: EntryKind;
  isActive: boolean;
  /** Monthly budget as typed, by portfolio id. */
  budgets: Readonly<Record<string, string>>;
}

export interface CategoryValue {
  category: ExpenseCategoryInput;
  /** Only the budgets that changed. */
  budgets: ExpenseBudgetInput[];
}

function budgetTexts(
  budgets: readonly ExpenseBudget[],
  portfolioIds: readonly string[],
  categoryId: string,
  month: string,
): Record<string, string> {
  return Object.fromEntries(
    portfolioIds.map((id) => [id, numberInputText(budgetFor(budgets, [id], categoryId, month))]),
  );
}

export function emptyCategoryForm(): CategoryForm {
  return { name: '', kind: 'expense', isActive: true, budgets: {} };
}

/** The category with the budgets that apply in `month`. */
export function categoryFormFrom(
  category: ExpenseCategory,
  budgets: readonly ExpenseBudget[],
  portfolioIds: readonly string[],
  month: string,
): CategoryForm {
  return {
    name: category.name,
    kind: entryKind(category.kind),
    isActive: category.is_active,
    budgets: budgetTexts(budgets, portfolioIds, category.id, month),
  };
}

export function budgetError(text: string | undefined): string | undefined {
  const amount = parseDecimal(text);
  return amount === null ? undefined : amountError(amount);
}

/** `before` holds the budgets as they were, to save only what changed, from `month` on. */
export function validateCategoryForm(
  form: CategoryForm,
  before: Readonly<Record<string, string>>,
  month: string,
): { errors: FormErrors<CategoryForm>; value: CategoryValue | null } {
  const name = form.name.trim();
  const typed = form.kind === 'expense' ? Object.entries(form.budgets) : [];
  const errors = onlyErrors<CategoryForm>({
    name: categoryNameError(name),
    budgets: typed.some(([, text]) => budgetError(text)) ? 'Check the budget.' : undefined,
  });
  if (Object.keys(errors).length) return { errors, value: null };
  return {
    errors: {},
    value: {
      category: { name, kind: form.kind, is_active: form.isActive },
      budgets: typed
        .map(([id, text]) => ({ id, amount: parseDecimal(text), was: parseDecimal(before[id]) }))
        .filter(({ amount, was }) => amount !== was)
        .map(({ id, amount }) => ({ portfolio_id: id, from_month: month, amount })),
    },
  };
}

function categoryNameError(name: string): string | undefined {
  if (!name) return 'Enter a name, e.g. Groceries.';
  return name.length > CATEGORY_NAME_MAX
    ? `Use at most ${CATEGORY_NAME_MAX} characters.`
    : undefined;
}

/** Common categories offered on the first visit. Nothing is created until the owner says so. */
export const STARTER_CATEGORIES: readonly { name: string; kind: EntryKind }[] = [
  ...[
    'Groceries',
    'Dining out',
    'Rent',
    'Household bills',
    'Household help',
    'Transport',
    'Shopping',
    'Health',
    'Insurance',
    'Education',
    'Entertainment',
    'Subscriptions',
    'Travel',
    'Gifts and donations',
    'Other expenses',
  ].map((name) => ({ name, kind: 'expense' as const })),
  ...['Salary', 'Interest', 'Other income'].map((name) => ({ name, kind: 'income' as const })),
];
