create or replace function public.keep_equity_security_identity()
returns trigger language plpgsql set search_path = '' as $$
begin
  if (new.market, new.symbol, new.currency) is distinct from (old.market, old.symbol, old.currency)
     and (exists (select 1 from public.equity_grants where security_id = old.id)
       or exists (select 1 from public.espp_wallets where security_id = old.id)) then
    raise exception 'A company with employee equity records cannot change market, ticker or currency.' using errcode = 'P0001';
  end if;
  return new;
end;
$$;

create view public.v_espp_lots with (security_invoker = true) as
with sold as (
  select espp_purchase_id, sum(quantity) as units
  from public.equity_sale_lots where espp_purchase_id is not null group by espp_purchase_id
), lots as (
  select p.id, p.owner_id, p.portfolio_id, w.security_id, p.offering_id, p.delivered_on as allotted_on,
    p.quantity, coalesce(sold.units, 0) as sold_units,
    case when p.delivered_on is null then 0 else p.quantity - coalesce(sold.units, 0) end as held_units,
    case when w.currency = 'INR' and p.wallet_amount is not null then p.wallet_amount
         when p.actual_cost_inr is not null then p.actual_cost_inr
         when p.currency = 'INR' then p.quantity * p.price + p.fees end as cost_inr,
    p.tax_basis_inr,
    case when c.market = 'PRIVATE' then c.private_price else m.close end as current_price,
    case when c.currency = 'INR' then 1 else fx.rate end as current_fx
  from public.espp_purchases p
  join public.espp_wallets w on w.id = p.wallet_id
  join public.equity_securities c on c.id = w.security_id
  left join sold on sold.espp_purchase_id = p.id
  left join public.stock_price_latest m on m.market = c.market and m.symbol = c.symbol
  left join public.fx_latest fx on fx.pair = 'USDINR'
)
select lots.*,
  cost_inr / quantity as basis_per_share_inr,
  held_units * cost_inr / quantity as held_basis_inr,
  case when held_units = 0 then 0 else held_units * current_price * current_fx end as value_inr
from lots;

create view public.v_espp_wallet_values with (security_invoker = true) as
select w.id, w.owner_id, w.portfolio_id, w.security_id, w.currency,
  coalesce(sum(a.amount), 0) as balance,
  case when coalesce(sum(a.amount), 0) = 0 then 0
       else sum(a.amount) * case when w.currency = 'INR' then 1 else fx.rate end end as value_inr
from public.espp_wallets w
left join public.v_espp_wallet_activity a on a.wallet_id = w.id
left join public.fx_latest fx on fx.pair = 'USDINR'
group by w.id, fx.rate;

revoke all on public.v_espp_wallet_activity, public.v_espp_wallet_values, public.v_espp_lots from public, anon, authenticated;
grant select on public.v_espp_wallet_activity, public.v_espp_wallet_values, public.v_espp_lots to authenticated, service_role;

create or replace view public.v_equity_portfolio_values with (security_invoker = true) as
select owner_id, portfolio_id, sum(coalesce(value_inr, 0)) as value_inr
from (
  select owner_id, portfolio_id, value_inr from public.v_equity_lots
  union all
  select owner_id, portfolio_id, value_inr from public.v_espp_lots where held_units > 0
) lots
group by owner_id, portfolio_id;

