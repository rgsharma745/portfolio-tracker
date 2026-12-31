import { Injectable, effect, inject, signal } from '@angular/core';
import { AuthService } from '../auth/auth.service';
import { Database, Tables } from '../db.types';
import { CamsService } from './cams.service';
import { KiteService } from './kite.service';
import { RefreshService } from './refresh.service';
import { SUPABASE } from './supabase.client';
import { WriteError, writeErrorMessage } from './write-error';

export type KiteAccount = Pick<
  Tables<'kite_accounts'>,
  'id' | 'account' | 'label' | 'api_key' | 'created_at'
>;
export type CamsInvestor = Pick<
  Tables<'cams_investors'>,
  | 'id'
  | 'investor'
  | 'label'
  | 'email'
  | 'gmail_email'
  | 'portfolio_id'
  | 'confirmation_text'
  | 'created_at'
> & { hasPan: boolean };

type Functions = Database['public']['Functions'];
/** Secrets left out keep their saved value; `p_id` is the row to change, or none to add one. */
export type KiteAccountInput = Functions['save_kite_account']['Args'];
export type CamsInvestorInput = Functions['save_cams_investor']['Args'];

/**
 * Settings › Connections: the Kite apps and CAMS investors. Their secrets are write-only: the
 * database keeps them in Supabase Vault and never returns them (docs/SECURITY.md).
 */
@Injectable({ providedIn: 'root' })
export class ConnectionsService {
  private readonly supabase = inject(SUPABASE);
  private readonly auth = inject(AuthService);
  private readonly refresher = inject(RefreshService);
  private readonly kite = inject(KiteService);
  private readonly cams = inject(CamsService);

  readonly kiteAccounts = signal<KiteAccount[]>([]);
  readonly camsInvestors = signal<CamsInvestor[]>([]);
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
        this.loaded.set(false);
        this.error.set(null);
      }
    });
  }

  async load(): Promise<void> {
    const session = this.session;
    const [kite, cams] = await Promise.all([
      this.supabase
        .from('kite_accounts')
        .select('id, account, label, api_key, created_at')
        .order('created_at'),
      this.supabase
        .from('cams_investors')
        .select(
          'id, investor, label, email, gmail_email, portfolio_id, confirmation_text, pan_secret_id, created_at',
        )
        .order('created_at'),
    ]);
    if (session !== this.session) return;
    if (kite.error || cams.error) {
      this.error.set('Could not load your connections.');
      return;
    }
    this.error.set(null);
    this.kiteAccounts.set(kite.data);
    this.camsInvestors.set(
      cams.data.map(({ pan_secret_id: pan, ...row }) => ({ ...row, hasPan: pan !== null })),
    );
    this.loaded.set(true);
  }

  async saveKite(input: KiteAccountInput): Promise<WriteError> {
    const { error } = await this.supabase.rpc('save_kite_account', input);
    return this.afterWrite(error, () => this.kite.loadAccounts());
  }

  async removeKite(id: string): Promise<WriteError> {
    const { error } = await this.supabase.from('kite_accounts').delete().eq('id', id);
    return this.afterWrite(error, () => this.kite.loadAccounts());
  }

  async saveCams(input: CamsInvestorInput): Promise<WriteError> {
    const { error } = await this.supabase.rpc('save_cams_investor', input);
    return this.afterWrite(error, () => this.cams.loadInvestors());
  }

  async removeCams(id: string): Promise<WriteError> {
    const { error } = await this.supabase.from('cams_investors').delete().eq('id', id);
    return this.afterWrite(error, () => this.cams.loadInvestors());
  }

  /** `reload` refreshes the choices in the sync dialogs, which come from the Worker. */
  private async afterWrite(
    error: { code?: string; message?: string } | null,
    reload: () => Promise<void>,
  ): Promise<WriteError> {
    // 22023: a message from migration 0057, written for the owner.
    if (error?.code === '22023' && error.message) return `${error.message}.`;
    if (error) return writeErrorMessage(error, 'This ID is already used.');
    await this.load();
    void reload();
    return null;
  }
}
