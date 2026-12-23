-- Each CAMS sync says which job may work on it: the GitHub workflow or the owner's own server
-- (docs/ARCHITECTURE.md, "CAMS"). The owner chooses with every request; each job reads only its
-- own rows. Existing rows, and requests that do not say, belong to GitHub.
alter table public.cams_syncs
  add column runner text not null default 'github' check (runner in ('github', 'server'));

-- A new parameter or result column needs a new function; the grants are repeated below.
drop function public.request_cams_sync(text, uuid, date);
drop function public.check_cams_sync(text);

-- As in 0042, except for p_runner.
create function public.request_cams_sync(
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
        to_date = excluded.to_date, runner = excluded.runner, request_id = gen_random_uuid(),
        status = 'queued', message = null, started_at = now(), requested_at = null, preview = null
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

-- As in 0043, except that it returns the runner: the email is looked for where it was requested.
create function public.check_cams_sync(p_investor text)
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
  where s.owner_id = v_uid and s.investor = p_investor and s.status = 'waiting'
    and s.started_at <= now() - v_wait
  returning s.started_at, s.runner into v_at, v_runner;
  if v_at is not null then
    return query select true, v_at + v_wait, v_runner;
    return;
  end if;

  return query
    select false, s.started_at + v_wait, s.runner
    from public.cams_syncs s
    where s.owner_id = v_uid and s.investor = p_investor and s.status = 'waiting';
  if not found then
    raise exception 'No CAMS statement is awaited for this investor' using errcode = '22023';
  end if;
end $$;

revoke all on function public.request_cams_sync(text, uuid, date, text) from public, anon;
revoke all on function public.check_cams_sync(text)                     from public, anon;
grant execute on function public.request_cams_sync(text, uuid, date, text) to authenticated;
grant execute on function public.check_cams_sync(text)                     to authenticated;
