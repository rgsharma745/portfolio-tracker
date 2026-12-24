-- Schedule FA (docs/DATA_MODEL.md, "Schedule FA"): what the income tax return needs to report
-- foreign shares held in a calendar year. Entity details belong to the owner; past prices and
-- rates are shared market data, kept only for completed years and the tickers held.

alter table public.equity_securities
  add column country_name  text,
  add column country_code  text,
  add column address       text,
  add column zip_code      text,
  add column entity_nature text;

-- foreign_holdings is rebuilt from the trades and loses its row when a stock is fully sold, but
-- a stock sold during the year is still reported, so its details live here by ticker.
create table public.foreign_companies (
  id             uuid primary key default gen_random_uuid(),
  owner_id       uuid not null default auth.uid() references auth.users(id) on delete cascade,
  symbol         text not null check (symbol = upper(btrim(symbol)) and symbol <> ''),
  name           text,
  country_name   text,
  country_code   text,
  address        text,
  zip_code       text,
  entity_nature  text,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  unique (owner_id, symbol)
);

create trigger t_foreign_companies_touch before update on public.foreign_companies
  for each row execute function public.touch_updated_at();

alter table public.foreign_companies enable row level security;
create policy "owner_all" on public.foreign_companies for all to authenticated
  using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));

revoke all on public.foreign_companies from public, anon, authenticated;
grant select, insert, update, delete on public.foreign_companies to authenticated;
grant all on public.foreign_companies to service_role;

-- One row per ticker and calendar year. closes: {"YYYY-MM-DD": close as traded that day, USD}.
-- splits: [{"date": "YYYY-MM-DD", "ratio": new shares per old share}], every split known when the
-- job ran, including later years, so a close can be restated in today's shares.
create table public.fa_prices (
  symbol           text not null,
  year             smallint not null check (year between 1990 and 2200),
  closes           jsonb not null check (jsonb_typeof(closes) = 'object'),
  splits           jsonb not null default '[]' check (jsonb_typeof(splits) = 'array'),
  name             text,
  instrument_type  text,
  updated_at       timestamptz not null default now(),
  primary key (symbol, year)
);

-- One row per calendar year. rates: {"YYYY-MM-DD": INR per USD}. source 'sbi' is SBI's telegraphic
-- transfer buying rate; 'reference' is an estimate for years before that archive begins.
create table public.fa_rates (
  year        smallint primary key check (year between 1990 and 2200),
  rates       jsonb not null check (jsonb_typeof(rates) = 'object'),
  source      text not null check (source in ('sbi', 'reference')),
  updated_at  timestamptz not null default now()
);

create trigger t_fa_prices_touch before update on public.fa_prices
  for each row execute function public.touch_updated_at();
create trigger t_fa_rates_touch before update on public.fa_rates
  for each row execute function public.touch_updated_at();

alter table public.fa_prices enable row level security;
alter table public.fa_rates enable row level security;
create policy "authenticated_read" on public.fa_prices for select to authenticated using (true);
create policy "authenticated_read" on public.fa_rates for select to authenticated using (true);

revoke all on public.fa_prices, public.fa_rates from public, anon, authenticated;
grant select on public.fa_prices, public.fa_rates to authenticated;
grant all on public.fa_prices, public.fa_rates to service_role;

-- "Fetch prices and rates" on the Schedule FA page starts a job, with the same 30-minute lock.
alter table public.job_triggers drop constraint job_triggers_job_check;
alter table public.job_triggers add constraint job_triggers_job_check
  check (job in ('fetch_nav', 'fetch_prices', 'fetch_fa_data'));

-- As in 0024, except for the new job.
create or replace function public.claim_job_trigger(p_job text)
returns table (claimed boolean, claimed_at timestamptz, next_allowed_at timestamptz)
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_at  timestamptz;
begin
  if v_uid is null then
    raise exception 'Sign-in required' using errcode = '42501';
  end if;
  if p_job is null or p_job not in ('fetch_nav', 'fetch_prices', 'fetch_fa_data') then
    raise exception 'Unknown job' using errcode = '22023';
  end if;

  insert into public.job_triggers as t (job, triggered_at, triggered_by)
  values (p_job, now(), v_uid)
  on conflict (job) do update
    set triggered_at = excluded.triggered_at, triggered_by = excluded.triggered_by
    where t.triggered_at <= now() - interval '30 minutes'
  returning t.triggered_at into v_at;

  if v_at is not null then
    return query select true, v_at, v_at + interval '30 minutes';
  else
    return query
      select false, t.triggered_at, t.triggered_at + interval '30 minutes'
      from public.job_triggers t where t.job = p_job;
  end if;
end $$;
