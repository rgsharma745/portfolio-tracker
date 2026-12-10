create table public.foreign_holdings (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  portfolio_id uuid not null references public.portfolios(id) on delete cascade,
  market text not null check (market = 'US'),
  symbol text not null,
  currency text not null check (currency = 'USD'),
  quantity numeric not null check (quantity > 0),
  invested numeric not null check (invested >= 0),
  avg_price numeric generated always as (invested / quantity) stored,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (portfolio_id, market, symbol)
);

create index on public.foreign_holdings (owner_id, portfolio_id);
alter table public.foreign_holdings enable row level security;
create policy foreign_holdings_owner on public.foreign_holdings for select to authenticated
  using (owner_id = (select auth.uid()));
revoke all on public.foreign_holdings from public, anon, authenticated;
grant select on public.foreign_holdings to authenticated;
grant select, insert, update, delete on public.foreign_holdings to service_role;

-- Reconcile one portfolio once per accepted ledger write, including after a backup restore.
-- Keep the row IDs stable while positions remain open.
create function public.reconcile_foreign_holdings(target_portfolio uuid)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  portfolio_owner uuid;
begin
  select owner_id into strict portfolio_owner from public.portfolios
    where id = target_portfolio for no key update;

  with positions as (
    select owner_id, portfolio_id, market, symbol, currency,
      sum(remaining) as quantity, sum(remaining_cost) as invested
    from (
      select *, greatest(0, least(quantity, bought - sold)) as remaining,
             (amount + commission) * (greatest(0, least(quantity, bought - sold)) / quantity)
               as remaining_cost
      from (
        select *,
          sum(case when side = 'buy' then quantity else 0 end) over lot_order as bought,
          sum(case when side = 'sell' then quantity else 0 end) over (
            partition by owner_id, portfolio_id, market, currency, symbol
          ) as sold
        from public.foreign_trades
        where portfolio_id = target_portfolio and owner_id = portfolio_owner
        window lot_order as (partition by owner_id, portfolio_id, market, currency, symbol
          order by entry_date, sequence_no)
      ) as units
      where side = 'buy'
    ) as lots
    where remaining > 0
    group by owner_id, portfolio_id, market, currency, symbol
  ), upserted as (
    insert into public.foreign_holdings as h
      (owner_id, portfolio_id, market, symbol, currency, quantity, invested)
    select owner_id, portfolio_id, market, symbol, currency, quantity, invested
    from positions
    on conflict (portfolio_id, market, symbol) do update
      set quantity = excluded.quantity, invested = excluded.invested, updated_at = now()
      where (h.quantity, h.invested) is distinct from (excluded.quantity, excluded.invested)
  )
  delete from public.foreign_holdings h
  where h.portfolio_id = target_portfolio and h.owner_id = portfolio_owner
    and not exists (
      select 1 from positions p where p.market = h.market and p.symbol = h.symbol
    );
end;
$$;

revoke all on function public.reconcile_foreign_holdings(uuid) from public, anon, authenticated;
grant execute on function public.reconcile_foreign_holdings(uuid) to service_role;

-- Populate stored holdings before redirecting any readers to the new table.
select public.reconcile_foreign_holdings(portfolio_id)
from (select distinct portfolio_id from public.foreign_trades) as portfolios;

create or replace view public.v_stock_positions with (security_invoker = true) as
select id, owner_id, portfolio_id, market, symbol, name, currency, quantity, avg_price,
       invested, created_at, updated_at
from public.stock_holdings
union all
select id, owner_id, portfolio_id, market, symbol, null::text, currency, quantity, avg_price,
       invested, created_at, updated_at
from public.foreign_holdings;

