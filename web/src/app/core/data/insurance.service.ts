import { Injectable, effect, inject, signal } from '@angular/core';
import { AuthService } from '../auth/auth.service';
import { PremiumDates } from '../calc/insurance';
import { Tables, TablesInsert } from '../db.types';
import { RefreshService } from './refresh.service';
import { SUPABASE } from './supabase.client';
import { withoutPortfolio } from './without-portfolio';
import { WriteError, writeErrorMessage } from './write-error';

export type InsurancePolicy = Tables<'insurance_policies'>;
export type InsurancePolicyInput = Omit<TablesInsert<'insurance_policies'>, 'owner_id'>;

/** Insurance policies (docs/DATA_MODEL.md, "Insurance policies"). */
@Injectable({ providedIn: 'root' })
export class InsuranceService {
  private readonly supabase = inject(SUPABASE);
  private readonly auth = inject(AuthService);
  private readonly refresher = inject(RefreshService);

  readonly policies = signal<InsurancePolicy[]>([]);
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
        this.policies.set([]);
        this.error.set(null);
        this.loaded.set(false);
      }
    });
  }

  async load(): Promise<void> {
    this.loading.set(true);
    this.error.set(null);
    const session = this.session;
    const { data, error } = await this.supabase
      .from('insurance_policies')
      .select('*')
      .order('next_due_date')
      .order('insurer');
    this.loading.set(false);
    if (session !== this.session) return;
    if (error || !data) {
      this.error.set('Could not load your insurance policies.');
      return;
    }
    this.policies.set(data);
    this.loaded.set(true);
    this.refresher.markUpdated();
  }

  async save(row: InsurancePolicyInput, id?: string): Promise<WriteError> {
    const table = this.supabase.from('insurance_policies');
    const { error } = id
      ? await table.update(withoutPortfolio(row)).eq('id', id)
      : await table.insert(row);
    return this.afterWrite(error);
  }

  /** Saves only the dates, e.g. after a premium is paid or that is undone. */
  async setDates(id: string, dates: PremiumDates): Promise<WriteError> {
    const { next_due_date, end_date } = dates;
    const { error } = await this.supabase
      .from('insurance_policies')
      .update({ next_due_date, end_date })
      .eq('id', id);
    return this.afterWrite(error);
  }

  async remove(id: string): Promise<WriteError> {
    const { error } = await this.supabase.from('insurance_policies').delete().eq('id', id);
    return this.afterWrite(error);
  }

  private async afterWrite(error: { code?: string } | null): Promise<WriteError> {
    if (error) return writeErrorMessage(error);
    await this.load();
    return null;
  }
}
