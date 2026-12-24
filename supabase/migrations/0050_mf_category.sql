-- AMFI's scheme category (for example "Equity Scheme - Large Cap Fund"), saved with the latest
-- NAV. The app uses it to tell long-term from short-term mutual fund units.

alter table public.mf_nav_latest add column category text;

comment on column public.mf_nav_latest.category is
  'AMFI category heading of the scheme in NAVAll.txt; null until the NAV job has seen it.';

-- A new parameter would create an ambiguous overload, so the old signature is dropped first.
drop function public.upsert_mf_nav(text, numeric, date);

create function public.upsert_mf_nav(
  p_code text, p_nav numeric, p_date date, p_category text default null
)
returns void language plpgsql security definer set search_path = '' as $$
begin
  insert into public.mf_nav_latest (scheme_code, nav, nav_date, category)
  values (p_code, p_nav, p_date, p_category)
  on conflict (scheme_code) do update set
    prev_nav      = case when excluded.nav_date > mf_nav_latest.nav_date then mf_nav_latest.nav      else mf_nav_latest.prev_nav end,
    prev_nav_date = case when excluded.nav_date > mf_nav_latest.nav_date then mf_nav_latest.nav_date else mf_nav_latest.prev_nav_date end,
    nav           = case when excluded.nav_date >= mf_nav_latest.nav_date then excluded.nav else mf_nav_latest.nav end,
    nav_date      = greatest(excluded.nav_date, mf_nav_latest.nav_date),
    category      = coalesce(excluded.category, mf_nav_latest.category),
    updated_at    = now();
end $$;

revoke all on function public.upsert_mf_nav(text, numeric, date, text) from public, anon, authenticated;
grant execute on function public.upsert_mf_nav(text, numeric, date, text) to service_role;
