-- The last import per account or investor lives in one place, `settings`, with one shape:
-- { "<account or investor id>": { "at", "portfolioId", "holdings", "deleted" } }.
-- Stocks (Kite) use the key `stock_sync` (was `kite_last_sync`); mutual funds (CAMS) use `mf_sync`
-- (was two columns of cams_syncs, which is a queue and not in backups).
update public.settings set key = 'stock_sync' where key = 'kite_last_sync';

-- The counts of earlier CAMS imports were not kept, so they are left out.
insert into public.settings (owner_id, key, value)
select s.owner_id, 'mf_sync', jsonb_object_agg(s.investor, jsonb_build_object(
  'at', to_char(s.last_imported_at at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
  'portfolioId', s.last_portfolio_id))
from public.cams_syncs s
where s.last_imported_at is not null and s.last_portfolio_id is not null
group by s.owner_id;

-- As in 0042, except that the import time is recorded in settings, in the same transaction.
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
    set status = 'imported', message = null, preview = null
  where s.id = v_sync.id;

  insert into public.settings as st (owner_id, key, value)
  values (v_uid, 'mf_sync', jsonb_build_object(v_sync.investor, jsonb_build_object(
    'at', to_char(now() at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
    'portfolioId', v_sync.portfolio_id,
    'holdings', v_updated + v_inserted,
    'deleted', 0)))
  on conflict (owner_id, key) do update set value = st.value || excluded.value;
  return v_updated + v_inserted;
end $$;

-- Their values were copied above. This also drops the index and foreign key on last_portfolio_id.
alter table public.cams_syncs
  drop column last_imported_at,
  drop column last_portfolio_id;
