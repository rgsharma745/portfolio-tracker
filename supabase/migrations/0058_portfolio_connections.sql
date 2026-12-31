-- Settings › Connections, one set per portfolio: a portfolio has at most one Zerodha account and one
-- CAMS connection, and a sync is addressed by its portfolio. The separate names and ids of 0057 are
-- gone. Secrets stay in Vault and stay write-only, as described there.

-- A Zerodha account saved under 0057 does not say which portfolio it belongs to, so it cannot be
-- carried over. It is entered again in Settings › Connections. (Its Vault secret goes with the row.)
delete from public.kite_accounts;
alter table public.kite_accounts
  drop column account,
  drop column label,
  add column portfolio_id uuid not null unique references public.portfolios(id) on delete cascade;
create index kite_accounts_owner on public.kite_accounts (owner_id);

-- A CAMS investor stays when it is the only one linked to its portfolio.
delete from public.cams_investors c
where c.portfolio_id is null
   or exists (
     select 1 from public.cams_investors other
     where other.portfolio_id = c.portfolio_id and other.id <> c.id);
drop index public.cams_investors_portfolio;
alter table public.cams_investors
  drop column investor,
  drop column label,
  drop constraint cams_investors_portfolio_id_fkey,
  alter column portfolio_id set not null,
  add constraint cams_investors_portfolio_id_fkey
    foreign key (portfolio_id) references public.portfolios(id) on delete cascade,
  add constraint cams_investors_portfolio_id_key unique (portfolio_id);
create index cams_investors_owner on public.cams_investors (owner_id);

-- cams_syncs keeps the latest sync of each portfolio.
delete from public.cams_syncs s
where exists (
  select 1 from public.cams_syncs newer
  where newer.portfolio_id = s.portfolio_id
    and (newer.started_at, newer.id) > (s.started_at, s.id));
drop index public.cams_syncs_portfolio;
alter table public.cams_syncs
  drop column investor,
  add constraint cams_syncs_portfolio_id_key unique (portfolio_id);
create index cams_syncs_owner on public.cams_syncs (owner_id);

drop function public.save_kite_account(text, text, text, text, uuid);
drop function public.kite_session_checksum(text, text);
drop function public.save_cams_investor(text, text, text, text, text, uuid, text, text, text, uuid);
drop function public.cams_job_settings();
drop function public.request_cams_sync(text, uuid, date, text);
drop function public.await_cams_statement(text, uuid, date, date, text);
drop function public.check_cams_sync(text);

-- Adds the portfolio's Zerodha account or changes it. An empty secret keeps the saved one.
create function public.save_kite_account(
  p_portfolio uuid, p_api_key text, p_api_secret text default null)
returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_row public.kite_accounts%rowtype;
begin
  if v_uid is null then
    raise exception 'Sign-in required' using errcode = '42501';
  end if;
  perform 1 from public.portfolios p where p.id = p_portfolio and p.owner_id = v_uid for no key update;
  if not found then
    raise exception 'Choose one of your portfolios' using errcode = '42501';
  end if;
  select * into v_row from public.kite_accounts k where k.portfolio_id = p_portfolio;
  if coalesce(p_api_secret, '') = '' and v_row.api_key is distinct from p_api_key then
    raise exception 'Enter the API secret for this API key' using errcode = '22023';
  end if;
  v_row.api_secret_id := public.store_connection_secret(v_row.api_secret_id, p_api_secret);

  insert into public.kite_accounts as k (owner_id, portfolio_id, api_key, api_secret_id)
  values (v_uid, p_portfolio, p_api_key, v_row.api_secret_id)
  on conflict (portfolio_id) do update set api_key = excluded.api_key
  returning k.id into v_row.id;
  return v_row.id;
end $$;

-- What Kite needs to turn a one-time login token into a session: SHA-256 of key, token and secret.
create function public.kite_session_checksum(p_portfolio uuid, p_request_token text)
returns text
language plpgsql stable security definer set search_path = '' as $$
declare
  v_uid      uuid := auth.uid();
  v_checksum text;
