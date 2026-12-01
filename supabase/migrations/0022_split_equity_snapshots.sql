-- Keep RSU/ESOP and delivered ESPP shares as separate history series.
-- Existing rows cannot be split retrospectively because market prices are latest-only;
-- their former combined value is preserved as RSU/ESOP and ESPP starts at zero.
alter table public.portfolio_snapshots
  rename column employee_equity_value to rsu_esop_value;

alter table public.portfolio_snapshots
  add column espp_value numeric(18, 2) not null default 0;
