-- One history column per market: india_stocks_value holds Indian stocks only (docs/DATA_MODEL.md).
alter table public.portfolio_snapshots
  rename column stocks_value to india_stocks_value;

-- Days recorded with a split held the total of both markets; take the US part out.
update public.portfolio_snapshots
   set india_stocks_value = india_stocks_value - us_stocks_value
 where us_stocks_value is not null;

-- Where us_stocks_value is null, the day was recorded before the split and india_stocks_value
-- still holds both markets together.
comment on column public.portfolio_snapshots.india_stocks_value is
  'Indian stocks in INR. Both markets together where us_stocks_value is null.';
comment on column public.portfolio_snapshots.us_stocks_value is
  'US stocks in INR. Null on days recorded before the markets were split.';
