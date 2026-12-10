-- Convert older backups and existing split records into exact share adjustments.
-- The opening marker preserves the original order when trades share the effective date.
create function public.normalize_foreign_holding_adjustments(trades jsonb, adjustments jsonb)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  entry record;
  ticker text;
  held numeric := 0;
  normalized jsonb := '[]';
begin
  for entry in
    select trade as data, trade ->> 'symbol' as symbol, (trade ->> 'entry_date')::date as dated,
      1 as priority, (trade ->> 'sequence_no')::bigint as sequence_no, trade ->> 'side' as side
    from jsonb_array_elements(trades) as trade
    union all
    select adj, adj ->> 'symbol', (adj ->> 'effective_on')::date,
      case when adj ->> 'kind' in ('split', 'opening') then 0 else 2 end, 0, adj ->> 'kind'
    from jsonb_array_elements(adjustments) as adj
    order by symbol, dated, priority, sequence_no
  loop
    if entry.symbol is distinct from ticker then
      ticker := entry.symbol;
      held := 0;
    end if;
    case entry.side
      when 'buy' then
        held := held + (entry.data ->> 'quantity')::numeric;
      when 'sell' then
        held := held - (entry.data ->> 'quantity')::numeric;
      when 'split' then
        if held = 0 then
          continue;
        end if;
        held := trim_scale(held * (entry.data ->> 'shares_after')::numeric
          / (entry.data ->> 'shares_before')::numeric);
      else
        if held <= 0 then
          raise exception 'A saved US share adjustment has no open trade lots on its effective date.'
            using errcode = '22023';
        end if;
        held := (entry.data ->> 'quantity')::numeric;
    end case;
    if entry.priority <> 1 then
      normalized := normalized || jsonb_build_array(
        (entry.data - array['invested', 'shares_before', 'shares_after'])
          || jsonb_build_object('quantity', held::text,
            'kind', case entry.priority when 0 then 'opening' else 'override' end)
      );
    end if;
  end loop;
  return normalized;
end;
$$;

revoke all on function public.normalize_foreign_holding_adjustments(jsonb, jsonb)
  from public, anon, authenticated;
grant execute on function public.normalize_foreign_holding_adjustments(jsonb, jsonb)
  to service_role;

alter table public.foreign_holding_adjustments
  drop constraint foreign_holding_adjustments_check,
  drop constraint foreign_holding_adjustments_kind_check;

do $$
declare
  portfolio uuid;
  converted jsonb;
begin
  for portfolio in
    select distinct portfolio_id from public.foreign_holding_adjustments
  loop
    select public.normalize_foreign_holding_adjustments(
      coalesce((select jsonb_agg(t) from public.foreign_trades t where t.portfolio_id = portfolio), '[]'),
      (select jsonb_agg(a) from public.foreign_holding_adjustments a where a.portfolio_id = portfolio)
    ) into converted;

    delete from public.foreign_holding_adjustments a
    where a.portfolio_id = portfolio and not exists (
      select 1 from jsonb_array_elements(converted) as item where (item ->> 'id')::uuid = a.id
    );

    update public.foreign_holding_adjustments a
    set quantity = (item ->> 'quantity')::numeric, kind = item ->> 'kind'
    from jsonb_array_elements(converted) as item
    where a.portfolio_id = portfolio and a.id = (item ->> 'id')::uuid;
  end loop;
end;
$$;

alter table public.foreign_holding_adjustments
  drop column shares_before,
  drop column shares_after,
  drop column invested,
  alter column quantity set not null,
  add constraint foreign_holding_adjustments_kind_check check (kind in ('opening', 'override'));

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
  commissions numeric[];
  head integer;
  tail integer;
  selling numeric;
  consumed numeric;
  held numeric;
  basis numeric;
  buy_fees numeric;
  old_prefix numeric;
  new_prefix numeric;
  allocated numeric;
  share_scale integer;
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
    commissions := '{}';
    head := 1;
    tail := 0;

    -- Imported historical opening adjustments precede same-day trades.
    for entry in
      select entry_date as dated, 1 as priority, sequence_no, side, quantity,
        amount + commission as cost, commission
      from public.foreign_trades
      where portfolio_id = target_portfolio and owner_id = portfolio_owner and symbol = ticker
      union all
      select effective_on, case kind when 'opening' then 0 else 2 end,
        0, 'override', quantity, 0::numeric, 0::numeric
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
          commissions[tail] := entry.commission;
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
        when 'override' then
          select sum(remaining[i]), max(scale(remaining[i]))
            into held, share_scale from generate_series(head, tail) as lots(i);
          if held is null then
            raise exception 'No shares were held on this date for %.', ticker using errcode = '22023';
          end if;
          if held = entry.quantity then
            continue;
          end if;
          old_prefix := 0;
          allocated := 0;
          share_scale := least(16383, share_scale + scale(entry.quantity) + 36);
          for i in head..tail loop
            costs[i] := costs[i] * (remaining[i] / original[i]);
            commissions[i] := commissions[i] * (remaining[i] / original[i]);
            old_prefix := old_prefix + remaining[i];
            -- Use cumulative shares and assign the exact balance to the last lot.
            new_prefix := case when i = tail then entry.quantity
              else round(old_prefix * entry.quantity, share_scale) / held end;
            remaining[i] := trim_scale(new_prefix - allocated);
            if remaining[i] <= 0 then
              raise exception 'The share adjustment for % is too small to preserve its lots.', ticker
                using errcode = '22023';
            end if;
            original[i] := remaining[i];
            allocated := new_prefix;
          end loop;
      end case;
    end loop;

    select coalesce(sum(remaining[i]), 0),
      coalesce(sum(costs[i] * (remaining[i] / original[i])), 0),
      coalesce(sum(commissions[i] * (remaining[i] / original[i])), 0)
    into held, basis, buy_fees
    from generate_series(head, tail) as lots(i);

    if held > 0 then
      insert into public.foreign_holdings as h
        (owner_id, portfolio_id, market, symbol, currency, quantity, invested, buy_commission)
      values (portfolio_owner, target_portfolio, 'US', ticker, 'USD', held, basis, buy_fees)
      on conflict (portfolio_id, market, symbol) do update
        set quantity = excluded.quantity, invested = excluded.invested,
          buy_commission = excluded.buy_commission, updated_at = now()
        where (h.quantity, h.invested, h.buy_commission)
          is distinct from (excluded.quantity, excluded.invested, excluded.buy_commission);
    else
      delete from public.foreign_holdings h
        where h.portfolio_id = target_portfolio and h.owner_id = portfolio_owner and h.symbol = ticker;
    end if;
  end loop;
end;
$$;

create or replace function public.write_foreign_holding_adjustment(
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
  saved_kind text := 'override';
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
      and a.symbol = ticker
    returning a.kind into saved_kind;
    if not found then
      raise exception 'This manual override is no longer available.' using errcode = '22023';
    end if;
  elsif remove_adjustment then
    raise exception 'Choose a manual override to delete.' using errcode = '22023';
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
      (id, owner_id, portfolio_id, symbol, effective_on, kind, quantity)
    values (coalesce(adjustment_id, gen_random_uuid()), owner, target_portfolio, ticker,
      entry.effective_on, saved_kind, entry.quantity);
  end if;
  perform public.reconcile_foreign_holdings(target_portfolio);
end;
$$;

-- Rebuild positions using the trade ledger's cost and commissions.
select public.reconcile_foreign_holdings(portfolio_id)
from (select distinct portfolio_id from public.foreign_holding_adjustments) as portfolios;
