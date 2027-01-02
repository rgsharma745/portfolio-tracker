-- Trade symbols the owner has mapped to the symbol in the holdings (docs/DATA_MODEL.md, "Stock
-- trades"), for a stock renamed since it was traded. One set per login: a company's symbol is the
-- same in every portfolio. Trades keep the symbol they were saved with.

create table public.stock_symbol_map (
  id              uuid primary key default gen_random_uuid(),
  owner_id        uuid not null default auth.uid() references auth.users(id) on delete cascade,
  trade_symbol    text not null check (trade_symbol ~ '^[A-Z0-9][A-Z0-9.&_-]{0,24}$'),
  holding_symbol  text not null check (holding_symbol ~ '^[A-Z0-9][A-Z0-9.&_-]{0,24}$'),
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  constraint stock_symbol_map_differs check (trade_symbol <> holding_symbol),
  constraint stock_symbol_map_trade_key unique (owner_id, trade_symbol)
);

create trigger t_stock_symbol_map_touch before update on public.stock_symbol_map
  for each row execute function public.touch_updated_at();

alter table public.stock_symbol_map enable row level security;
create policy "owner_all" on public.stock_symbol_map for all to authenticated
  using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));

revoke all on public.stock_symbol_map from public, anon;
grant select, insert, update, delete on public.stock_symbol_map to authenticated;
grant all on public.stock_symbol_map to service_role;
