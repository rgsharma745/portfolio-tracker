-- Settings > Connections: each portfolio's INDmoney Client ID, at most one, for US stocks > Sync
-- from INDmoney. It names the account and is not a secret. The MPIN and the authenticator code are
-- typed for each sync and are never saved (docs/SECURITY.md).
create table public.indmoney_accounts (
  id            uuid primary key default gen_random_uuid(),
  owner_id      uuid not null default auth.uid() references auth.users(id) on delete cascade,
  portfolio_id  uuid not null unique,
  -- INDmoney does not document the format. Visible ASCII, because it is sent as a header.
  client_id     text not null check (client_id ~ '^[!-~]{1,128}$'),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  constraint indmoney_accounts_portfolio_fkey foreign key (owner_id, portfolio_id)
    references public.portfolios (owner_id, id) on delete cascade
);
create index indmoney_accounts_owner on public.indmoney_accounts (owner_id, portfolio_id);

create trigger t_indmoney_accounts_touch before update on public.indmoney_accounts
  for each row execute function public.touch_updated_at();

alter table public.indmoney_accounts enable row level security;
create policy "owner_all" on public.indmoney_accounts for all to authenticated
  using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));

revoke all on public.indmoney_accounts from public, anon, authenticated;
grant select, insert, update, delete on public.indmoney_accounts to authenticated;
grant all on public.indmoney_accounts to service_role;
