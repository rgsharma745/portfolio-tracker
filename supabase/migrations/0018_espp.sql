create table public.espp_wallets (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid(),
  portfolio_id uuid not null,
  security_id uuid not null,
  currency text not null check (currency in ('INR', 'USD')),
  mode text not null check (mode in ('pooled', 'offering')),
  tracked_from date not null check (isfinite(tracked_from)),
  unique (owner_id, portfolio_id, security_id),
  unique (owner_id, portfolio_id, id),
  foreign key (owner_id, portfolio_id) references public.portfolios (owner_id, id) on delete cascade,
  foreign key (owner_id, security_id) references public.equity_securities (owner_id, id) deferrable
);

create table public.espp_offerings (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid(),
  portfolio_id uuid not null,
  wallet_id uuid not null,
  label text not null check (btrim(label) <> ''),
  starts_on date not null check (isfinite(starts_on)),
  ends_on date not null check (isfinite(ends_on) and ends_on >= starts_on),
  first_purchase_on date check (first_purchase_on between starts_on and ends_on),
  second_purchase_on date check (
    second_purchase_on between starts_on and ends_on
    and (first_purchase_on is null or second_purchase_on > first_purchase_on)
  ),
  reference text,
  unique (owner_id, portfolio_id, wallet_id, id),
  unique (owner_id, portfolio_id, wallet_id, label),
  foreign key (owner_id, portfolio_id) references public.portfolios (owner_id, id) on delete cascade,
  foreign key (owner_id, portfolio_id, wallet_id) references public.espp_wallets (owner_id, portfolio_id, id)
    deferrable initially deferred
);

create table public.espp_wallet_entries (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid(),
  portfolio_id uuid not null,
  wallet_id uuid not null,
  offering_id uuid,
  to_offering_id uuid,
  kind text not null check (kind in ('opening', 'deduction', 'refund', 'transfer', 'adjustment')),
  posted_on date not null check (isfinite(posted_on)),
  amount numeric(18, 2) not null check (amount <> 0 and amount <> 'NaN'::numeric),
  reference text,
  check (kind = 'adjustment' or amount > 0),
  check (kind <> 'adjustment' or nullif(btrim(reference), '') is not null),
  check ((kind = 'transfer') = (to_offering_id is not null)),
  check (kind <> 'transfer' or (offering_id is not null and offering_id <> to_offering_id)),
  foreign key (owner_id, portfolio_id) references public.portfolios (owner_id, id) on delete cascade,
  foreign key (owner_id, portfolio_id, wallet_id) references public.espp_wallets (owner_id, portfolio_id, id)
    deferrable initially deferred,
  foreign key (owner_id, portfolio_id, wallet_id, offering_id)
    references public.espp_offerings (owner_id, portfolio_id, wallet_id, id) deferrable initially deferred,
  foreign key (owner_id, portfolio_id, wallet_id, to_offering_id)
    references public.espp_offerings (owner_id, portfolio_id, wallet_id, id) deferrable initially deferred
);
create index on public.espp_wallet_entries (wallet_id, posted_on);
create unique index on public.espp_wallet_entries (wallet_id, offering_id) nulls not distinct where kind = 'opening';

-- Each funded purchase supplies its own wallet debit and optional separately dated refund.
create table public.espp_purchases (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid(),
  portfolio_id uuid not null,
  wallet_id uuid not null,
  offering_id uuid not null,
  purchased_on date not null check (isfinite(purchased_on)),
  scheduled_on date,
  delivered_on date check (delivered_on >= purchased_on),
  quantity numeric(18, 6) not null check (quantity > 0 and quantity <> 'NaN'::numeric),
  price numeric(18, 6) not null check (price > 0 and price <> 'NaN'::numeric),
  fees numeric(18, 6) not null default 0 check (fees >= 0 and fees <> 'NaN'::numeric),
  currency text not null check (currency in ('INR', 'USD')),
  funded_on date,
  wallet_amount numeric(18, 2) check (wallet_amount > 0 and wallet_amount <> 'NaN'::numeric),
  refund_on date check (isfinite(refund_on)),
  refund_amount numeric(18, 2) check (refund_amount > 0 and refund_amount <> 'NaN'::numeric),
  actual_cost_inr numeric(18, 2) check (actual_cost_inr > 0 and actual_cost_inr <> 'NaN'::numeric),
  reference text,
  reported_gain_inr numeric(18, 2) check (reported_gain_inr >= 0 and reported_gain_inr <> 'NaN'::numeric),
  payroll_fmv numeric(18, 6) check (payroll_fmv > 0 and payroll_fmv <> 'NaN'::numeric),
  payroll_fx numeric(18, 8) check (payroll_fx > 0 and payroll_fx <> 'NaN'::numeric),
  payroll_fx_on date,
  payroll_cost_inr numeric(18, 2) check (payroll_cost_inr >= 0 and payroll_cost_inr <> 'NaN'::numeric),
  tax_basis_inr numeric(18, 2) check (tax_basis_inr >= 0 and tax_basis_inr <> 'NaN'::numeric),
  unique (owner_id, portfolio_id, id),
  check ((wallet_amount is null) = (funded_on is null)),
  check ((refund_amount is null) = (refund_on is null)),
  check (refund_on is null or funded_on is not null),
  check (payroll_fx_on is null or payroll_fx is not null),
  foreign key (owner_id, portfolio_id) references public.portfolios (owner_id, id) on delete cascade,
  foreign key (owner_id, portfolio_id, wallet_id, offering_id)
    references public.espp_offerings (owner_id, portfolio_id, wallet_id, id) deferrable initially deferred
);
create index on public.espp_purchases (wallet_id, purchased_on);

