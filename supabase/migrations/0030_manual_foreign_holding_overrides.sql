-- Historical adjustments remain available to reconciliation and backup restore.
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
      and a.symbol = ticker and a.kind = 'override';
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
    if entry.kind is distinct from 'override' then
      raise exception 'Choose a manual holding override.' using errcode = '22023';
    end if;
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
