-- US stocks > Sync from INDmoney also saves the cash in the account. It is one latest-only figure
-- per portfolio, used as the wallet balance until the portfolio's wallet or trades next change:
-- from then on the balance is worked out from those entries again, so cash is never counted twice.
alter table public.portfolios add column us_cash numeric(18,4);
comment on column public.portfolios.us_cash is
  'USD cash read from the broker. Replaces the balance worked out from the US ledger while set.';

create or replace view public.v_foreign_wallet_balances with (security_invoker = true) as
  select p.owner_id, p.id as portfolio_id, 'USD'::text as currency, p.us_cash::numeric as balance
  from public.portfolios p
  where p.us_cash is not null
  union all
  select m.owner_id, m.portfolio_id, m.currency, sum(m.delta) as balance
  from (
    select w.owner_id, w.portfolio_id, w.currency,
      case when w.side = 'withdrawal' then -w.amount else w.amount end as delta
    from public.foreign_wallet_movements w
    union all
    select t.owner_id, t.portfolio_id, t.currency,
      case when t.side = 'sell' then t.amount else -t.amount end - t.commission as delta
    from public.foreign_trades t
  ) m
  where not exists (
    select 1 from public.portfolios p where p.id = m.portfolio_id and p.us_cash is not null
  )
  group by m.owner_id, m.portfolio_id, m.currency;

create function public.clear_us_cash()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  -- A restore writes with the service role, which has no user, and brings back both as they were.
  if auth.uid() is not null then
    update public.portfolios p set us_cash = null
    where p.id = coalesce(new.portfolio_id, old.portfolio_id) and p.us_cash is not null;
  end if;
  return null;
end;
$$;
revoke all on function public.clear_us_cash() from public, anon, authenticated;

create trigger t_foreign_wallet_clear_cash
  after insert or update or delete on public.foreign_wallet_movements
  for each row execute function public.clear_us_cash();
create trigger t_foreign_trades_clear_cash
  after insert or update or delete on public.foreign_trades
  for each row execute function public.clear_us_cash();

drop function public.import_us_holdings(uuid, jsonb, uuid[]);
create function public.import_us_holdings(
  target_portfolio uuid,
  holdings jsonb,
  delete_ids uuid[],
  cash numeric default null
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

  -- Unknown cash leaves the saved balance as it was; it is never read as zero.
  if cash is not null then
    update public.portfolios p set us_cash = cash
    where p.id = target_portfolio and p.owner_id = owner;
  end if;
  return deleted;
end;
$$;

revoke all on function public.import_us_holdings(uuid, jsonb, uuid[], numeric) from public, anon;
grant execute on function public.import_us_holdings(uuid, jsonb, uuid[], numeric) to authenticated;
