-- Pin the remaining SECURITY DEFINER functions to an empty search path.

create or replace function public.upsert_mf_nav(p_code text, p_nav numeric, p_date date)
returns void language plpgsql security definer set search_path = '' as $$
begin
  insert into public.mf_nav_latest (scheme_code, nav, nav_date) values (p_code, p_nav, p_date)
  on conflict (scheme_code) do update set
    prev_nav      = case when excluded.nav_date > mf_nav_latest.nav_date then mf_nav_latest.nav      else mf_nav_latest.prev_nav end,
    prev_nav_date = case when excluded.nav_date > mf_nav_latest.nav_date then mf_nav_latest.nav_date else mf_nav_latest.prev_nav_date end,
    nav           = case when excluded.nav_date >= mf_nav_latest.nav_date then excluded.nav else mf_nav_latest.nav end,
    nav_date      = greatest(excluded.nav_date, mf_nav_latest.nav_date),
    updated_at    = now();
end $$;

create or replace function public.upsert_fx_rate(p_pair text, p_rate numeric, p_date date)
returns void language plpgsql security definer set search_path = '' as $$
begin
  insert into public.fx_latest (pair, rate, rate_date) values (p_pair, p_rate, p_date)
  on conflict (pair) do update set
    prev_rate      = case when excluded.rate_date > fx_latest.rate_date then fx_latest.rate      else fx_latest.prev_rate end,
    prev_rate_date = case when excluded.rate_date > fx_latest.rate_date then fx_latest.rate_date else fx_latest.prev_rate_date end,
    rate           = case when excluded.rate_date >= fx_latest.rate_date then excluded.rate else fx_latest.rate end,
    rate_date      = greatest(excluded.rate_date, fx_latest.rate_date),
    updated_at     = now()
  where not fx_latest.is_manual;
end $$;

create or replace function public.upsert_nps_nav(p_code text, p_nav numeric, p_date date)
returns void language plpgsql security definer set search_path = '' as $$
begin
  insert into public.nps_nav_latest (scheme_code, nav, nav_date) values (p_code, p_nav, p_date)
  on conflict (scheme_code) do update set
    prev_nav      = case when excluded.nav_date > nps_nav_latest.nav_date then nps_nav_latest.nav      else nps_nav_latest.prev_nav end,
    prev_nav_date = case when excluded.nav_date > nps_nav_latest.nav_date then nps_nav_latest.nav_date else nps_nav_latest.prev_nav_date end,
    nav           = case when excluded.nav_date >= nps_nav_latest.nav_date then excluded.nav else nps_nav_latest.nav end,
    nav_date      = greatest(excluded.nav_date, nps_nav_latest.nav_date),
    updated_at    = now()
  where not nps_nav_latest.is_manual;
end $$;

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
  if p_job is null or p_job not in ('fetch_nav', 'fetch_prices') then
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

create or replace function public.release_job_trigger(p_job text, p_at timestamptz)
returns void
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then
    raise exception 'Sign-in required' using errcode = '42501';
  end if;
  delete from public.job_triggers where job = p_job and triggered_at = p_at;
end $$;
