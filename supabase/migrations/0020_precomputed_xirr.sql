-- Precomputed XIRR for mutual funds and NPS (updated by the compute_xirr job after NAV refreshes).
-- Stores portfolio-wide ('all'), per-portfolio ('portfolio'), and per-position/account rows.

create table public.mf_xirr (
  id            uuid primary key default gen_random_uuid(),
  owner_id      uuid not null default auth.uid() references auth.users(id) on delete cascade,
  scope         text not null check (scope in ('all', 'portfolio', 'position')),
  portfolio_id  uuid references public.portfolios(id) on delete cascade,
  holding_id    uuid references public.mf_holdings(id) on delete cascade,
  xirr          numeric(12,6),
  live_xirr     numeric(12,6),
  as_of         date not null,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  check (
    (scope = 'all' and portfolio_id is null and holding_id is null)
    or (scope = 'portfolio' and portfolio_id is not null and holding_id is null)
    or (scope = 'position' and portfolio_id is not null and holding_id is not null)
  )
);

create unique index mf_xirr_all_uniq
  on public.mf_xirr (owner_id)
  where scope = 'all';
create unique index mf_xirr_portfolio_uniq
  on public.mf_xirr (owner_id, portfolio_id)
  where scope = 'portfolio';
create unique index mf_xirr_position_uniq
  on public.mf_xirr (owner_id, holding_id)
  where scope = 'position';

create trigger t_mf_xirr_touch before update on public.mf_xirr
  for each row execute function public.touch_updated_at();

create table public.nps_xirr (
  id            uuid primary key default gen_random_uuid(),
  owner_id      uuid not null default auth.uid() references auth.users(id) on delete cascade,
  scope         text not null check (scope in ('all', 'portfolio', 'account')),
  portfolio_id  uuid references public.portfolios(id) on delete cascade,
  account       text,
  xirr          numeric(12,6),
  as_of         date not null,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  check (
    (scope = 'all' and portfolio_id is null and account is null)
    or (scope = 'portfolio' and portfolio_id is not null and account is null)
    or (scope = 'account' and portfolio_id is not null and account is not null)
  )
);

create unique index nps_xirr_all_uniq
  on public.nps_xirr (owner_id)
  where scope = 'all';
create unique index nps_xirr_portfolio_uniq
  on public.nps_xirr (owner_id, portfolio_id)
  where scope = 'portfolio';
create unique index nps_xirr_account_uniq
  on public.nps_xirr (owner_id, portfolio_id, account)
  where scope = 'account';

create trigger t_nps_xirr_touch before update on public.nps_xirr
  for each row execute function public.touch_updated_at();

do $$
declare t text;
begin
  foreach t in array array['mf_xirr', 'nps_xirr']
  loop
    execute format('alter table public.%I enable row level security', t);
    execute format('create policy "owner_all" on public.%I for all to authenticated
                    using (owner_id = auth.uid()) with check (owner_id = auth.uid())', t);
    execute format('revoke all on public.%I from public, anon', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
    execute format('grant all on public.%I to service_role', t);
  end loop;
end $$;
