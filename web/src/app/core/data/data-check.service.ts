import { Injectable, inject, signal } from '@angular/core';
import { DataProblem, findDataProblems, parseUnmatchedCodes } from '../calc/data-check';
import { quoteKey } from '../calc/stocks';
import { SUPABASE } from './supabase.client';

/** Loads what the Data check needs; the rules live in core/calc/data-check.ts. */
@Injectable({ providedIn: 'root' })
export class DataCheckService {
  private readonly supabase = inject(SUPABASE);

  readonly problems = signal<DataProblem[]>([]);
  readonly loading = signal(false);
  readonly error = signal<string | null>(null);

  async load(): Promise<void> {
    this.loading.set(true);
    this.error.set(null);
    const db = this.supabase;
    const lastRun = (job: string) =>
      db
        .from('job_runs')
        .select('message')
        .eq('job', job)
        .order('started_at', { ascending: false })
        .limit(1)
        .maybeSingle();
    const results = await Promise.all([
      db.from('portfolios').select('id, name, is_active'),
      db.from('mf_holdings').select('id, scheme_name, scheme_code, portfolio_id').gt('units', 0),
      db.from('mf_nav_latest').select('scheme_code'),
      db.from('v_net_worth_positions').select('id, symbol, market, portfolio_id'),
      db.from('stock_price_latest').select('market, symbol'),
      db
        .from('v_equity_lots')
        .select('id, portfolio_id, security_id, grant_id, current_price')
        .gt('held_units', 0)
        .is('value_inr', null),
      db.from('equity_grants').select('id, label'),
      db
        .from('v_espp_lots')
        .select('id, portfolio_id, security_id, offering_id, current_price')
        .gt('held_units', 0)
        .is('value_inr', null),
      db.from('espp_offerings').select('id, label'),
      db.from('credit_cards').select('id, name, bill_day, due_day, portfolio_id, is_active'),
      lastRun('fetch_nav'),
      db.from('nps_holdings').select('id, account, scheme_name, scheme_code, units, portfolio_id'),
      db.from('nps_nav_latest').select('scheme_code'),
      lastRun('fetch_nps_nav'),
    ] as const);
    this.loading.set(false);

    const [
      portfolios,
      funds,
      navs,
      stocks,
      prices,
      lots,
      grants,
      esppLots,
      offerings,
      cards,
      navJob,
      nps,
      npsNavs,
      npsJob,
    ] = results;
    if (results.some((r) => r.error)) {
      this.error.set('Could not run the data check.');
      return;
    }
    this.problems.set(
      findDataProblems({
        portfolios: portfolios.data ?? [],
        mfHoldings: funds.data ?? [],
        navCodes: (navs.data ?? []).map((n) => n.scheme_code),
        unmatchedCodes: parseUnmatchedCodes(navJob.data?.message),
        npsHoldings: nps.data ?? [],
        npsNavCodes: (npsNavs.data ?? []).map((n) => n.scheme_code),
        npsUnmatchedCodes: parseUnmatchedCodes(npsJob.data?.message),
        stockHoldings: (stocks.data ?? []).filter(
          (s) => s.id !== null && s.symbol !== null && s.market !== null && s.portfolio_id !== null,
        ) as { id: string; symbol: string; market: string; portfolio_id: string }[],
        pricedSymbols: (prices.data ?? []).map((p) => quoteKey(p.market, p.symbol)),
        equityLots: [
          ...(lots.data ?? []).map((lot) => ({
            ...lot,
            label: grants.data?.find((g) => g.id === lot.grant_id)?.label ?? 'Employee equity lot',
          })),
          ...(esppLots.data ?? []).map((lot) => ({
            ...lot,
            label: offerings.data?.find((o) => o.id === lot.offering_id)?.label ?? 'ESPP lot',
          })),
        ],
        creditCards: cards.data ?? [],
      }),
    );
  }
}
