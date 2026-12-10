alter table public.foreign_wallet_movements
  drop constraint foreign_wallet_movements_side_check,
  drop constraint foreign_wallet_movements_amount_check,
  alter column inr_amount drop not null,
  alter column exchange_rate drop not null,
  add column symbol text,
  add column name text,
  add column gross_amount numeric check (gross_amount >= 0 and gross_amount < 1e18),
  add column tax_withheld numeric check (tax_withheld >= 0 and tax_withheld < 1e18),
  add constraint foreign_wallet_movements_amount_check check (amount >= 0 and amount < 1e18),
  add constraint foreign_wallet_movements_entry_fields_check check (
    (side in ('deposit', 'withdrawal') and amount > 0
      and inr_amount is not null and exchange_rate is not null
      and symbol is null and name is null and gross_amount is null and tax_withheld is null)
    or
    (side = 'dividend' and symbol is not null and symbol ~ '^[A-Z0-9][A-Z0-9.-]{0,19}$'
      and gross_amount is not null and tax_withheld is not null
      and inr_amount is null and exchange_rate is null and gst is null and tcs is null and bank_fee is null)
  );

create or replace view public.v_foreign_wallet_balances with (security_invoker = true) as
select owner_id, portfolio_id, currency, sum(delta) as balance
from (
  select owner_id, portfolio_id, currency,
    case when side = 'withdrawal' then -amount else amount end as delta
  from public.foreign_wallet_movements
  union all
  select owner_id, portfolio_id, currency,
    case when side = 'sell' then amount else -amount end - commission
  from public.foreign_trades
) as movements
group by owner_id, portfolio_id, currency;
