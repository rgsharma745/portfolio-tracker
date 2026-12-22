-- Mutual Funds › Sync from CAMS (docs/ARCHITECTURE.md, "CAMS").
-- One latest-only row per owner and investor: the queue the CAMS job reads and the parsed
-- statement waiting for review. This is staging, not a ledger: the preview is cleared on import.
-- The owner reads the row; every write goes through the functions below or the service role.

create table public.cams_syncs (
  id                 uuid primary key default gen_random_uuid(),
  owner_id           uuid not null references auth.users(id) on delete cascade,
  investor           text not null check (investor ~ '^[A-Za-z0-9_-]{1,32}$'),
  portfolio_id       uuid not null references public.portfolios(id) on delete cascade,
  -- Changes with every request, so a job still working on an older one cannot write here.
  request_id         uuid not null default gen_random_uuid(),
  from_date          date not null,
  to_date            date not null,
  status             text not null default 'queued'
                     check (status in ('queued', 'requesting', 'waiting', 'ready', 'imported', 'failed')),
  message            text,
  started_at         timestamptz not null default now(),
  requested_at       timestamptz,
  preview            jsonb,
  last_imported_at   timestamptz,
  last_portfolio_id  uuid references public.portfolios(id) on delete set null,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  unique (owner_id, investor),
  check (from_date <= to_date),
  check (status <> 'ready' or preview is not null)
);

create index cams_syncs_portfolio on public.cams_syncs (portfolio_id);
create index cams_syncs_last_portfolio on public.cams_syncs (last_portfolio_id);

create trigger t_cams_syncs_touch before update on public.cams_syncs
  for each row execute function public.touch_updated_at();

alter table public.cams_syncs enable row level security;
create policy "owner_read" on public.cams_syncs for select to authenticated
  using (owner_id = (select auth.uid()));

revoke all on public.cams_syncs from public, anon, authenticated;
grant select on public.cams_syncs to authenticated;
grant all on public.cams_syncs to service_role;

-- Queues a statement request. claimed = false: this investor's last run started under 30 minutes ago.
create function public.request_cams_sync(p_investor text, p_portfolio uuid, p_from_date date)
returns table (claimed boolean, next_allowed_at timestamptz)
language plpgsql security definer set search_path = '' as $$
declare
  v_uid   uuid := auth.uid();
  v_today date := (now() at time zone 'Asia/Kolkata')::date;
  v_at    timestamptz;
begin
  if v_uid is null then
    raise exception 'Sign-in required' using errcode = '42501';
  end if;
  if p_investor is null or p_investor !~ '^[A-Za-z0-9_-]{1,32}$' then
    raise exception 'Choose an investor' using errcode = '22023';
  end if;
  if p_from_date is null or p_from_date < date '1990-01-01' or p_from_date > v_today then
    raise exception 'Choose a start date up to today' using errcode = '22023';
  end if;
  perform 1 from public.portfolios p
  where p.id = p_portfolio and p.owner_id = v_uid and p.is_active;
  if not found then
    raise exception 'Choose an active portfolio' using errcode = '42501';
  end if;

  insert into public.cams_syncs as s (owner_id, investor, portfolio_id, from_date, to_date)
  values (v_uid, p_investor, p_portfolio, p_from_date, v_today)
  on conflict (owner_id, investor) do update
    set portfolio_id = excluded.portfolio_id, from_date = excluded.from_date,
        to_date = excluded.to_date, request_id = gen_random_uuid(), status = 'queued',
        message = null, started_at = now(), requested_at = null, preview = null
    where s.started_at <= now() - interval '30 minutes'
  returning s.started_at into v_at;

  if v_at is not null then
    return query select true, v_at + interval '30 minutes';
  else
    return query
      select false, s.started_at + interval '30 minutes'
      from public.cams_syncs s where s.owner_id = v_uid and s.investor = p_investor;
  end if;
end $$;

-- Lets the job look for the email again without asking CAMS for another statement.
create function public.check_cams_sync(p_investor text)
returns table (claimed boolean, next_allowed_at timestamptz)
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_at  timestamptz;
begin
  if v_uid is null then
    raise exception 'Sign-in required' using errcode = '42501';
  end if;

  update public.cams_syncs s set started_at = now()
  where s.owner_id = v_uid and s.investor = p_investor and s.status = 'waiting'
    and s.started_at <= now() - interval '30 minutes'
  returning s.started_at into v_at;
  if v_at is not null then
    return query select true, v_at + interval '30 minutes';
    return;
  end if;

  return query
    select false, s.started_at + interval '30 minutes'
    from public.cams_syncs s
    where s.owner_id = v_uid and s.investor = p_investor and s.status = 'waiting';
  if not found then
    raise exception 'No CAMS statement is awaited for this investor' using errcode = '22023';
  end if;
