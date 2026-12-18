-- Allocate the entire contribution across the shares left after sell to cover.
-- Ordinary sales consume that adjusted unit cost via v_equity_sale_details.
-- Keep gross quantity for payroll and independently reported tax basis.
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
    p.tax_basis_inr, p.quantity - coalesce(p.tax_units, 0) as net_units,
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
  cost_inr / nullif(net_units, 0) as basis_per_share_inr,
  case when held_units = 0 then 0 else held_units * cost_inr / net_units end as held_basis_inr,
  case when held_units = 0 then 0 else held_units * current_price * current_fx end as value_inr,
  case when allotted_on is not null or net_units = 0 then 0
       else cost_inr end as pending_cost_inr
from lots;
