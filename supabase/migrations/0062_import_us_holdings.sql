-- Sync from INDmoney can save holdings for a portfolio that has no US trades yet.

-- US shares can be fractions with nine decimals. Both views read the column, so they are rebuilt
-- unchanged around it.
drop view public.v_stock_positions;
drop view public.v_stock_holdings;

alter table public.stock_holdings alter column quantity type numeric(24, 9);

create view public.v_stock_holdings with (security_invoker = true) as
select h.id, h.owner_id, h.portfolio_id, h.market, h.symbol, h.name, h.currency, h.quantity,
       h.avg_price, h.invested, h.created_at, h.updated_at,
       p.close as last_close,
       p.price_date,
       coalesce(p.prev_close, p.close) as prev_close,
       h.quantity * p.close as current_value,
       h.quantity * p.close - h.invested as pl,
       h.quantity * (p.close - coalesce(p.prev_close, p.close)) as day_change
from public.stock_holdings h
left join public.stock_price_latest p on p.market = h.market and p.symbol = h.symbol;

create view public.v_stock_positions with (security_invoker = true) as
select id, owner_id, portfolio_id, market, symbol, name, currency, quantity, avg_price,
       invested, created_at, updated_at, null::numeric as buy_commission
from public.stock_holdings
union all
select id, owner_id, portfolio_id, market, symbol, null::text as name, currency, quantity, avg_price,
       invested, created_at, updated_at, buy_commission
from public.foreign_holdings;

revoke all on public.v_stock_holdings, public.v_stock_positions
  from public, anon, authenticated, service_role;
grant select on public.v_stock_holdings, public.v_stock_positions to authenticated, service_role;

-- Applies reviewed holdings and explicit removals in one transaction under the caller's RLS.
-- Refused once the portfolio has US trades: its holdings come from those, so these would be counted
-- twice. write_foreign_ledger locks the same portfolio row, so a trade cannot slip in between.
create function public.import_us_holdings(
  target_portfolio uuid,
  holdings jsonb,
  delete_ids uuid[]
)
returns integer
language plpgsql
security invoker
set search_path = ''
as $$
declare
  owner uuid := auth.uid();
  deleted integer;
begin
  perform 1
  from public.portfolios p
  where p.id = target_portfolio and p.owner_id = owner and p.is_active
  for no key update;
  if not found then
    raise exception 'Choose an active portfolio' using errcode = '42501';
  end if;

  if exists (select 1 from public.foreign_trades t where t.portfolio_id = target_portfolio)
    or exists (select 1 from public.foreign_holdings f where f.portfolio_id = target_portfolio) then
    -- PostgREST answers PT409 with HTTP 409.
    raise exception 'This portfolio has US trades' using errcode = 'PT409';
  end if;

  if pg_catalog.jsonb_typeof(holdings) is distinct from 'array' then
    raise exception 'Expected an array of holdings' using errcode = '22023';
  end if;
  if pg_catalog.jsonb_array_length(holdings) = 0 then
    raise exception 'Expected at least one holding' using errcode = '22023';
  end if;
  if exists (
    select 1 from pg_catalog.jsonb_to_recordset(holdings) as h(quantity numeric, avg_price numeric)
    where h.quantity is null or h.quantity <= 0 or h.avg_price is null or h.avg_price < 0
  ) then
    raise exception 'Expected shares and an average price' using errcode = '23514';
  end if;

  if (select count(*) <> count(distinct h.symbol)
      from pg_catalog.jsonb_to_recordset(holdings) as h(symbol text)) then
    raise exception 'Expected one holding per symbol' using errcode = '22023';
  end if;

  insert into public.stock_holdings
    (owner_id, portfolio_id, market, currency, symbol, quantity, avg_price, invested)
  select owner, target_portfolio, 'US', 'USD', h.symbol, h.quantity, h.avg_price, h.invested
  from pg_catalog.jsonb_to_recordset(holdings)
    as h(symbol text, quantity numeric, avg_price numeric, invested numeric)
  on conflict (owner_id, portfolio_id, market, symbol) do update
    set quantity = excluded.quantity, avg_price = excluded.avg_price, invested = excluded.invested;

  delete from public.stock_holdings s
  where s.owner_id = owner and s.portfolio_id = target_portfolio and s.market = 'US'
    and s.id = any(delete_ids)
    and not exists (
      select 1 from pg_catalog.jsonb_array_elements(holdings) as h(row)
      where h.row ->> 'symbol' = s.symbol
    );
  get diagnostics deleted = row_count;
  return deleted;
end;
$$;

revoke all on function public.import_us_holdings(uuid, jsonb, uuid[]) from public, anon;
grant execute on function public.import_us_holdings(uuid, jsonb, uuid[]) to authenticated;
