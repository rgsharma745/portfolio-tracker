-- RSU vests can carry the perquisite payroll reported (INR, all shares before tax) and the tax rate
-- applied to it. The conversion rate and the tax paid follow from them, calculated here in numeric.
alter table public.equity_events
  add column perquisite_inr numeric(18, 2) check (perquisite_inr > 0 and perquisite_inr <> 'NaN'::numeric),
  add column tax_rate numeric(7, 4) check (tax_rate between 0 and 100),
  add constraint equity_events_payroll_vest_only check (
    (perquisite_inr is null and tax_rate is null) or (kind = 'vest' and fmv is not null)
  );

create function public.equity_payroll_values()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.currency = 'USD' and new.quantity * new.fmv > 0 then
    new.fx := round(new.perquisite_inr / (new.quantity * new.fmv), 8);
  end if;
  if new.tax_rate is not null then
    new.tax_paid_inr := round(new.perquisite_inr * new.tax_rate / 100, 2);
  end if;
  return new;
end;
$$;
revoke all on function public.equity_payroll_values() from public, anon, authenticated;

create trigger equity_payroll_values before insert or update on public.equity_events
  for each row when (new.perquisite_inr is not null)
  execute function public.equity_payroll_values();
