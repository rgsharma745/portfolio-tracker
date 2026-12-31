import { Injectable, effect, inject, signal } from '@angular/core';
import { AuthService } from '../auth/auth.service';
import { Tables, TablesInsert } from '../db.types';
import { RefreshService } from './refresh.service';
import { SUPABASE } from './supabase.client';
import { withoutPortfolio } from './without-portfolio';
import { WriteError, writeErrorMessage } from './write-error';

export type ExpenseCategory = Tables<'expense_categories'>;
export type ExpenseCategoryInput = Pick<
  TablesInsert<'expense_categories'>,
  'name' | 'kind' | 'is_active'
>;
export type ExpenseBudget = Tables<'expense_budgets'>;
export type ExpenseBudgetInput = Pick<ExpenseBudget, 'portfolio_id' | 'from_month' | 'amount'>;
export type RecurringExpense = Tables<'recurring_expenses'>;
export type RecurringExpenseInput = Omit<TablesInsert<'recurring_expenses'>, 'owner_id' | 'id'>;
export type ExpenseEntry = Tables<'expense_entries'>;
export type ExpenseEntryInput = Omit<TablesInsert<'expense_entries'>, 'owner_id' | 'id'>;

const DUPLICATE_CATEGORY = 'A category with this name already exists.';
const ALREADY_ADDED = 'Already added for this month. Refresh the page.';

/** Expenses, income, categories, budgets and recurring items (docs/DATA_MODEL.md, "Expenses"). */
@Injectable({ providedIn: 'root' })
export class ExpensesService {
  private readonly supabase = inject(SUPABASE);
  private readonly auth = inject(AuthService);
  private readonly refresher = inject(RefreshService);

  /** By name. */
  readonly categories = signal<ExpenseCategory[]>([]);
  readonly budgets = signal<ExpenseBudget[]>([]);
  readonly recurring = signal<RecurringExpense[]>([]);
  /** Newest first. */
  readonly entries = signal<ExpenseEntry[]>([]);
  readonly loading = signal(false);
  readonly error = signal<string | null>(null);
  readonly loaded = signal(false);
  /** Bumped on sign-out so a load still in flight does not bring the data back. */
  private session = 0;

  constructor() {
    effect(() => {
      this.refresher.tick();
      if (this.auth.isSignedIn()) {
        void this.refresher.track(this.load());
      } else {
        this.session++;
        this.categories.set([]);
        this.budgets.set([]);
        this.recurring.set([]);
        this.entries.set([]);
        this.error.set(null);
        this.loaded.set(false);
      }
    });
  }

  async load(): Promise<void> {
    this.loading.set(true);
    this.error.set(null);
    const session = this.session;
    const [categories, budgets, recurring, entries] = await Promise.all([
      this.supabase.from('expense_categories').select('*').order('name').order('id'),
      this.supabase.from('expense_budgets').select('*').order('from_month').order('id'),
      this.supabase.from('recurring_expenses').select('*').order('day_of_month').order('id'),
      this.loadEntries(),
    ]);
    this.loading.set(false);
    if (session !== this.session) return;
    if (!categories.data || !budgets.data || !recurring.data || !entries) {
      this.error.set('Could not load your expenses.');
      return;
    }
    this.categories.set(categories.data);
    this.budgets.set(budgets.data);
    this.recurring.set(recurring.data);
    this.entries.set(entries);
    this.loaded.set(true);
    this.refresher.markUpdated();
  }

  /** The API returns at most 1,000 rows, so read in pages (`id` keeps their order stable). */
  private async loadEntries(): Promise<ExpenseEntry[] | null> {
    const rows: ExpenseEntry[] = [];
    const pageSize = 500;
    for (let offset = 0; ; offset += pageSize) {
      const { data, error } = await this.supabase
        .from('expense_entries')
        .select('*')
        .order('spent_on', { ascending: false })
        .order('created_at', { ascending: false })
        .order('id')
        .range(offset, offset + pageSize - 1);
      if (error || !data) return null;
      rows.push(...data);
      if (data.length < pageSize) return rows;
    }
  }

  async saveEntry(row: ExpenseEntryInput, id?: string): Promise<WriteError> {
    const table = this.supabase.from('expense_entries');
    const { error } = id
      ? await table.update(withoutPortfolio(row)).eq('id', id)
      : await table.insert(row);
    return this.afterWrite(error);
  }

  /**
   * Adds the entries of recurring items in one statement: all of them, or none. Returns their
   * ids, which {@link removeEntries} takes to undo it.
   */
  async addEntries(rows: ExpenseEntryInput[]): Promise<{ error: WriteError; ids: string[] }> {
    const { data, error } = await this.supabase.from('expense_entries').insert(rows).select('id');
    return {
      error: await this.afterWrite(error, ALREADY_ADDED),
      ids: (data ?? []).map((row) => row.id),
    };
  }

  async removeEntries(ids: string[]): Promise<WriteError> {
    const { error } = await this.supabase.from('expense_entries').delete().in('id', ids);
    return this.afterWrite(error);
  }

  async createCategories(rows: ExpenseCategoryInput[]): Promise<WriteError> {
    const { error } = await this.supabase.from('expense_categories').insert(rows);
    return this.afterWrite(error, DUPLICATE_CATEGORY);
  }

  /** Saves a category and its changed budgets. An existing category keeps its kind. */
  async saveCategory(
    category: ExpenseCategoryInput,
    budgets: ExpenseBudgetInput[],
    id?: string,
  ): Promise<WriteError> {
    const table = this.supabase.from('expense_categories');
    const saved = id
      ? await table
          .update({ name: category.name, is_active: category.is_active })
          .eq('id', id)
          .select('id')
          .single()
      : await table.insert(category).select('id').single();
    if (saved.error || !budgets.length) return this.afterWrite(saved.error, DUPLICATE_CATEGORY);
    const { error } = await this.supabase.from('expense_budgets').upsert(
      budgets.map((budget) => ({ ...budget, category_id: saved.data.id })),
      { onConflict: 'portfolio_id,category_id,from_month' },
    );
    if (!error) return this.afterWrite(null);
    await this.load();
    return 'The category was saved, but not its budget. Close this form and edit the category to set it.';
  }

  async removeCategory(id: string): Promise<WriteError> {
    const { error } = await this.supabase.from('expense_categories').delete().eq('id', id);
    if (error?.code === '23503') {
      return 'This category is used by an entry or a recurring item. Turn off Active to hide it instead.';
    }
    return this.afterWrite(error);
  }

  async saveRecurring(row: RecurringExpenseInput, id?: string): Promise<WriteError> {
    const table = this.supabase.from('recurring_expenses');
    const { error } = id
      ? await table.update(withoutPortfolio(row)).eq('id', id)
      : await table.insert(row);
    return this.afterWrite(error);
  }

  /** Entries already added from it stay. */
  async removeRecurring(id: string): Promise<WriteError> {
    const { error } = await this.supabase.from('recurring_expenses').delete().eq('id', id);
    return this.afterWrite(error);
  }

  private async afterWrite(
    error: { code?: string } | null,
    duplicate?: string,
  ): Promise<WriteError> {
    if (error) return writeErrorMessage(error, duplicate);
    await this.load();
    return null;
  }
}