alter table public.equity_sale_lots alter column event_id drop not null;
alter table public.equity_sale_lots add column espp_purchase_id uuid;
alter table public.equity_sale_lots
  add check (num_nonnulls(event_id, espp_purchase_id) = 1),
  add check (espp_purchase_id is null or exercise_deduction + tax_deduction = 0),
  add unique (sale_id, espp_purchase_id),
  add foreign key (owner_id, portfolio_id, espp_purchase_id)
    references public.espp_purchases (owner_id, portfolio_id, id) deferrable initially deferred;
create index on public.equity_sale_lots (espp_purchase_id);

do $$
declare t text;
begin
  foreach t in array array['espp_wallets', 'espp_offerings', 'espp_wallet_entries', 'espp_purchases']
  loop
    execute format('alter table public.%I enable row level security', t);
    execute format('create policy owner_all on public.%I for all to authenticated
      using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()))', t);
    execute format('revoke all on public.%I from public, anon, authenticated', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated, service_role', t);
    execute format('create trigger equity_lock_write before insert or update or delete on public.%I
      for each row execute function public.equity_lock_write()', t);
  end loop;
end $$;

-- Amounts always use the wallet currency. The two sides of a transfer share an ID.
create view public.v_espp_wallet_activity with (security_invoker = true) as
select id, owner_id, portfolio_id, wallet_id, offering_id, posted_on, kind, reference,
       case when kind in ('refund', 'transfer') then -amount else amount end as amount
from public.espp_wallet_entries
union all
select id, owner_id, portfolio_id, wallet_id, to_offering_id, posted_on, 'transfer_in', reference, amount
from public.espp_wallet_entries where kind = 'transfer'
union all
select id, owner_id, portfolio_id, wallet_id, offering_id, funded_on, 'purchase', reference, -wallet_amount
from public.espp_purchases where wallet_amount is not null
union all
select id, owner_id, portfolio_id, wallet_id, offering_id, refund_on, 'purchase_refund', reference, -refund_amount
from public.espp_purchases where refund_amount is not null;

create function public.validate_espp_wallet(p_wallet uuid)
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
    group by p.id having sum(a.quantity) > p.quantity
  ) then
    raise exception 'Check the delivery date and shares already sold from this ESPP purchase.' using errcode = 'P0001';
  end if;
end;
$$;
revoke all on function public.validate_espp_wallet(uuid) from public, anon, authenticated;

create function public.check_espp_write()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  row_before jsonb := to_jsonb(old);
  row_after jsonb := to_jsonb(new);
  before_wallet uuid := coalesce(row_before->>'wallet_id', row_before->>'id')::uuid;
  after_wallet uuid := coalesce(row_after->>'wallet_id', row_after->>'id')::uuid;
begin
  if tg_op = 'UPDATE' and before_wallet is distinct from after_wallet then
    raise exception 'The record cannot move to another wallet.' using errcode = 'P0001';
  end if;
  if tg_op = 'UPDATE' and tg_table_name = 'espp_wallets'
      and (row_before->>'currency', row_before->>'security_id') is distinct from
          (row_after->>'currency', row_after->>'security_id')
      and exists (select 1 from public.espp_offerings where wallet_id = after_wallet) then
    raise exception 'Choose the wallet company and currency before adding offerings.' using errcode = 'P0001';
  end if;
  perform public.validate_espp_wallet(coalesce(after_wallet, before_wallet));
  return null;
end;
$$;
revoke all on function public.check_espp_write() from public, anon, authenticated;

do $$
declare t text;
begin
  foreach t in array array['espp_wallets', 'espp_offerings', 'espp_wallet_entries', 'espp_purchases']
  loop
    execute format('create constraint trigger check_espp_write after insert or update or delete on public.%I
      deferrable initially deferred for each row execute function public.check_espp_write()', t);
  end loop;
end $$;

-- Restore credits and debits together so validation can see the complete wallet.
create function public.restore_espp_activity(p_entries jsonb, p_purchases jsonb)
returns void language plpgsql security invoker set search_path = '' as $$
begin
  insert into public.espp_wallet_entries
    select * from jsonb_populate_recordset(null::public.espp_wallet_entries, p_entries);
  insert into public.espp_purchases
    select * from jsonb_populate_recordset(null::public.espp_purchases, p_purchases);
end;
$$;
revoke all on function public.restore_espp_activity(jsonb, jsonb) from public, anon, authenticated;
grant execute on function public.restore_espp_activity(jsonb, jsonb) to service_role;