begin
  if v_uid is null then
    raise exception 'Sign-in required' using errcode = '42501';
  end if;
  if p_request_token is null or p_request_token !~ '^[A-Za-z0-9]{1,64}$' then
    raise exception 'Invalid request token' using errcode = '22023';
  end if;
  select pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(
           k.api_key || p_request_token || s.decrypted_secret, 'UTF8')), 'hex')
    into v_checksum
  from public.kite_accounts k
  join vault.decrypted_secrets s on s.id = k.api_secret_id
  where k.owner_id = v_uid and k.portfolio_id = p_portfolio;
  if v_checksum is null then
    raise exception 'This portfolio has no Zerodha account' using errcode = '22023';
  end if;
  return v_checksum;
end $$;

-- Adds the portfolio's CAMS connection or changes it. An empty PAN or password keeps the saved one.
create function public.save_cams_investor(
  p_portfolio uuid, p_email text, p_confirmation_text text, p_gmail_email text default null,
  p_pan text default null, p_pdf_password text default null, p_gmail_app_password text default null)
returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_row public.cams_investors%rowtype;
begin
  if v_uid is null then
    raise exception 'Sign-in required' using errcode = '42501';
  end if;
  perform 1 from public.portfolios p where p.id = p_portfolio and p.owner_id = v_uid for no key update;
  if not found then
    raise exception 'Choose one of your portfolios' using errcode = '42501';
  end if;
  select * into v_row from public.cams_investors c where c.portfolio_id = p_portfolio;
  if v_row.id is null and (coalesce(p_pdf_password, '') = '' or coalesce(p_gmail_app_password, '') = '') then
    raise exception 'Enter the PDF password and the Gmail app password' using errcode = '22023';
  end if;
  if coalesce(p_pan, '') <> '' and p_pan !~ '^[A-Z]{5}[0-9]{4}[A-Z]$' then
    raise exception 'Enter a valid PAN' using errcode = '22023';
  end if;
  v_row.pan_secret_id := public.store_connection_secret(v_row.pan_secret_id, p_pan);
  v_row.pdf_password_secret_id :=
    public.store_connection_secret(v_row.pdf_password_secret_id, p_pdf_password);
  v_row.gmail_app_password_secret_id :=
    public.store_connection_secret(v_row.gmail_app_password_secret_id, p_gmail_app_password);

  insert into public.cams_investors as c
    (owner_id, portfolio_id, email, gmail_email, confirmation_text,
     pan_secret_id, pdf_password_secret_id, gmail_app_password_secret_id)
  values
    (v_uid, p_portfolio, p_email, p_gmail_email, p_confirmation_text,
     v_row.pan_secret_id, v_row.pdf_password_secret_id, v_row.gmail_app_password_secret_id)
  on conflict (portfolio_id) do update
    set email = excluded.email, gmail_email = excluded.gmail_email,
        confirmation_text = excluded.confirmation_text, pan_secret_id = excluded.pan_secret_id
  returning c.id into v_row.id;

  -- Only the PAN tells apart the statements of investors who share an email.
  perform 1 from public.cams_investors c
  where c.owner_id = v_uid
  group by lower(c.email)
  having count(*) > 1 and count(c.pan_secret_id) < count(*);
  if found then
    raise exception 'Portfolios that share a CAMS email each need a PAN' using errcode = '22023';
  end if;
  return v_row.id;
end $$;

-- Everything the CAMS job needs, passwords included: for the service role only.
create function public.cams_job_settings()
returns table (
  owner_id uuid, portfolio_id uuid, email text, gmail_email text, confirmation_text text,
  pan text, pdf_password text, gmail_app_password text)
language sql stable security definer set search_path = '' as $$
  select c.owner_id, c.portfolio_id, c.email, c.gmail_email, c.confirmation_text,
         pan.decrypted_secret, pdf.decrypted_secret, gmail.decrypted_secret
  from public.cams_investors c
  join public.portfolios p on p.id = c.portfolio_id and p.is_active
  left join vault.decrypted_secrets pan on pan.id = c.pan_secret_id
  join vault.decrypted_secrets pdf on pdf.id = c.pdf_password_secret_id
  join vault.decrypted_secrets gmail on gmail.id = c.gmail_app_password_secret_id
  order by c.created_at, c.id
$$;

