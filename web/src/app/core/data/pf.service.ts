import { Injectable, effect, inject, signal } from '@angular/core';
import { AuthService } from '../auth/auth.service';
import { Tables, TablesInsert } from '../db.types';
import { RefreshService } from './refresh.service';
import { SUPABASE } from './supabase.client';
import { withoutPortfolio } from './without-portfolio';
import { WriteError, writeErrorMessage } from './write-error';

export type PfEntry = Tables<'pf_entries'>;
export type PfEntryInput = Omit<TablesInsert<'pf_entries'>, 'owner_id'>;
export type PfCompany = Tables<'pf_companies'>;
export type PfCompanyInput = Omit<TablesInsert<'pf_companies'>, 'owner_id'>;

/** Provident fund rows (docs/DATA_MODEL.md, "PF"): monthly contributions and yearly interest. */
@Injectable({ providedIn: 'root' })
export class PfService {
  private readonly supabase = inject(SUPABASE);
  private readonly auth = inject(AuthService);
  private readonly refresher = inject(RefreshService);

  readonly entries = signal<PfEntry[]>([]);
  readonly companies = signal<PfCompany[]>([]);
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
        this.companies.set([]);
        this.error.set(null);
        this.loaded.set(false);
      }
    });
  }

  async load(): Promise<void> {
    this.loading.set(true);
    this.error.set(null);
    const session = this.session;
    const [entries, companies] = await Promise.all([
      this.supabase
        .from('pf_entries')
        .select('*')
        .order('transaction_date', { ascending: false })
        .order('company'),
      this.supabase.from('pf_companies').select('*').order('company'),
    ]);
    this.loading.set(false);
    if (session !== this.session) return;
    if (entries.error || !entries.data || companies.error || !companies.data) {
      this.error.set('Could not load your PF.');
      return;
    }
    this.entries.set(entries.data);
    this.companies.set(companies.data);
    this.loaded.set(true);
    this.refresher.markUpdated();
  }

  async save(row: PfEntryInput, id?: string): Promise<WriteError> {
    const table = this.supabase.from('pf_entries');
    const { error } = id
      ? await table.update(withoutPortfolio(row)).eq('id', id)
      : await table.insert(row);
    return this.afterWrite(
      error,
      row.contribution_type === 'interest'
        ? 'Interest for this company and financial year is already entered.'
        : 'This company already has a contribution for that wage month.',
    );
  }

  async remove(id: string): Promise<WriteError> {
    const { error } = await this.supabase.from('pf_entries').delete().eq('id', id);
    return this.afterWrite(error);
  }

  async saveCompany(row: PfCompanyInput, id?: string): Promise<WriteError> {
    const table = this.supabase.from('pf_companies');
    const { error } = id
      ? await table.update(withoutPortfolio(row)).eq('id', id)
      : await table.insert(row);
    return this.afterWrite(error, 'This company is already added to that portfolio.');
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
