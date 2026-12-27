-- "I'll request it myself" in Mutual Funds › Sync from CAMS (docs/ARCHITECTURE.md, "CAMS").
-- The owner fills in the CAMS form by hand and the job only looks for the email: the sync starts
-- as `waiting`, so the job never opens the CAMS site for it.
alter table public.cams_syncs
  add column method text not null default 'automatic' check (method in ('automatic', 'manual'));

-- As in 0045, except that a new automatic request also resets the method.
create or replace function public.request_cams_sync(
  p_investor text, p_portfolio uuid, p_from_date date, p_runner text default 'github')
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
  if p_investor is null or p_investor !~ '^[A-Za-z0-9_-]{1,32}$' then
    raise exception 'Choose an investor' using errcode = '22023';
  end if;
  if p_runner is null or p_runner not in ('github', 'server') then
    raise exception 'Choose where to run the sync' using errcode = '22023';
  end if;
  if p_from_date is null or p_from_date < date '1990-01-01' or p_from_date > v_today then
    raise exception 'Choose a start date up to today' using errcode = '22023';
  end if;
  perform 1 from public.portfolios p
  where p.id = p_portfolio and p.owner_id = v_uid and p.is_active;
  if not found then
    raise exception 'Choose an active portfolio' using errcode = '42501';
  end if;

  insert into public.cams_syncs as s (owner_id, investor, portfolio_id, from_date, to_date, runner)
  values (v_uid, p_investor, p_portfolio, p_from_date, v_today, p_runner)
  on conflict (owner_id, investor) do update
    set portfolio_id = excluded.portfolio_id, from_date = excluded.from_date,
        to_date = excluded.to_date, runner = excluded.runner, method = 'automatic',
        request_id = gen_random_uuid(), status = 'queued', message = null, started_at = now(),
        requested_at = null, preview = null
    where s.started_at <= now() - v_wait
  returning s.started_at into v_at;

  if v_at is not null then
    return query select true, v_at + v_wait;
  else
    return query
      select false, s.started_at + v_wait
      from public.cams_syncs s where s.owner_id = v_uid and s.investor = p_investor;
  end if;
end $$;

-- Waits for a statement the owner requests on the CAMS site. Nothing is asked of CAMS, so only a
-- sync still in progress holds it back, for as long as another look for its email would.
create function public.await_cams_statement(
  p_investor text, p_portfolio uuid, p_from_date date, p_to_date date, p_runner text)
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
  if p_investor is null or p_investor !~ '^[A-Za-z0-9_-]{1,32}$' then
    raise exception 'Choose an investor' using errcode = '22023';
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
  perform 1 from public.portfolios p
  where p.id = p_portfolio and p.owner_id = v_uid and p.is_active;
  if not found then
    raise exception 'Choose an active portfolio' using errcode = '42501';
  end if;

  insert into public.cams_syncs as s
    (owner_id, investor, portfolio_id, from_date, to_date, runner, method, status, requested_at)
  values
    (v_uid, p_investor, p_portfolio, p_from_date, p_to_date, p_runner, 'manual', 'waiting', now())
  on conflict (owner_id, investor) do update
    set portfolio_id = excluded.portfolio_id, from_date = excluded.from_date,
        to_date = excluded.to_date, runner = excluded.runner, method = excluded.method,
        request_id = gen_random_uuid(), status = excluded.status, message = null,
        started_at = now(), requested_at = excluded.requested_at, preview = null
    where s.status not in ('queued', 'requesting', 'waiting') or s.started_at <= now() - v_wait
  returning s.started_at into v_at;

  if v_at is not null then
    return query select true, v_at + v_wait;
  else
    return query
      select false, s.started_at + v_wait
      from public.cams_syncs s where s.owner_id = v_uid and s.investor = p_investor;
  end if;
end $$;

revoke all on function public.await_cams_statement(text, uuid, date, date, text) from public, anon;
grant execute on function public.await_cams_statement(text, uuid, date, date, text) to authenticated;