-- Internal: what request_cams_sync and await_cams_statement check about the portfolio.
create function public.require_cams_portfolio(p_owner uuid, p_portfolio uuid)
returns void
language plpgsql stable set search_path = '' as $$
begin
  perform 1 from public.portfolios p
  where p.id = p_portfolio and p.owner_id = p_owner and p.is_active;
  if not found then
    raise exception 'Choose an active portfolio' using errcode = '42501';
  end if;
  perform 1 from public.cams_investors c where c.portfolio_id = p_portfolio;
  if not found then
    raise exception 'Add a CAMS connection for this portfolio in Settings › Connections'
      using errcode = '22023';
  end if;
end $$;

-- As in 0054, for the portfolio's own connection.
create function public.request_cams_sync(
  p_portfolio uuid, p_from_date date, p_runner text default 'github')
returns table (claimed boolean, next_allowed_at timestamptz)
language plpgsql security definer set search_path = '' as $$
declare
  v_uid   uuid := auth.uid();
  v_today date := (now() at time zone 'Asia/Kolkata')::date;
  v_wait  constant interval := interval '30 minutes';
  v_at    timestamptz;
begin
  if v_uid is null then
    raise exception 'Sign-in required' using errcode = '42501';
  end if;
  if p_runner is null or p_runner not in ('github', 'server') then
    raise exception 'Choose where to run the sync' using errcode = '22023';
  end if;
  if p_from_date is null or p_from_date < date '1990-01-01' or p_from_date > v_today then
    raise exception 'Choose a start date up to today' using errcode = '22023';
  end if;
  perform public.require_cams_portfolio(v_uid, p_portfolio);

  insert into public.cams_syncs as s (owner_id, portfolio_id, from_date, to_date, runner)
  values (v_uid, p_portfolio, p_from_date, v_today, p_runner)
  on conflict (portfolio_id) do update
    set from_date = excluded.from_date, to_date = excluded.to_date, runner = excluded.runner,
        method = 'automatic', request_id = gen_random_uuid(), status = 'queued', message = null,
        started_at = now(), requested_at = null, preview = null
    where s.started_at <= now() - v_wait
  returning s.started_at into v_at;

  if v_at is not null then
    return query select true, v_at + v_wait;
  else
    return query
      select false, s.started_at + v_wait
      from public.cams_syncs s where s.portfolio_id = p_portfolio;
  end if;
end $$;

-- As in 0054: waits for a statement the owner requests on the CAMS site.
create function public.await_cams_statement(
  p_portfolio uuid, p_from_date date, p_to_date date, p_runner text)
returns table (claimed boolean, next_allowed_at timestamptz)
language plpgsql security definer set search_path = '' as $$
declare
  v_uid   uuid := auth.uid();
  v_today date := (now() at time zone 'Asia/Kolkata')::date;
  v_wait  constant interval := interval '15 minutes';
  v_at    timestamptz;
begin
  if v_uid is null then
    raise exception 'Sign-in required' using errcode = '42501';
  end if;
  if p_runner is null or p_runner not in ('github', 'server') then
    raise exception 'Choose where to run the sync' using errcode = '22023';
  end if;
  if p_from_date is null or p_from_date < date '1990-01-01' or p_from_date > v_today then
    raise exception 'Choose a start date up to today' using errcode = '22023';
  end if;
  if p_to_date is null or p_to_date < p_from_date or p_to_date > v_today then
    raise exception 'Choose an end date between the start date and today' using errcode = '22023';
  end if;
  perform public.require_cams_portfolio(v_uid, p_portfolio);

  insert into public.cams_syncs as s
    (owner_id, portfolio_id, from_date, to_date, runner, method, status, requested_at)
  values
    (v_uid, p_portfolio, p_from_date, p_to_date, p_runner, 'manual', 'waiting', now())
  on conflict (portfolio_id) do update
    set from_date = excluded.from_date, to_date = excluded.to_date, runner = excluded.runner,
        method = excluded.method, request_id = gen_random_uuid(), status = excluded.status,
        message = null, started_at = now(), requested_at = excluded.requested_at, preview = null
    where s.status not in ('queued', 'requesting', 'waiting') or s.started_at <= now() - v_wait
  returning s.started_at into v_at;

  if v_at is not null then
    return query select true, v_at + v_wait;
  else
    return query
      select false, s.started_at + v_wait
      from public.cams_syncs s where s.portfolio_id = p_portfolio;
  end if;