-- The two sources keep independent purchase and grant records while sharing sale fees and receipts.
create or replace view public.v_equity_sale_details with (security_invoker = true) as
with sale_totals as (
  select sale_id, sum(quantity) as total_quantity, sum(exercise_deduction + tax_deduction) as deductions
  from public.equity_sale_lots group by sale_id
), allocations as (
  select a.id, a.owner_id, a.portfolio_id, a.sale_id, a.event_id, a.quantity,
    a.exercise_deduction, a.tax_deduction, lot.grant_id, coalesce(lot.allotted_on, esp.allotted_on) as allotted_on,
    s.sold_on, s.security_id, s.currency, s.fx, s.bank_on, s.bank_inr as sale_bank_inr,
    s.sold_on - coalesce(lot.allotted_on, esp.allotted_on) as holding_days,
    case when a.event_id is not null and s.sold_on >= date '2024-07-23' then
      case when s.sold_on > (lot.allotted_on + case when sec.market = 'IN' then interval '12 months'
                                                       else interval '24 months' end)::date
           then 'Long-term' else 'Short-term' end
    end as classification,
    a.quantity * s.price as gross,
    total.total_quantity * s.price - s.brokerage - s.other_fees as sale_net,
    total.total_quantity,
    total.deductions,
    a.quantity * coalesce(lot.basis_per_share_inr, esp.basis_per_share_inr) as basis_inr,
    a.espp_purchase_id, a.quantity * esp.tax_basis_inr / esp.quantity as tax_basis_inr
  from public.equity_sale_lots a
  join sale_totals total on total.sale_id = a.sale_id
  join public.equity_sales s on s.id = a.sale_id
  left join public.v_equity_lots lot on lot.id = a.event_id
  left join public.v_espp_lots esp on esp.id = a.espp_purchase_id
  join public.equity_securities sec on sec.id = s.security_id
), payouts as (
  select allocations.*, sale_net * quantity / total_quantity as net,
    sale_net - deductions as sale_payout
  from allocations
), proceeds as (
  select payouts.*, net - exercise_deduction - tax_deduction as payout,
    case when currency = 'USD' then sale_bank_inr / nullif(sale_payout, 0) end as effective_fx
  from payouts
), credits as (
  select proceeds.*,
    case when sale_bank_inr is null then null when sale_payout = 0 then 0
         else sale_bank_inr * payout / sale_payout end as bank_inr
  from proceeds
), realized as (
  select credits.*, case when bank_inr is null then net * fx
    else bank_inr + (exercise_deduction + tax_deduction) * coalesce(effective_fx, fx) end as proceeds_inr
  from credits
)
select id, owner_id, portfolio_id, sale_id, event_id, quantity, exercise_deduction, tax_deduction,
  grant_id, allotted_on, sold_on, security_id, currency, fx, bank_on, sale_bank_inr, holding_days,
  classification, gross, sale_net, total_quantity, deductions, basis_inr, net, sale_payout, payout,
  effective_fx, bank_inr, proceeds_inr - basis_inr as realized_inr,
  (proceeds_inr - basis_inr) / nullif(basis_inr, 0) * 100 as return_percent,
  espp_purchase_id, tax_basis_inr, proceeds_inr - tax_basis_inr as tax_realized_inr
from realized;

alter table public.portfolio_snapshots
  add column espp_wallet_value numeric(18, 2) not null default 0,
  add column espp_pending_value numeric(18, 2) not null default 0;

create or replace function public.save_equity_sale(
  p_id uuid, p_portfolio uuid, p_security uuid, p_sold_on date, p_price numeric,
  p_brokerage numeric, p_other_fees numeric, p_currency text, p_fx numeric,
  p_lots jsonb, p_bank_inr numeric default null, p_bank_on date default null, p_notes text default null
)
returns void language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  cutoff date := (now() at time zone 'Asia/Kolkata')::date;
  sale public.equity_sales;
  grant_id uuid;
  wallet uuid;
