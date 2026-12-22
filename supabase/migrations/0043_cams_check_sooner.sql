-- The CAMS job now waits up to 10 minutes for the email (docs/ARCHITECTURE.md, "CAMS"), so the owner
-- may look again 15 minutes after the last run. This never asks CAMS for another statement; a new
-- request keeps its 30-minute limit (request_cams_sync, 0042). Only the interval changes.
create or replace function public.check_cams_sync(p_investor text)
returns table (claimed boolean, next_allowed_at timestamptz)
language plpgsql security definer set search_path = '' as $$
declare
  v_uid  uuid := auth.uid();
  v_wait constant interval := interval '15 minutes';
  v_at   timestamptz;
begin
  if v_uid is null then
    raise exception 'Sign-in required' using errcode = '42501';
  end if;

  update public.cams_syncs s set started_at = now()
  where s.owner_id = v_uid and s.investor = p_investor and s.status = 'waiting'
    and s.started_at <= now() - v_wait
  returning s.started_at into v_at;
  if v_at is not null then
    return query select true, v_at + v_wait;
    return;
  end if;

  return query
    select false, s.started_at + v_wait
    from public.cams_syncs s
    where s.owner_id = v_uid and s.investor = p_investor and s.status = 'waiting';
  if not found then
    raise exception 'No CAMS statement is awaited for this investor' using errcode = '22023';
  end if;
end $$;