create or replace function public.write_foreign_ledger(
  target_portfolio uuid,
  ledger text,
  entries jsonb,
  operation text,
  entry_id uuid default null,
  preview boolean default false,
  expected jsonb default null,
  include_duplicates integer[] default '{}'
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  owner uuid := auth.uid();
  relation text;
  input_row jsonb;
  normalized jsonb;
  stored jsonb;
  old_sequence bigint;
  next_sequence bigint;
  seen jsonb := '[]';
  candidate_count integer;
  existing_count integer;
  row_no integer := 0;
  skipped integer[] := '{}';
  inserted_ids uuid[] := '{}';
  added integer := 0;
  retired integer := 0;
  balance numeric;
  positions jsonb;
  result jsonb;
  oversold text;
begin
  perform 1 from public.portfolios p
    where p.id = target_portfolio and p.owner_id = owner and p.is_active
    for no key update;
  if not found then
    raise exception 'Choose an active portfolio you own.' using errcode = '42501';
  end if;

  relation := case ledger when 'wallet' then 'foreign_wallet_movements'
                          when 'trades' then 'foreign_trades' end;
  if relation is null or operation is null or operation not in ('import', 'add', 'edit', 'delete', 'start')
    or jsonb_typeof(entries) is distinct from 'array'
    or (operation in ('edit', 'delete') and entry_id is null)
    or (operation in ('add', 'edit') and jsonb_array_length(entries) <> 1)
    or (operation = 'import' and jsonb_array_length(entries) = 0)
    or (operation in ('delete', 'start') and jsonb_array_length(entries) <> 0)
    or (operation in ('import', 'start') and not preview and expected is null) then
    raise exception 'Invalid ledger request.' using errcode = '22023';
  end if;

  -- Preview runs the same writes and checks, then rolls back this subtransaction.
  begin
    if operation = 'start' then
      delete from public.stock_holdings h
      where h.owner_id = owner and h.portfolio_id = target_portfolio and h.market = 'US';
      get diagnostics retired = row_count;
    elsif exists (select 1 from public.stock_holdings h
      where h.owner_id = owner and h.portfolio_id = target_portfolio and h.market = 'US') then
      raise exception 'Start the US ledger for this portfolio first.' using errcode = '22023';
    end if;

    if operation in ('edit', 'delete') then
      execute format('delete from public.%I t where t.portfolio_id = $1 and t.owner_id = $2
                      and t.id = $3 returning to_jsonb(t)', relation)
        into stored using target_portfolio, owner, entry_id;
      if stored is null then
        raise exception 'This entry is no longer available.' using errcode = '22023';
      end if;
      old_sequence := (stored ->> 'sequence_no')::bigint;
    end if;

    select coalesce(max(sequence_no), 0) + 1 into next_sequence
      from public.foreign_trades where portfolio_id = target_portfolio;
    for input_row in select value from jsonb_array_elements(entries) loop
      row_no := row_no + 1;
      execute format('select to_jsonb(jsonb_populate_record(null::public.%I, $1))', relation)
        into normalized using input_row;
      normalized := normalized - array['id', 'owner_id', 'portfolio_id', 'sequence_no']
        || jsonb_build_object('currency', 'USD');
      if ledger = 'trades' then
        normalized := normalized || jsonb_build_object('market', 'US');
      end if;

      if operation = 'import' then
        seen := seen || jsonb_build_array(normalized);
        select count(*) into candidate_count from jsonb_array_elements(seen) where value = normalized;
        execute format('select count(*) from public.%I t where t.portfolio_id = $1
          and t.owner_id = $2 and not (t.id = any($4)) and to_jsonb(t) - array[''id'', ''owner_id'', ''portfolio_id'', ''sequence_no''] = $3',
          relation) into existing_count using target_portfolio, owner, normalized, inserted_ids;
        -- Match each incoming occurrence against the pre-import ledger.
        if existing_count >= candidate_count and not (row_no = any(include_duplicates)) then
          skipped := array_append(skipped, row_no);
          continue;
        end if;
      end if;

      stored := normalized || jsonb_build_object('id', case when operation = 'edit' then entry_id
        else gen_random_uuid() end, 'owner_id', owner, 'portfolio_id', target_portfolio,
        'sequence_no', coalesce(old_sequence, next_sequence));
      execute format('insert into public.%I select (jsonb_populate_record(null::public.%I, $1)).*',
        relation, relation) using stored;
      inserted_ids := array_append(inserted_ids, (stored ->> 'id')::uuid);
      next_sequence := next_sequence + 1;
      added := added + 1;
    end loop;

    select symbol into oversold from (
      select symbol, sum(case when side = 'buy' then quantity else -quantity end)
        over (partition by market, currency, symbol order by entry_date, sequence_no) as held
      from public.foreign_trades where portfolio_id = target_portfolio and owner_id = owner
    ) as inventory where held < 0 order by symbol limit 1;
    if found then
      raise exception 'A sale would exceed the shares held on its trade date (%).', oversold
        using errcode = '22023';
    end if;

    if ledger = 'trades' and (added > 0 or operation = 'delete') then
      perform public.reconcile_foreign_holdings(target_portfolio);
    end if;

    select b.balance into balance from public.v_foreign_wallet_balances b
      where b.portfolio_id = target_portfolio and b.owner_id = owner and b.currency = 'USD';
    select coalesce(jsonb_object_agg(p.symbol, p.quantity::text order by p.symbol), '{}') into positions
      from public.v_stock_positions p
      where p.portfolio_id = target_portfolio and p.owner_id = owner and p.market = 'US';
    result := jsonb_build_object('added', added, 'skipped', skipped, 'retired', retired,
      'balance', coalesce(balance, 0)::text, 'positions', positions);
    if preview then
      raise sqlstate 'PT299';
    end if;
    if expected is not null and expected <> result then
      raise exception 'The ledger changed. Refresh the preview before applying.' using errcode = '22023';
    end if;
  exception when sqlstate 'PT299' then
    return result;
  end;
  return result;
end;
$$;
