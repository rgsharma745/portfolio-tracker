alter table public.foreign_holding_adjustments
  drop constraint foreign_holding_adjustments_check,
  add constraint foreign_holding_adjustments_check check (
    (kind = 'split' and shares_before is not null and shares_after is not null
      and shares_before <> shares_after and quantity is null and invested is null)
    or (kind = 'override' and quantity is not null
      and shares_before is null and shares_after is null)
  );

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

    -- A split is effective before trades on its date. An override is the closing position.
    for entry in
      select entry_date as dated, 1 as priority, sequence_no, side, quantity, amount + commission as cost, commission,
        null::integer as shares_before, null::integer as shares_after
      from public.foreign_trades
      where portfolio_id = target_portfolio and owner_id = portfolio_owner and symbol = ticker
      union all
      select effective_on, case kind when 'split' then 0 else 2 end, 0, kind, quantity, invested, 0::numeric,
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
        when 'split' then
          for i in head..tail loop
            -- Carry each surviving lot's cost into its new split-adjusted quantity.
            costs[i] := costs[i] * (remaining[i] / original[i]);
            commissions[i] := commissions[i] * (remaining[i] / original[i]);
            remaining[i] := trim_scale((remaining[i] * entry.shares_after) / entry.shares_before);
            original[i] := remaining[i];
          end loop;
        when 'override' then
          if entry.cost is not null then
            -- Preserve the explicit total on older overrides and recover the known buy fees.
            select coalesce(sum(commissions[i] * (remaining[i] / original[i])), 0)
              into buy_fees from generate_series(head, tail) as lots(i);
            original := array[entry.quantity];
            remaining := array[entry.quantity];
            costs := array[entry.cost];
            commissions := array[least(buy_fees, entry.cost)];
            head := 1;
            tail := 1;
          else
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
          end if;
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

-- Recover known buy fees on positions with saved overrides.
select public.reconcile_foreign_holdings(portfolio_id)
from (select distinct portfolio_id from public.foreign_holding_adjustments where kind = 'override') as portfolios;
