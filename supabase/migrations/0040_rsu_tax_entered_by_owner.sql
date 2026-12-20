-- The tax paid on an RSU vest is always the amount the owner enters, so payroll figures now set only
-- the INR per USD rate. Saved amounts are unchanged.
create or replace function public.equity_payroll_values()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.currency = 'USD' and new.quantity * new.fmv > 0 then
    new.fx := round(new.perquisite_inr / (new.quantity * new.fmv), 8);
  end if;
  return new;
end;
$$;
