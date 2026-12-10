create table public.foreign_holding_adjustments (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  portfolio_id uuid not null,
  symbol text not null check (symbol ~ '^[A-Z0-9][A-Z0-9.-]{0,19}$'),
  effective_on date not null,
  kind text not null check (kind in ('split', 'override')),
  quantity numeric check (quantity > 0 and quantity < 1e18),
  invested numeric check (invested >= 0 and invested < 1e18),
  shares_before integer check (shares_before > 0),
  shares_after integer check (shares_after > 0),
  check (
    (kind = 'split' and shares_before is not null and shares_after is not null
      and shares_before <> shares_after and quantity is null and invested is null)
    or (kind = 'override' and quantity is not null and invested is not null
      and shares_before is null and shares_after is null)
  ),
  foreign key (owner_id, portfolio_id) references public.portfolios (owner_id, id) on delete cascade,
  unique (portfolio_id, symbol, effective_on, kind)
);

create index on public.foreign_holding_adjustments (owner_id);
alter table public.foreign_holding_adjustments enable row level security;
create policy foreign_holding_adjustments_owner on public.foreign_holding_adjustments
  for select to authenticated using (owner_id = (select auth.uid()));
revoke all on public.foreign_holding_adjustments from public, anon, authenticated;
grant select on public.foreign_holding_adjustments to authenticated;
grant select, insert, delete on public.foreign_holding_adjustments to service_role;

create or replace function public.reconcile_foreign_holdings(target_portfolio uuid)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  portfolio_owner uuid;
  ticker text;
  entry record;
  original numeric[];
  remaining numeric[];
  costs numeric[];
  head integer;
  tail integer;
  selling numeric;
  consumed numeric;
  held numeric;
  basis numeric;
begin
  select owner_id into strict portfolio_owner from public.portfolios
    where id = target_portfolio for no key update;

  for ticker in
    select symbol from public.foreign_trades where portfolio_id = target_portfolio and owner_id = portfolio_owner
    union
    select symbol from public.foreign_holding_adjustments where portfolio_id = target_portfolio and owner_id = portfolio_owner
    union
    select symbol from public.foreign_holdings where portfolio_id = target_portfolio and owner_id = portfolio_owner
  loop
    original := '{}';
    remaining := '{}';
    costs := '{}';
    head := 1;
    tail := 0;

    -- A split is effective before trades on its date. An override is the closing position.
    for entry in
      select entry_date as dated, 1 as priority, sequence_no, side, quantity, amount + commission as cost,
        null::integer as shares_before, null::integer as shares_after
      from public.foreign_trades
      where portfolio_id = target_portfolio and owner_id = portfolio_owner and symbol = ticker
      union all
      select effective_on, case kind when 'split' then 0 else 2 end, 0, kind, quantity, invested,
        shares_before, shares_after
      from public.foreign_holding_adjustments
      where portfolio_id = target_portfolio and owner_id = portfolio_owner and symbol = ticker
      order by dated, priority, sequence_no
    loop
      case entry.side
        when 'buy' then
          tail := tail + 1;
          original[tail] := entry.quantity;
          remaining[tail] := entry.quantity;
          costs[tail] := entry.cost;
        when 'sell' then
          selling := entry.quantity;
          while selling > 0 and head <= tail loop
            consumed := least(selling, remaining[head]);
            selling := selling - consumed;
            remaining[head] := remaining[head] - consumed;
            if remaining[head] = 0 then
              head := head + 1;
            end if;
          end loop;
          if selling > 0 then
            raise exception 'A sale would exceed the shares held on its trade date (%).', ticker
              using errcode = '22023';
          end if;
        when 'split' then
          for i in head..tail loop
            -- Carry each surviving lot's cost into its new split-adjusted quantity.
            costs[i] := costs[i] * (remaining[i] / original[i]);
            remaining[i] := trim_scale((remaining[i] * entry.shares_after) / entry.shares_before);
            original[i] := remaining[i];
          end loop;
        when 'override' then
          original := array[entry.quantity];
          remaining := array[entry.quantity];
          costs := array[entry.cost];
          head := 1;
          tail := 1;
      end case;
    end loop;

    select coalesce(sum(remaining[i]), 0),
      coalesce(sum(costs[i] * (remaining[i] / original[i])), 0)
    into held, basis
    from generate_series(head, tail) as lots(i);

    if held > 0 then
      insert into public.foreign_holdings as h
        (owner_id, portfolio_id, market, symbol, currency, quantity, invested)
      values (portfolio_owner, target_portfolio, 'US', ticker, 'USD', held, basis)
      on conflict (portfolio_id, market, symbol) do update
        set quantity = excluded.quantity, invested = excluded.invested, updated_at = now()
        where (h.quantity, h.invested) is distinct from (excluded.quantity, excluded.invested);
    else
      delete from public.foreign_holdings h
        where h.portfolio_id = target_portfolio and h.owner_id = portfolio_owner and h.symbol = ticker;
    end if;
  end loop;
end;
$$;

create function public.write_foreign_holding_adjustment(
  target_portfolio uuid,
  ticker text,
  adjustment jsonb,
  adjustment_id uuid default null,
  remove_adjustment boolean default false
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  owner uuid := auth.uid();
  entry public.foreign_holding_adjustments;
begin
  perform 1 from public.portfolios p
  where p.id = target_portfolio and p.owner_id = owner and p.is_active
  for no key update;
  if not found then
    raise exception 'Choose an active portfolio you own.' using errcode = '42501';
  end if;

  if adjustment_id is not null then
    delete from public.foreign_holding_adjustments a
    where a.id = adjustment_id and a.owner_id = owner and a.portfolio_id = target_portfolio
      and a.symbol = ticker;
    if not found then
      raise exception 'This adjustment is no longer available.' using errcode = '22023';
    end if;
  elsif remove_adjustment then
    raise exception 'Choose an adjustment to delete.' using errcode = '22023';
  elsif not exists (
    select 1 from public.foreign_holdings h
    where h.owner_id = owner and h.portfolio_id = target_portfolio and h.symbol = ticker
  ) and not exists (
    select 1 from public.foreign_holding_adjustments a
    where a.owner_id = owner and a.portfolio_id = target_portfolio and a.symbol = ticker
  ) then
    raise exception 'Choose a US holding.' using errcode = '22023';
  end if;

  if not remove_adjustment then
    entry := jsonb_populate_record(null::public.foreign_holding_adjustments, adjustment);
    if entry.effective_on is null or entry.effective_on > (now() at time zone 'Asia/Kolkata')::date then
      raise exception 'Choose an effective date on or before today.' using errcode = '22023';
    end if;
    insert into public.foreign_holding_adjustments
      (id, owner_id, portfolio_id, symbol, effective_on, kind, quantity, invested,
       shares_before, shares_after)
    values (coalesce(adjustment_id, gen_random_uuid()), owner, target_portfolio, ticker,
      entry.effective_on, entry.kind, entry.quantity, entry.invested, entry.shares_before, entry.shares_after);
  end if;
  perform public.reconcile_foreign_holdings(target_portfolio);
end;
$$;

revoke all on function public.write_foreign_holding_adjustment(uuid, text, jsonb, uuid, boolean)
  from public, anon;
grant execute on function public.write_foreign_holding_adjustment(uuid, text, jsonb, uuid, boolean)
  to authenticated;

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
