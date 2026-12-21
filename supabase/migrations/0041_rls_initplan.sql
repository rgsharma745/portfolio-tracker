-- Supabase Performance Advisor (auth_rls_initplan): evaluate auth.uid() once per query
-- instead of once per row. Wrapping it in a scalar subquery lets Postgres plan it as an
-- InitPlan. Who can read or write each row is unchanged.

alter policy "owner_all" on public.portfolios
  using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));
alter policy "owner_all" on public.mf_holdings
  using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));
alter policy "owner_all" on public.stock_holdings
  using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));
alter policy "owner_all" on public.savings_accounts
  using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));
alter policy "owner_all" on public.credit_cards
  using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));
alter policy "owner_all" on public.card_bills
  using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));
alter policy "owner_all" on public.portfolio_snapshots
  using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));
alter policy "owner_all" on public.settings
  using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));
alter policy "owner_all" on public.pf_entries
  using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));
alter policy "owner_all" on public.pf_companies
  using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));
alter policy "owner_all" on public.ppf_entries
  using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));
alter policy "owner_all" on public.nps_holdings
  using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));
alter policy "owner_all" on public.nps_contributions
  using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));
alter policy "owner_all" on public.fixed_deposits
  using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));
alter policy "owner_all" on public.dividends
  using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));
alter policy "owner_all" on public.mf_transactions
  using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));
alter policy "owner_all" on public.mf_xirr
  using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));
alter policy "owner_all" on public.nps_xirr
  using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));