end $$;

-- As in 0045: looks again for the statement of a sync that is still waiting for its email.
create function public.check_cams_sync(p_portfolio uuid)
returns table (claimed boolean, next_allowed_at timestamptz, runner text)
language plpgsql security definer set search_path = '' as $$
declare
  v_uid    uuid := auth.uid();
  v_wait   constant interval := interval '15 minutes';
  v_at     timestamptz;
  v_runner text;
begin
  if v_uid is null then
    raise exception 'Sign-in required' using errcode = '42501';
  end if;

  update public.cams_syncs s set started_at = now()
  where s.owner_id = v_uid and s.portfolio_id = p_portfolio and s.status = 'waiting'
    and s.started_at <= now() - v_wait
  returning s.started_at, s.runner into v_at, v_runner;
  if v_at is not null then
    return query select true, v_at + v_wait, v_runner;
    return;
  end if;

  return query
    select false, s.started_at + v_wait, s.runner
    from public.cams_syncs s
    where s.owner_id = v_uid and s.portfolio_id = p_portfolio and s.status = 'waiting';
  if not found then
    raise exception 'No CAMS statement is awaited for this portfolio' using errcode = '22023';
  end if;
end $$;

-- As in 0051, with the time of the sync saved under the portfolio's id in settings.mf_sync.
create or replace function public.import_cams_sync(p_sync uuid, p_request uuid)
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
     transaction_type, description, amount, units, nav, balance, stamp_duty)
  select v_uid, v_sync.portfolio_id, t.source_key, t.scheme_code, t.scheme_name, t.folio,
         t.transaction_date, t.transaction_type, t.description, t.amount, t.units, t.nav, t.balance,
         t.stamp_duty
  from pg_catalog.jsonb_to_recordset(v_sync.preview -> 'transactions') as t(
    source_key text, scheme_code text, scheme_name text, folio text, transaction_date date,
    transaction_type text, description text, amount numeric, units numeric, nav numeric, balance numeric,
    stamp_duty numeric)
  on conflict (owner_id, source_key) do update
    set portfolio_id = excluded.portfolio_id, scheme_code = excluded.scheme_code,
        scheme_name = excluded.scheme_name, folio = excluded.folio,
        transaction_date = excluded.transaction_date, transaction_type = excluded.transaction_type,
        description = excluded.description, amount = excluded.amount, units = excluded.units,
        nav = excluded.nav, balance = excluded.balance, stamp_duty = excluded.stamp_duty;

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
    set status = 'imported', message = null, preview = null
  where s.id = v_sync.id;

  insert into public.settings as st (owner_id, key, value)
  values (v_uid, 'mf_sync', jsonb_build_object(v_sync.portfolio_id::text, jsonb_build_object(
    'at', to_char(now() at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
    'portfolioId', v_sync.portfolio_id,
    'holdings', v_updated + v_inserted,
    'deleted', 0)))
  on conflict (owner_id, key) do update set value = st.value || excluded.value;
  return v_updated + v_inserted;
end $$;

revoke all on function public.require_cams_portfolio(uuid, uuid)
  from public, anon, authenticated, service_role;
revoke all on function public.save_kite_account(uuid, text, text) from public, anon;
revoke all on function public.kite_session_checksum(uuid, text) from public, anon;
revoke all on function public.save_cams_investor(uuid, text, text, text, text, text, text)
  from public, anon;
revoke all on function public.request_cams_sync(uuid, date, text) from public, anon;
revoke all on function public.await_cams_statement(uuid, date, date, text) from public, anon;
revoke all on function public.check_cams_sync(uuid) from public, anon;
revoke all on function public.cams_job_settings() from public, anon, authenticated;
grant execute on function public.save_kite_account(uuid, text, text) to authenticated;
grant execute on function public.kite_session_checksum(uuid, text) to authenticated;
grant execute on function public.save_cams_investor(uuid, text, text, text, text, text, text)
  to authenticated;
grant execute on function public.request_cams_sync(uuid, date, text) to authenticated;
grant execute on function public.await_cams_statement(uuid, date, date, text) to authenticated;
grant execute on function public.check_cams_sync(uuid) to authenticated;
grant execute on function public.cams_job_settings() to service_role;
