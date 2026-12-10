alter table public.foreign_wallet_movements
  drop constraint foreign_wallet_movements_entry_fields_check,
  add constraint foreign_wallet_movements_entry_fields_check check (
    (side in ('deposit', 'withdrawal') and amount > 0
      and inr_amount is not null and exchange_rate is not null
      and symbol is null and name is null and gross_amount is null and tax_withheld is null)
    or
    (side = 'dividend' and symbol is not null and symbol ~ '^[A-Z0-9][A-Z0-9.-]{0,19}$'
      and gross_amount is not null and tax_withheld is not null
      and inr_amount is null and gst is null and tcs is null and bank_fee is null)
  );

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
  import_identity jsonb;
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
        -- A rate entered after a dividend import is not part of the statement row's identity.
        import_identity := case when normalized ->> 'side' = 'dividend'
          then normalized - 'exchange_rate' else normalized end;
        seen := seen || jsonb_build_array(import_identity);
        select count(*) into candidate_count from jsonb_array_elements(seen) where value = import_identity;
        execute format('select count(*) from public.%I t where t.portfolio_id = $1
          and t.owner_id = $2 and not (t.id = any($4)) and to_jsonb(t) - array[''id'', ''owner_id'', ''portfolio_id'', ''sequence_no'']
            - case when t.side = ''dividend'' then array[''exchange_rate''] else array[]::text[] end = $3',
          relation) into existing_count using target_portfolio, owner, import_identity, inserted_ids;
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
