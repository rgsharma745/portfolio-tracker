-- Record the invested cost beside the value, so the history chart can show both
-- (docs/DATA_MODEL.md). Null means not recorded: earlier days have no stored cost.
-- The table's RLS policies already cover the new columns.
alter table public.portfolio_snapshots
  add column mf_invested numeric(18, 2),
  add column india_stocks_invested numeric(18, 2),
  add column us_stocks_invested numeric(18, 2),
  add column espp_invested numeric(18, 2);