end $$;

-- Writes a reviewed preview in one transaction, with the rules of scripts/tools/import_cas.py
-- (write_rows). The rows come from the stored preview, never from the browser.
create function public.import_cams_sync(p_sync uuid, p_request uuid)
returns integer
language plpgsql security definer set search_path = '' as $$
declare
  v_uid      uuid := auth.uid();
  v_sync     public.cams_syncs%rowtype;
  v_expected integer;
  v_updated  integer;
  v_inserted integer;
begin
  if v_uid is null then
    raise exception 'Sign-in required' using errcode = '42501';
  end if;

  select * into v_sync from public.cams_syncs s
  where s.id = p_sync and s.owner_id = v_uid and s.request_id = p_request
  for update;
  if not found or v_sync.status <> 'ready' then
    raise exception 'This statement is no longer waiting for review' using errcode = '22023';
  end if;
  perform 1 from public.portfolios p
  where p.id = v_sync.portfolio_id and p.owner_id = v_uid and p.is_active
  for no key update;
  if not found then
    raise exception 'The portfolio is no longer active' using errcode = '22023';
  end if;

  -- Moving a transaction to another portfolio is refused by t_mf_transactions_keep_portfolio.
  insert into public.mf_transactions
    (owner_id, portfolio_id, source_key, scheme_code, scheme_name, folio, transaction_date,
     transaction_type, description, amount, units, nav, balance)
  select v_uid, v_sync.portfolio_id, t.source_key, t.scheme_code, t.scheme_name, t.folio,
         t.transaction_date, t.transaction_type, t.description, t.amount, t.units, t.nav, t.balance
  from pg_catalog.jsonb_to_recordset(v_sync.preview -> 'transactions') as t(
    source_key text, scheme_code text, scheme_name text, folio text, transaction_date date,
    transaction_type text, description text, amount numeric, units numeric, nav numeric, balance numeric)
  on conflict (owner_id, source_key) do update
    set portfolio_id = excluded.portfolio_id, scheme_code = excluded.scheme_code,
        scheme_name = excluded.scheme_name, folio = excluded.folio,
        transaction_date = excluded.transaction_date, transaction_type = excluded.transaction_type,
        description = excluded.description, amount = excluded.amount, units = excluded.units,
        nav = excluded.nav, balance = excluded.balance;

  select count(*) into v_expected
  from pg_catalog.jsonb_to_recordset(v_sync.preview -> 'holdings') as h(id uuid)
  where h.id is not null;

  update public.mf_holdings m
    set scheme_code = h.scheme_code, folio = h.folio, units = h.units, invested = h.invested
  from pg_catalog.jsonb_to_recordset(v_sync.preview -> 'holdings')
    as h(id uuid, scheme_code text, folio text, units numeric, invested numeric)
  where m.id = h.id and m.owner_id = v_uid and m.portfolio_id = v_sync.portfolio_id;
  get diagnostics v_updated = row_count;
  if v_updated <> v_expected then
    raise exception 'Holdings changed since this preview. Sync again' using errcode = '22023';
  end if;

  insert into public.mf_holdings
    (owner_id, portfolio_id, scheme_code, scheme_name, folio, units, invested)
  select v_uid, v_sync.portfolio_id, h.scheme_code, h.scheme_name, h.folio, h.units, h.invested
  from pg_catalog.jsonb_to_recordset(v_sync.preview -> 'holdings')
    as h(id uuid, scheme_code text, scheme_name text, folio text, units numeric, invested numeric)
  where h.id is null;
  get diagnostics v_inserted = row_count;

  update public.cams_syncs s
    set status = 'imported', message = null, preview = null,
        last_imported_at = now(), last_portfolio_id = v_sync.portfolio_id
  where s.id = v_sync.id;
  return v_updated + v_inserted;
end $$;

revoke all on function public.request_cams_sync(text, uuid, date) from public, anon;
revoke all on function public.check_cams_sync(text)               from public, anon;
revoke all on function public.import_cams_sync(uuid, uuid)        from public, anon;
grant execute on function public.request_cams_sync(text, uuid, date) to authenticated;
grant execute on function public.check_cams_sync(text)               to authenticated;
grant execute on function public.import_cams_sync(uuid, uuid)        to authenticated;
