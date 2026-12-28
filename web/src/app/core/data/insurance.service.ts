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

const PAID_ALREADY =
  'This premium is already in the payments. Edit the policy to change the next premium date.';

export type InsurancePayment = Tables<'insurance_payments'>;
export type InsurancePaymentInput = Omit<TablesInsert<'insurance_payments'>, 'owner_id' | 'id'>;

/** Insurance policies and their payments (docs/DATA_MODEL.md, "Insurance policies"). */
@Injectable({ providedIn: 'root' })
export class InsuranceService {
  private readonly supabase = inject(SUPABASE);
  private readonly auth = inject(AuthService);
  private readonly refresher = inject(RefreshService);

  readonly policies = signal<InsurancePolicy[]>([]);
  /** Premiums paid, newest first. */
  readonly payments = signal<InsurancePayment[]>([]);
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
        this.payments.set([]);
        this.error.set(null);
        this.loaded.set(false);
      }
    });
  }

  async load(): Promise<void> {
    this.loading.set(true);
    this.error.set(null);
    const session = this.session;
    const [policies, payments] = await Promise.all([
      this.supabase.from('insurance_policies').select('*').order('next_due_date').order('insurer'),
      this.loadPayments(),
    ]);
    this.loading.set(false);
    if (session !== this.session) return;
    if (policies.error || !policies.data || !payments) {
      this.error.set('Could not load your insurance policies.');
      return;
    }
    this.policies.set(policies.data);
    this.payments.set(payments);
    this.loaded.set(true);
    this.refresher.markUpdated();
  }

  /** The API returns at most 1,000 rows, so read in pages (`id` keeps their order stable). */
  private async loadPayments(): Promise<InsurancePayment[] | null> {
    const rows: InsurancePayment[] = [];
    const pageSize = 500;
    for (let offset = 0; ; offset += pageSize) {
      const { data, error } = await this.supabase
        .from('insurance_payments')
        .select('*')
        .order('paid_on', { ascending: false })
        .order('id')
        .range(offset, offset + pageSize - 1);
      if (error || !data) return null;
      rows.push(...data);
      if (data.length < pageSize) return rows;
    }
  }

  async save(row: InsurancePolicyInput, id?: string): Promise<WriteError> {
    const table = this.supabase.from('insurance_policies');
    const { error } = id
      ? await table.update(withoutPortfolio(row)).eq('id', id)
      : await table.insert(row);
    return this.afterWrite(error);
  }

  /**
   * Mark paid: records the premium that is due and moves the policy to `dates`, both or
   * neither. Returns the payment's id, which {@link undoPremium} takes.
   */
  async payPremium(
    policy: InsurancePolicy,
    paid: Pick<InsurancePayment, 'paid_on' | 'amount'>,
    dates: PremiumDates,
  ): Promise<{ error: WriteError; paymentId: string | null }> {
    if (policy.next_due_date === null) return { error: 'No premium is due.', paymentId: null };
    const { data, error } = await this.supabase.rpc('pay_insurance_premium', {
      p_policy: policy.id,
      p_due: policy.next_due_date,
      p_paid_on: paid.paid_on,
      p_amount: paid.amount,
      p_next_due: dates.next_due_date ?? undefined,
      p_end: dates.end_date ?? undefined,
    });
    return { error: await this.afterWrite(error, PAID_ALREADY), paymentId: data };
  }

  /** Removes a payment made by {@link payPremium} and puts back the policy's dates. */
  async undoPremium(paymentId: string, endDate: string | null): Promise<WriteError> {
    const { error } = await this.supabase.rpc('undo_insurance_premium', {
      p_payment: paymentId,
      p_end: endDate ?? undefined,
    });
    return this.afterWrite(error);
  }

  async addPayments(rows: InsurancePaymentInput[]): Promise<WriteError> {
    const { error } = await this.supabase.from('insurance_payments').insert(rows);
    return this.afterWrite(
      error,
      rows.length === 1
        ? 'Another payment is already recorded for this premium.'
        : 'One of these premiums is already recorded.',
    );
  }

  async updatePayment(
    id: string,
    change: Pick<InsurancePayment, 'paid_on' | 'amount' | 'due_date'>,
  ): Promise<WriteError> {
    const { error } = await this.supabase.from('insurance_payments').update(change).eq('id', id);
    return this.afterWrite(error, 'Another payment is already recorded for this premium.');
  }

  async removePayment(id: string): Promise<WriteError> {
    const { error } = await this.supabase.from('insurance_payments').delete().eq('id', id);
    return this.afterWrite(error);
  }

  async remove(id: string): Promise<WriteError> {
    const { error } = await this.supabase.from('insurance_policies').delete().eq('id', id);
    return this.afterWrite(error);
  }

  private async afterWrite(
    error: { code?: string; message?: string } | null,
    duplicate?: string,
  ): Promise<WriteError> {
    // Raised by the payment functions, already worded for the owner.
    if (error?.code === 'P0001' && error.message) return error.message;
    if (error) return writeErrorMessage(error, duplicate);
    await this.load();
    return null;
  }
}
