-- Tax on an RSU vest with payroll figures is the value of the shares given up for it:
-- shares withheld x FMV x INR per USD (1 for INR). The tax rate only suggests the share count.
-- With no shares withheld, the tax stays as entered.
create or replace function public.equity_payroll_values()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.currency = 'USD' and new.quantity * new.fmv > 0 then
    new.fx := round(new.perquisite_inr / (new.quantity * new.fmv), 8);
  end if;
  if new.tax_units * new.fmv > 0 then
    new.tax_paid_inr := round(new.tax_units * new.fmv * new.fx, 2);
  end if;
  return new;
end;
$$;

-- Recalculate the vests whose tax came from perquisite x rate. The trigger does the work.
update public.equity_events set tax_units = tax_units
where perquisite_inr is not null and tax_rate is not null and tax_units > 0;
