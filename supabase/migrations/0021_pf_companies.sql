-- Employment dates belong to the company, not to each PF passbook row.
create table public.pf_companies (
  id            uuid primary key default gen_random_uuid(),
  owner_id      uuid not null default auth.uid() references auth.users(id) on delete cascade,
  portfolio_id  uuid not null references public.portfolios(id) on delete cascade,
  company       text not null check (length(btrim(company)) between 1 and 100),
  start_date    date not null,
  exit_date     date,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  unique (owner_id, portfolio_id, company),
  check (exit_date is null or exit_date >= start_date)
);

insert into public.pf_companies (owner_id, portfolio_id, company, start_date)
select owner_id, portfolio_id, company,
       min(coalesce(to_date(wage_year::text || '-' || wage_month, 'YYYY-Mon'), transaction_date))
from public.pf_entries
group by owner_id, portfolio_id, company;

create index pf_companies_owner_id_idx on public.pf_companies (owner_id);
create trigger t_pf_companies_touch before update on public.pf_companies
  for each row execute function public.touch_updated_at();

alter table public.pf_companies enable row level security;
create policy "owner_all" on public.pf_companies for all to authenticated
  using (owner_id = auth.uid()) with check (owner_id = auth.uid());

revoke all on public.pf_companies from public, anon;
grant select, insert, update, delete on public.pf_companies to authenticated;
grant all on public.pf_companies to service_role;

-- Imports and the existing Add first month flow automatically create the metadata row.
create function public.ensure_pf_company() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  insert into public.pf_companies (owner_id, portfolio_id, company, start_date)
  values (
    new.owner_id,
    new.portfolio_id,
    new.company,
    coalesce(to_date(new.wage_year::text || '-' || new.wage_month, 'YYYY-Mon'), new.transaction_date)
  )
  on conflict (owner_id, portfolio_id, company) do nothing;
  return new;
end;
$$;

revoke all on function public.ensure_pf_company() from public, anon, authenticated;

create trigger t_pf_entry_company before insert on public.pf_entries
  for each row execute function public.ensure_pf_company();
