create table public.foreign_wallet_movements (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  portfolio_id uuid not null references public.portfolios(id) on delete cascade,
  currency text not null default 'USD' check (currency = 'USD'),
  entry_date date not null,
  side text not null check (side in ('deposit', 'withdrawal')),
  inr_amount numeric not null check (inr_amount >= 0 and inr_amount < 1e18),
  gst numeric check (gst >= 0 and gst < 1e18),
  tcs numeric check (tcs >= 0 and tcs < 1e18),
  bank_fee numeric check (bank_fee >= 0 and bank_fee < 1e18),
  exchange_rate numeric not null check (exchange_rate > 0 and exchange_rate < 1e18),
  amount numeric not null check (amount > 0 and amount < 1e18)
);

create table public.foreign_trades (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  portfolio_id uuid not null references public.portfolios(id) on delete cascade,
  market text not null default 'US' check (market = 'US'),
  currency text not null default 'USD' check (currency = 'USD'),
  entry_date date not null,
  side text not null check (side in ('buy', 'sell')),
  symbol text not null check (symbol ~ '^[A-Z0-9][A-Z0-9.-]{0,19}$'),
  quantity numeric not null check (quantity > 0 and quantity < 1e18),
  price numeric not null check (price > 0 and price < 1e18),
  amount numeric not null check (amount > 0 and amount < 1e18),
  commission numeric not null check (commission >= 0 and commission < 1e18),
  sequence_no bigint not null,
  unique (portfolio_id, sequence_no)
);

create index on public.foreign_wallet_movements (portfolio_id);
create index on public.foreign_wallet_movements (owner_id);
create index on public.foreign_trades (owner_id);
alter table public.foreign_wallet_movements enable row level security;
alter table public.foreign_trades enable row level security;
create policy foreign_wallet_owner on public.foreign_wallet_movements for select to authenticated
  using (owner_id = (select auth.uid()));
create policy foreign_trade_owner on public.foreign_trades for select to authenticated
  using (owner_id = (select auth.uid()));
revoke all on public.foreign_wallet_movements, public.foreign_trades from public, anon, authenticated;
grant select on public.foreign_wallet_movements, public.foreign_trades to authenticated;
grant select, insert, delete on public.foreign_wallet_movements, public.foreign_trades to service_role;

-- Total sold units consume the earliest buy lots first. The write RPC checks
-- chronological inventory, so no sale can consume units from a later buy.
create view public.v_stock_positions with (security_invoker = true) as
select id, owner_id, portfolio_id, market, symbol, name, currency, quantity, avg_price,
       invested, created_at, updated_at
from public.stock_holdings
union all
select (array_agg(id order by entry_date, sequence_no))[1],
       owner_id, portfolio_id, market, symbol, null::text, currency,
       sum(remaining), sum(remaining_cost) / sum(remaining), sum(remaining_cost),
       min(entry_date)::timestamptz, max(entry_date)::timestamptz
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
    window lot_order as (partition by owner_id, portfolio_id, market, currency, symbol
      order by entry_date, sequence_no)
  ) as units
  where side = 'buy'
) as lots
where remaining > 0
group by owner_id, portfolio_id, market, currency, symbol;

create view public.v_foreign_wallet_balances with (security_invoker = true) as
select owner_id, portfolio_id, currency, sum(delta) as balance
from (
  select owner_id, portfolio_id, currency,
    case when side = 'deposit' then amount else -amount end as delta
  from public.foreign_wallet_movements
  union all
  select owner_id, portfolio_id, currency,
    case when side = 'sell' then amount else -amount end - commission
  from public.foreign_trades
) as movements
group by owner_id, portfolio_id, currency;

revoke all on public.v_stock_positions, public.v_foreign_wallet_balances from public, anon;
grant select on public.v_stock_positions, public.v_foreign_wallet_balances to authenticated, service_role;

alter table public.portfolio_snapshots
  add column foreign_wallet_value numeric(18, 2) not null default 0;

create function public.write_foreign_ledger(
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

revoke all on function public.write_foreign_ledger(uuid, text, jsonb, text, uuid, boolean, jsonb, integer[])
  from public, anon;
grant execute on function public.write_foreign_ledger(uuid, text, jsonb, text, uuid, boolean, jsonb, integer[])
  to authenticated;
