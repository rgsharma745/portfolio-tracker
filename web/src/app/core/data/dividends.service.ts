import { Injectable, effect, inject, signal } from '@angular/core';
import { AuthService } from '../auth/auth.service';
import { Tables, TablesInsert } from '../db.types';
import { RefreshService } from './refresh.service';
import { SUPABASE } from './supabase.client';
import { withoutPortfolio } from './without-portfolio';
import { WriteError, writeErrorMessage } from './write-error';

export type Dividend = Tables<'dividends'>;
export type DividendInput = Omit<TablesInsert<'dividends'>, 'owner_id'>;

/** Dividends received (docs/DATA_MODEL.md, "Dividends"): one row per credit. */
@Injectable({ providedIn: 'root' })
export class DividendsService {
  private readonly supabase = inject(SUPABASE);
  private readonly auth = inject(AuthService);
  private readonly refresher = inject(RefreshService);

  readonly entries = signal<Dividend[]>([]);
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
    const { data, error } = await this.loadAll();
    this.loading.set(false);
    if (session !== this.session) return;
    if (error || !data) {
      this.error.set('Could not load your dividends.');
      return;
    }
    this.entries.set(data);
    this.loaded.set(true);
    this.refresher.markUpdated();
  }

  /** The API returns at most 1,000 rows, so read in pages (`id` keeps their order stable). */
  private async loadAll() {
    const data: Dividend[] = [];
    const pageSize = 500;
    for (let offset = 0; ; offset += pageSize) {
      const result = await this.supabase
        .from('dividends')
        .select('*')
        .order('paid_on', { ascending: false })
        .order('symbol')
        .order('id')
        .range(offset, offset + pageSize - 1);
      if (result.error) return { data: null, error: result.error };
      data.push(...result.data);
      if (result.data.length < pageSize) return { data, error: null };
    }
  }

  async save(row: DividendInput, id?: string): Promise<WriteError> {
    const table = this.supabase.from('dividends');
    const { error } = id
      ? await table.update(withoutPortfolio(row)).eq('id', id)
      : await table.insert(row);
    return this.afterWrite(error);
  }

  /** Adds every row in one statement: all of them are saved, or none. */
  async importMany(rows: DividendInput[]): Promise<WriteError> {
    const { error } = await this.supabase.from('dividends').insert(rows);
    return this.afterWrite(error);
  }

  async remove(id: string): Promise<WriteError> {
    const { error } = await this.supabase.from('dividends').delete().eq('id', id);
    return this.afterWrite(error);
  }

  private async afterWrite(error: { code?: string } | null): Promise<WriteError> {
    if (error) return writeErrorMessage(error);
    await this.load();
    return null;
  }
}
