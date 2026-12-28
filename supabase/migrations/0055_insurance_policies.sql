-- Insurance policies: one row per policy with its next premium date (docs/DATA_MODEL.md,
-- "Insurance policies"). Latest state only: paying a premium moves next_due_date forward and
-- keeps no history. Not part of net worth or the daily snapshot.

create table public.insurance_policies (
  id                uuid primary key default gen_random_uuid(),
  owner_id          uuid not null default auth.uid() references auth.users(id) on delete cascade,
  portfolio_id      uuid not null references public.portfolios(id) on delete cascade,
  policy_type       text not null
                    check (policy_type in ('term','savings','health','vehicle','other')),
  insurer           text not null check (length(trim(insurer)) between 1 and 60),
  plan_name         text check (length(trim(plan_name)) between 1 and 80),
  policy_number     text check (length(trim(policy_number)) between 1 and 40),
  cover_amount      numeric(16,2) check (cover_amount > 0),
  premium           numeric(14,2) not null check (premium > 0),
  premium_frequency text not null default 'yearly'
                    check (premium_frequency in ('monthly','quarterly','half_yearly','yearly','one_time')),
  start_date        date not null,
  -- Null when no premium is left: a one-time premium, or every premium is paid.
  next_due_date     date check (next_due_date >= start_date),
  last_premium_date date check (last_premium_date >= start_date),
  end_date          date check (end_date > start_date),
  maturity_amount   numeric(16,2) check (maturity_amount > 0),
  nominee           text check (length(trim(nominee)) between 1 and 80),
  notes             text check (length(notes) <= 500),
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  -- Third-party vehicle cover has no single amount; life and health cover always do.
  constraint insurance_policies_cover
    check (cover_amount is not null or policy_type in ('vehicle','other')),
  constraint insurance_policies_one_time
    check (premium_frequency <> 'one_time' or (next_due_date is null and last_premium_date is null)),
  constraint insurance_policies_last_premium
    check (next_due_date <= last_premium_date),
  constraint insurance_policies_maturity
    check (maturity_amount is null or policy_type = 'savings')
);
create index insurance_policies_owner_due_idx
  on public.insurance_policies (owner_id, next_due_date);
create index insurance_policies_portfolio_idx on public.insurance_policies (portfolio_id);
create trigger t_insurance_policies_touch before update on public.insurance_policies
  for each row execute function public.touch_updated_at();
alter table public.insurance_policies enable row level security;
create policy "owner_all" on public.insurance_policies for all to authenticated
  using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));
revoke all on public.insurance_policies from public, anon;
grant select, insert, update, delete on public.insurance_policies to authenticated;
grant all on public.insurance_policies to service_role;
