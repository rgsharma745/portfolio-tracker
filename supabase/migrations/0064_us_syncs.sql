-- US stocks > Sync from INDmoney can keep its own copy of a portfolio's holdings and cash beside the
-- trades. Only the latest sync is kept. While a portfolio has one, net worth uses it; the trades stay
-- as they are for the From trades view and Schedule FA.
create table public.us_syncs (
  id            uuid primary key default gen_random_uuid(),
  owner_id      uuid not null default auth.uid() references auth.users(id) on delete cascade,
  portfolio_id  uuid not null unique,
  -- Null when INDmoney's cash could not be read: unknown, never zero.
  cash          numeric(18,4),
  synced_at     timestamptz not null default now(),
  unique (owner_id, portfolio_id),
  constraint us_syncs_portfolio_fkey foreign key (owner_id, portfolio_id)
    references public.portfolios (owner_id, id) on delete cascade
);

create table public.us_sync_holdings (
  id            uuid primary key default gen_random_uuid(),
  owner_id      uuid not null default auth.uid() references auth.users(id) on delete cascade,
  portfolio_id  uuid not null,
  symbol        text not null check (symbol <> ''),
  quantity      numeric(24,9) not null check (quantity > 0),
  avg_price     numeric(18,4) not null check (avg_price >= 0),
  invested      numeric(18,2) not null check (invested >= 0),
  unique (portfolio_id, symbol),
  constraint us_sync_holdings_sync_fkey foreign key (owner_id, portfolio_id)
    references public.us_syncs (owner_id, portfolio_id) on delete cascade
);
create index us_sync_holdings_owner on public.us_sync_holdings (owner_id, portfolio_id);

alter table public.us_syncs enable row level security;
create policy "owner_all" on public.us_syncs for all to authenticated
  using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));
alter table public.us_sync_holdings enable row level security;
create policy "owner_all" on public.us_sync_holdings for all to authenticated
  using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));

revoke all on public.us_syncs, public.us_sync_holdings from public, anon, authenticated;
grant select, insert, update, delete on public.us_syncs, public.us_sync_holdings to authenticated;
grant all on public.us_syncs, public.us_sync_holdings to service_role;

-- What counts towards totals. v_stock_positions and v_foreign_wallet_balances keep describing the
-- trades and wallet entries, because the ledger's previews read them.
create view public.v_net_worth_positions with (security_invoker = true) as
select p.id, p.owner_id, p.portfolio_id, p.market, p.symbol, p.name, p.currency, p.quantity,
       p.avg_price, p.invested, p.created_at, p.updated_at, p.buy_commission, false as synced
from public.v_stock_positions p
where p.market <> 'US'
   or not exists (select 1 from public.us_syncs s where s.portfolio_id = p.portfolio_id)
union all
select h.id, h.owner_id, h.portfolio_id, 'US'::text as market, h.symbol, null::text as name,
       'USD'::text as currency, h.quantity, h.avg_price, h.invested, s.synced_at as created_at,
       s.synced_at as updated_at, null::numeric as buy_commission, true as synced
from public.us_sync_holdings h
join public.us_syncs s on s.portfolio_id = h.portfolio_id;

create view public.v_net_worth_wallets with (security_invoker = true) as
select b.owner_id, b.portfolio_id, b.currency, b.balance
from public.v_foreign_wallet_balances b
where not exists (
  select 1 from public.us_syncs s where s.portfolio_id = b.portfolio_id and s.cash is not null
)
union all
select s.owner_id, s.portfolio_id, 'USD'::text as currency, s.cash::numeric as balance
from public.us_syncs s
where s.cash is not null;

revoke all on public.v_net_worth_positions, public.v_net_worth_wallets
  from public, anon, authenticated, service_role;
grant select on public.v_net_worth_positions, public.v_net_worth_wallets
  to authenticated, service_role;

-- Replaces the portfolio's saved sync in one transaction under the caller's RLS. It is a complete
-- picture of the account, so a list that is empty or has an unusable row is refused, not trimmed.
create function public.save_us_sync(
  target_portfolio uuid,
  holdings jsonb,
  cash numeric default null
)
returns timestamptz
language plpgsql
security invoker
set search_path = ''
as $$
declare
  owner uuid := auth.uid();
  saved_at timestamptz;
begin
  perform 1
  from public.portfolios p
  where p.id = target_portfolio and p.owner_id = owner and p.is_active
  for no key update;
  if not found then
    raise exception 'Choose an active portfolio' using errcode = '42501';
  end if;

  if pg_catalog.jsonb_typeof(holdings) is distinct from 'array' then
    raise exception 'Expected an array of holdings' using errcode = '22023';
  end if;
  if pg_catalog.jsonb_array_length(holdings) = 0 then
    raise exception 'Expected at least one holding' using errcode = '22023';
  end if;

  -- Unknown cash keeps the amount saved by an earlier sync.
  insert into public.us_syncs as s (owner_id, portfolio_id, cash)
  values (owner, target_portfolio, save_us_sync.cash)
  on conflict (portfolio_id) do update
    set cash = coalesce(excluded.cash, s.cash), synced_at = now()
  returning s.synced_at into saved_at;

  delete from public.us_sync_holdings h
  where h.owner_id = owner and h.portfolio_id = target_portfolio;
  insert into public.us_sync_holdings
    (owner_id, portfolio_id, symbol, quantity, avg_price, invested)
  select owner, target_portfolio, h.symbol, h.quantity, h.avg_price, h.invested
  from pg_catalog.jsonb_to_recordset(holdings)
    as h(symbol text, quantity numeric, avg_price numeric, invested numeric);
  return saved_at;
end;
$$;

revoke all on function public.save_us_sync(uuid, jsonb, numeric) from public, anon;
grant execute on function public.save_us_sync(uuid, jsonb, numeric) to authenticated;
