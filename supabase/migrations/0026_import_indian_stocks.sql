-- Apply a reviewed CSV and its explicit removals in one transaction under the caller's RLS.
create function public.import_indian_stocks(
  target_portfolio uuid,
  holdings jsonb,
  delete_ids uuid[]
)
returns integer
language plpgsql
security invoker
set search_path = ''
as $$
declare
  owner uuid := auth.uid();
  deleted integer;
begin
  perform 1
  from public.portfolios p
  where p.id = target_portfolio and p.owner_id = owner and p.is_active
  for no key update;
  if not found then
    raise exception 'Choose an active portfolio' using errcode = '42501';
  end if;

  if pg_catalog.jsonb_typeof(holdings) is distinct from 'array' then
    raise exception 'Expected an array of holdings' using errcode = '22023';
  end if;
  if pg_catalog.jsonb_array_length(holdings) = 0 then
    raise exception 'Expected at least one holding' using errcode = '22023';
  end if;

  insert into public.stock_holdings
    (owner_id, portfolio_id, market, currency, symbol, quantity, avg_price, invested)
  select owner, target_portfolio, 'IN', 'INR', h.symbol, h.quantity, h.avg_price, h.invested
  from pg_catalog.jsonb_to_recordset(holdings)
    as h(symbol text, quantity numeric, avg_price numeric, invested numeric)
  on conflict (owner_id, portfolio_id, market, symbol) do update
    set quantity = excluded.quantity, avg_price = excluded.avg_price, invested = excluded.invested;

  delete from public.stock_holdings s
  where s.owner_id = owner and s.portfolio_id = target_portfolio and s.market = 'IN'
    and s.id = any(delete_ids)
    and not exists (
      select 1 from pg_catalog.jsonb_array_elements(holdings) as h(row)
      where h.row ->> 'symbol' = s.symbol
    );
  get diagnostics deleted = row_count;
  return deleted;
end;
$$;

revoke all on function public.import_indian_stocks(uuid, jsonb, uuid[]) from public, anon;
grant execute on function public.import_indian_stocks(uuid, jsonb, uuid[]) to authenticated;
