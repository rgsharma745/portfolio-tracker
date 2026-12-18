-- Null tax_units means salary deduction, including purchases restored from older backups.
alter table public.espp_purchases
  add column tax_units numeric(18,6) check (tax_units > 0 and tax_units <= quantity),
  add column tax_paid_inr numeric(18,2) check (tax_paid_inr >= 0 and tax_paid_inr <> 'NaN'::numeric);

create or replace function public.validate_espp_wallet(p_wallet uuid)
returns void language plpgsql set search_path = '' as $$
declare
  w public.espp_wallets;
  cutoff date := (now() at time zone 'Asia/Kolkata')::date;
begin
  select * into w from public.espp_wallets where id = p_wallet;
  if not found then return; end if;
  if w.tracked_from > cutoff then
    raise exception 'The wallet start date cannot be in the future.' using errcode = 'P0001';
  end if;
  if exists (
    select 1 from public.espp_wallet_entries e where e.wallet_id = w.id and (
      e.posted_on not between w.tracked_from and cutoff
      or (e.kind = 'opening' and e.posted_on <> w.tracked_from)
      or (w.mode = 'offering' and e.offering_id is null)
    )
  ) then
    raise exception 'Check the wallet entry date and offering. Opening balances use the wallet start date.' using errcode = 'P0001';
  end if;
  if exists (
    select 1 from public.espp_purchases p
    join public.espp_offerings o on o.id = p.offering_id
    where p.wallet_id = w.id and (
      p.purchased_on not between o.starts_on and least(o.ends_on, cutoff)
      or p.delivered_on > cutoff or p.refund_on not between w.tracked_from and cutoff or p.payroll_fx_on > cutoff
      or (p.scheduled_on is not null and p.scheduled_on is distinct from o.first_purchase_on
         and p.scheduled_on is distinct from o.second_purchase_on)
      or (p.wallet_amount is null and p.purchased_on >= w.tracked_from)
      or (p.wallet_amount is not null and (p.purchased_on < w.tracked_from
        or p.funded_on not between w.tracked_from and cutoff))
      or (p.actual_cost_inr is not null and p.wallet_amount is not null and w.currency = 'INR')
    )
  ) then
    raise exception 'Check the purchase dates, scheduled date and wallet funding.' using errcode = 'P0001';
  end if;
  if exists (
    select 1 from (
      select sum(sum(a.amount)) over (
        partition by case when w.mode = 'offering' then a.offering_id end
        order by a.posted_on
      ) as balance
      from public.v_espp_wallet_activity a where a.wallet_id = w.id
      group by case when w.mode = 'offering' then a.offering_id end, a.posted_on
    ) daily where balance < 0
  ) then
    raise exception 'This change would leave the wallet or offering short on a posted date.' using errcode = 'P0001';
  end if;
  if exists (
    select 1 from public.espp_purchases p
    join public.equity_sale_lots a on a.espp_purchase_id = p.id
    join public.equity_sales s on s.id = a.sale_id
    where p.wallet_id = w.id
      and (s.security_id <> w.security_id or p.delivered_on is null or s.sold_on < p.delivered_on)
  ) or exists (
    select 1 from public.espp_purchases p
    join public.equity_sale_lots a on a.espp_purchase_id = p.id
    where p.wallet_id = w.id
    group by p.id having sum(a.quantity) > p.quantity - coalesce(p.tax_units, 0)
  ) then
    raise exception 'Check the delivery date and shares already sold from this ESPP purchase.' using errcode = 'P0001';
  end if;
end;
$$;

create or replace view public.v_espp_lots with (security_invoker = true) as
with sold as (
  select espp_purchase_id, sum(quantity) as units
  from public.equity_sale_lots where espp_purchase_id is not null group by espp_purchase_id
), lots as (
  select p.id, p.owner_id, p.portfolio_id, w.security_id, p.offering_id, p.delivered_on as allotted_on,
    p.quantity, coalesce(sold.units, 0) as sold_units,
    case when p.delivered_on is null then 0 else p.quantity - coalesce(p.tax_units, 0) - coalesce(sold.units, 0) end as held_units,
    case when w.currency = 'INR' and p.wallet_amount is not null then p.wallet_amount
         when p.actual_cost_inr is not null then p.actual_cost_inr
         when p.currency = 'INR' then p.quantity * p.price + p.fees end as cost_inr,
    p.tax_basis_inr, p.tax_units,
    case when c.market = 'PRIVATE' then c.private_price else m.close end as current_price,
    case when c.currency = 'INR' then 1 else fx.rate end as current_fx
  from public.espp_purchases p
  join public.espp_wallets w on w.id = p.wallet_id
  join public.equity_securities c on c.id = w.security_id
  left join sold on sold.espp_purchase_id = p.id
  left join public.stock_price_latest m on m.market = c.market and m.symbol = c.symbol
  left join public.fx_latest fx on fx.pair = 'USDINR'
)
select id, owner_id, portfolio_id, security_id, offering_id, allotted_on, quantity, sold_units,
  held_units, cost_inr, tax_basis_inr, current_price, current_fx,
  cost_inr / quantity as basis_per_share_inr,
  held_units * cost_inr / quantity as held_basis_inr,
  case when held_units = 0 then 0 else held_units * current_price * current_fx end as value_inr,
  case when allotted_on is not null or tax_units = quantity then 0
       else cost_inr * (quantity - coalesce(tax_units, 0)) / quantity end as pending_cost_inr
from lots;
