-- Let the history chart show Indian and US stocks separately (docs/DATA_MODEL.md).
-- stocks_value stays the total of both markets; Indian stocks are the difference.
-- Null means the split was not recorded: past prices are not kept, so older days cannot be split,
-- and a zero would draw a false jump. The table's RLS policies already cover the new column.
alter table public.portfolio_snapshots
  add column us_stocks_value numeric(18, 2);

-- A day without any stocks has none in either market.
update public.portfolio_snapshots set us_stocks_value = 0 where stocks_value = 0;
