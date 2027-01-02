-- Indian stock trades (docs/DATA_MODEL.md, "Indian stock trades"). One row per executed buy or
-- sell. A ledger by the owner's explicit choice (AGENTS.md rule 5). It sits beside
-- stock_holdings: trades never change holdings, totals or snapshots.

create table public.stock_trades (
  id            uuid primary key default gen_random_uuid(),
  owner_id      uuid not null default auth.uid() references auth.users(id) on delete cascade,
  portfolio_id  uuid not null,
  symbol        text not null check (symbol ~ '^[A-Z0-9][A-Z0-9.&_-]{0,24}$'),
  entry_date    date not null,
  side          text not null check (side in ('buy', 'sell')),
  quantity      numeric(18,4) not null check (quantity > 0),
  price         numeric(18,4) not null check (price >= 0),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  -- Bonus shares and splits are buys at zero; nothing is sold for nothing.
  constraint stock_trades_sell_price check (side = 'buy' or price > 0),
  constraint stock_trades_portfolio_fkey foreign key (owner_id, portfolio_id)
    references public.portfolios (owner_id, id) on delete cascade
);

-- No unique key: an order filled in parts gives equal rows.
create index stock_trades_owner_date_idx on public.stock_trades (owner_id, entry_date);
create index stock_trades_portfolio_idx on public.stock_trades (owner_id, portfolio_id);

create trigger t_stock_trades_touch before update on public.stock_trades
  for each row execute function public.touch_updated_at();

alter table public.stock_trades enable row level security;
create policy "owner_all" on public.stock_trades for all to authenticated
  using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));

revoke all on public.stock_trades from public, anon;
grant select, insert, update, delete on public.stock_trades to authenticated;
grant all on public.stock_trades to service_role;