begin
  if actor is null then raise exception 'Sign in to save sales.' using errcode = '42501'; end if;
  perform public.lock_equity_portfolio(actor, p_portfolio);

  if p_sold_on > cutoff or p_bank_on > cutoff then
    raise exception 'Sale and bank dates cannot be in the future.' using errcode = 'P0001';
  end if;
  if p_lots is null or jsonb_typeof(p_lots) <> 'array' or jsonb_array_length(p_lots) = 0 then
    raise exception 'Allocate the sale to at least one lot.' using errcode = 'P0001';
  end if;

  insert into public.equity_sales (
    id, owner_id, portfolio_id, security_id, sold_on, price, brokerage, other_fees,
    currency, fx, bank_inr, bank_on, notes
  ) values (
    p_id, actor, p_portfolio, p_security, p_sold_on, p_price, p_brokerage, p_other_fees,
    p_currency, p_fx, p_bank_inr, p_bank_on, p_notes
  )
  on conflict (id) do update set sold_on = excluded.sold_on, price = excluded.price,
    brokerage = excluded.brokerage, other_fees = excluded.other_fees, currency = excluded.currency,
    fx = excluded.fx, bank_inr = excluded.bank_inr, bank_on = excluded.bank_on, notes = excluded.notes
  where equity_sales.owner_id = actor and equity_sales.portfolio_id = p_portfolio
    and equity_sales.security_id = p_security
  returning * into sale;
  if not found then raise exception 'Sale unavailable.' using errcode = 'P0001'; end if;

  delete from public.equity_sale_lots where sale_id = sale.id and owner_id = actor;
  insert into public.equity_sale_lots (
    owner_id, portfolio_id, sale_id, event_id, espp_purchase_id, quantity, exercise_deduction, tax_deduction
  )
  select actor, p_portfolio, sale.id, l.event_id, l.espp_purchase_id, l.quantity,
    coalesce(l.exercise_deduction, 0), coalesce(l.tax_deduction, 0)
  from jsonb_to_recordset(p_lots) as l(
    event_id uuid, espp_purchase_id uuid, quantity numeric, exercise_deduction numeric, tax_deduction numeric
  );
  if exists (
    select 1 from public.equity_sale_lots a
    left join public.equity_events e on e.id = a.event_id and e.owner_id = actor and e.portfolio_id = p_portfolio
    where a.sale_id = sale.id and a.event_id is not null and e.id is null
  ) then
    raise exception 'One or more sale lots are unavailable in this portfolio.' using errcode = 'P0001';
  end if;

  -- Check payout per lot using the same quantity-weighted fees as the read view.
  if exists (
    select 1 from (
      select a.*, sum(a.quantity) over () as total_quantity
      from public.equity_sale_lots a where a.sale_id = sale.id
    ) a
    where a.quantity * (sale.price * a.total_quantity - sale.brokerage - sale.other_fees)
      < (a.exercise_deduction + a.tax_deduction) * a.total_quantity
  ) then
    raise exception 'Charges and cashless deductions cannot exceed the proceeds for a lot.' using errcode = 'P0001';
  end if;
  if sale.bank_inr > 0 and (
    select sum(a.quantity) * sale.price - sale.brokerage - sale.other_fees
      - sum(a.exercise_deduction + a.tax_deduction)
    from public.equity_sale_lots a where a.sale_id = sale.id
  ) = 0 then
    raise exception 'A sale with no payout cannot have a positive bank credit.' using errcode = 'P0001';
  end if;

  for grant_id in select distinct e.grant_id from public.equity_sale_lots a
    join public.equity_events e on e.id = a.event_id
    where a.sale_id = sale.id
  loop
    perform public.validate_equity_grant(actor, p_portfolio, grant_id);
  end loop;
  if exists (
    select 1 from public.equity_sale_lots a
    left join public.espp_purchases p
      on p.id = a.espp_purchase_id and p.owner_id = actor and p.portfolio_id = p_portfolio
    where a.sale_id = sale.id and a.espp_purchase_id is not null and p.id is null
  ) then
    raise exception 'One or more ESPP lots are unavailable in this portfolio.' using errcode = 'P0001';
  end if;
  for wallet in select distinct p.wallet_id from public.equity_sale_lots a
    join public.espp_purchases p on p.id = a.espp_purchase_id
    where a.sale_id = sale.id
  loop
    perform public.validate_espp_wallet(wallet);
  end loop;
end;
$$;

create or replace function public.export_equity_ledger()
returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object(
    'equity_securities', (select coalesce(jsonb_agg(s order by s.id), '[]') from public.equity_securities s),
    'equity_grants', (select coalesce(jsonb_agg(g order by g.id), '[]') from public.equity_grants g),
    'equity_schedule', (select coalesce(jsonb_agg(s order by s.id), '[]') from public.equity_schedule s),
    'equity_events', (select coalesce(jsonb_agg(e order by e.id), '[]') from public.equity_events e),
    'equity_sales', (select coalesce(jsonb_agg(s order by s.id), '[]') from public.equity_sales s),
    'equity_sale_lots', (select coalesce(jsonb_agg(l order by l.id), '[]') from public.equity_sale_lots l),
    'espp_wallets', (select coalesce(jsonb_agg(e order by e.id), '[]') from public.espp_wallets e),
    'espp_offerings', (select coalesce(jsonb_agg(e order by e.id), '[]') from public.espp_offerings e),
    'espp_wallet_entries', (select coalesce(jsonb_agg(e order by e.id), '[]') from public.espp_wallet_entries e),
    'espp_purchases', (select coalesce(jsonb_agg(e order by e.id), '[]') from public.espp_purchases e)
  );
$$;
