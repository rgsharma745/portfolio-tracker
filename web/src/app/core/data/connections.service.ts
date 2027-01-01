import { Injectable, computed, effect, inject, signal } from '@angular/core';
import { AuthService } from '../auth/auth.service';
import { Database, Tables } from '../db.types';
import { PortfolioService } from './portfolio.service';
import { RefreshService } from './refresh.service';
import { SUPABASE } from './supabase.client';
import { WriteError, writeErrorMessage } from './write-error';

export type KiteAccount = Pick<Tables<'kite_accounts'>, 'id' | 'portfolio_id' | 'api_key'>;
export type IndmoneyAccount = Pick<
  Tables<'indmoney_accounts'>,
  'id' | 'portfolio_id' | 'client_id'
>;
export type CamsInvestor = Pick<
  Tables<'cams_investors'>,
  'id' | 'portfolio_id' | 'email' | 'gmail_email' | 'confirmation_text'
> & { hasPan: boolean };

type Functions = Database['public']['Functions'];
/** Adds the portfolio's connection or changes it. Secrets left out keep their saved value. */
export type KiteAccountInput = Functions['save_kite_account']['Args'];
export type CamsInvestorInput = Functions['save_cams_investor']['Args'];
export type IndmoneyAccountInput = Pick<Tables<'indmoney_accounts'>, 'portfolio_id' | 'client_id'>;

/**
 * Settings › Connections: each portfolio's Zerodha account, CAMS investor and INDmoney Client ID, at
 * most one of each. The Client ID is not a secret. The others' secrets are write-only: the database keeps them in Supabase Vault and never returns them
 * (docs/SECURITY.md).
 */
@Injectable({ providedIn: 'root' })
export class ConnectionsService {
  private readonly supabase = inject(SUPABASE);
  private readonly auth = inject(AuthService);
  private readonly refresher = inject(RefreshService);
  private readonly portfolios = inject(PortfolioService);

  readonly kiteAccounts = signal<KiteAccount[]>([]);
  readonly camsInvestors = signal<CamsInvestor[]>([]);
  readonly indmoneyAccounts = signal<IndmoneyAccount[]>([]);
  /** Portfolios Sync from Kite and Sync from CAMS offer: connected, active and in the switcher's scope. */
  readonly kitePortfolios = computed(() => this.connected(this.kiteAccounts()));
  readonly camsPortfolios = computed(() => this.connected(this.camsInvestors()));
  readonly indmoneyPortfolios = computed(() => this.connected(this.indmoneyAccounts()));
  readonly loaded = signal(false);
  readonly error = signal<string | null>(null);
  /** Bumped on sign-out so a load still in flight does not bring the data back. */
  private session = 0;

  constructor() {
    effect(() => {
      this.refresher.tick();
      if (this.auth.isSignedIn()) {
        void this.refresher.track(this.load());
      } else {
        this.session++;
        this.kiteAccounts.set([]);
        this.camsInvestors.set([]);
        this.indmoneyAccounts.set([]);
        this.loaded.set(false);
        this.error.set(null);
      }
    });
  }

  private connected(rows: { portfolio_id: string }[]): { label: string; value: string }[] {
    const scope = this.portfolios.scope();
    return this.portfolios
      .active()
      .filter(({ id }) => scope === null || id === scope)
      .filter(({ id }) => rows.some((row) => row.portfolio_id === id))
      .map(({ id, name }) => ({ label: name, value: id }));
  }

  async load(): Promise<void> {
    const session = this.session;
    const [kite, cams, indmoney] = await Promise.all([
      this.supabase.from('kite_accounts').select('id, portfolio_id, api_key').order('created_at'),
      this.supabase
        .from('cams_investors')
        .select('id, portfolio_id, email, gmail_email, confirmation_text, pan_secret_id')
        .order('created_at'),
      this.supabase
        .from('indmoney_accounts')
        .select('id, portfolio_id, client_id')
        .order('created_at'),
    ]);
    if (session !== this.session) return;
    if (kite.error || cams.error || indmoney.error) {
      this.error.set('Could not load your connections.');
      return;
    }
    this.error.set(null);
    this.kiteAccounts.set(kite.data);
    this.camsInvestors.set(
      cams.data.map(({ pan_secret_id: pan, ...row }) => ({ ...row, hasPan: pan !== null })),
    );
    this.indmoneyAccounts.set(indmoney.data);
    this.loaded.set(true);
  }

  async saveKite(input: KiteAccountInput): Promise<WriteError> {
    const { error } = await this.supabase.rpc('save_kite_account', input);
    return this.afterWrite(error);
  }

  async removeKite(id: string): Promise<WriteError> {
    const { error } = await this.supabase.from('kite_accounts').delete().eq('id', id);
    return this.afterWrite(error);
  }

  async saveCams(input: CamsInvestorInput): Promise<WriteError> {
    const { error } = await this.supabase.rpc('save_cams_investor', input);
    return this.afterWrite(error);
  }

  async removeCams(id: string): Promise<WriteError> {
    const { error } = await this.supabase.from('cams_investors').delete().eq('id', id);
    return this.afterWrite(error);
  }

  /** Adds the portfolio's Client ID or replaces it. */
  async saveIndmoney(input: IndmoneyAccountInput): Promise<WriteError> {
    const { error } = await this.supabase
      .from('indmoney_accounts')
      .upsert(input, { onConflict: 'portfolio_id' });
    return this.afterWrite(error);
  }

  async removeIndmoney(id: string): Promise<WriteError> {
    const { error } = await this.supabase.from('indmoney_accounts').delete().eq('id', id);
    return this.afterWrite(error);
  }

  private async afterWrite(error: { code?: string; message?: string } | null): Promise<WriteError> {
    // 22023: a message from migration 0058, written for the owner.
    if (error?.code === '22023' && error.message) return `${error.message}.`;
    if (error) return writeErrorMessage(error);
    await this.load();
    return null;
  }
}
