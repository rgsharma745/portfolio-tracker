import { Injectable, effect, inject, signal } from '@angular/core';
import { AuthService } from '../auth/auth.service';
import { Tables } from '../db.types';
import { RefreshService } from './refresh.service';
import { SUPABASE } from './supabase.client';

export type PortfolioSnapshot = Tables<'portfolio_snapshots'>;

/** Daily totals per portfolio (written by the snapshot job), for the history chart. */
@Injectable({ providedIn: 'root' })
export class SnapshotsService {
  private readonly supabase = inject(SUPABASE);
  private readonly auth = inject(AuthService);
  private readonly refresher = inject(RefreshService);

  readonly snapshots = signal<PortfolioSnapshot[]>([]);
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
        this.snapshots.set([]);
        this.error.set(null);
        this.loaded.set(false);
      }
    });
  }

  async load(): Promise<void> {
    this.loading.set(true);
    this.error.set(null);
    const session = this.session;
    const rows: PortfolioSnapshot[] = [];
    for (let offset = 0; ; offset += 500) {
      const { data, error } = await this.supabase
        .from('portfolio_snapshots')
        .select('*')
        .order('snap_date')
        .order('portfolio_id')
        .range(offset, offset + 499);
      if (error) {
        this.loading.set(false);
        if (session !== this.session) return;
        this.error.set('Could not load the history.');
        return;
      }
      rows.push(...data);
      if (data.length < 500) break;
    }
    this.loading.set(false);
    if (session !== this.session) return;
    this.snapshots.set(rows);
    this.loaded.set(true);
  }
}
