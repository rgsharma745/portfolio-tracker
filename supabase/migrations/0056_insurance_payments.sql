-- Premiums paid on insurance policies: one row per payment (docs/DATA_MODEL.md, "Insurance
-- policies"). A ledger by the owner's choice. Not part of net worth or the daily snapshot.

alter table public.insurance_policies
  add constraint insurance_policies_owner_id_key unique (owner_id, id);

create table public.insurance_payments (
  id         uuid primary key default gen_random_uuid(),
  owner_id   uuid not null default auth.uid() references auth.users(id) on delete cascade,
  policy_id  uuid not null,
  paid_on    date not null,
  amount     numeric(14,2) not null check (amount > 0),
  -- The premium date this payment settled; null when the owner typed the payment in.
  due_date   date,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  -- One payment per premium date, so a premium is never recorded twice.
  constraint insurance_payments_policy_due_key unique (policy_id, due_date),
  constraint insurance_payments_policy_fkey foreign key (owner_id, policy_id)
    references public.insurance_policies (owner_id, id) on delete cascade
);
create index insurance_payments_owner_policy_idx
  on public.insurance_payments (owner_id, policy_id, paid_on);
create trigger t_insurance_payments_touch before update on public.insurance_payments
  for each row execute function public.touch_updated_at();
alter table public.insurance_payments enable row level security;
create policy "owner_all" on public.insurance_payments for all to authenticated
  using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));
revoke all on public.insurance_payments from public, anon;
grant select, insert, update, delete on public.insurance_payments to authenticated;
grant all on public.insurance_payments to service_role;

-- Mark paid: records the premium that is due and moves the policy's dates, both or neither.
-- p_due must still be the policy's due date, so a second click or another device cannot pay twice.
create function public.pay_insurance_premium(
  p_policy uuid, p_due date, p_paid_on date, p_amount numeric,
  p_next_due date default null, p_end date default null)
returns uuid
language plpgsql security invoker set search_path = '' as $$
declare
  v_payment uuid;
begin
  update public.insurance_policies
    set next_due_date = p_next_due, end_date = p_end
  where id = p_policy and next_due_date = p_due;
  if not found then
    raise exception 'This premium is no longer due. Refresh the page.';
  end if;
  insert into public.insurance_payments (policy_id, paid_on, amount, due_date)
  values (p_policy, p_paid_on, p_amount, p_due)
  returning id into v_payment;
  return v_payment;
end $$;

-- Undo of Mark paid: removes that payment and puts the policy's dates back.
create function public.undo_insurance_premium(p_payment uuid, p_end date default null)
returns void
language plpgsql security invoker set search_path = '' as $$
declare
  v_policy uuid;
  v_due    date;
begin
  delete from public.insurance_payments
  where id = p_payment and due_date is not null
  returning policy_id, due_date into v_policy, v_due;
  if not found then
    raise exception 'This payment was already removed.';
  end if;
  update public.insurance_policies
    set next_due_date = v_due, end_date = p_end
  where id = v_policy;
end $$;

revoke all on function public.pay_insurance_premium(uuid, date, date, numeric, date, date) from public, anon;
revoke all on function public.undo_insurance_premium(uuid, date) from public, anon;
grant execute on function public.pay_insurance_premium(uuid, date, date, numeric, date, date) to authenticated;
grant execute on function public.undo_insurance_premium(uuid, date) to authenticated;
