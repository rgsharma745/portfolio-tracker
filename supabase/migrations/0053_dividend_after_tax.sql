-- What INDmoney's dividend report adds for a US dividend: the USD/INR rate it used and the
-- amounts left after US tax. amount_usd and amount_inr stay the amounts before US tax, which
-- Schedule FA needs. All three are optional and only for US rows. After tax can be zero,
-- because the report rounds a dividend of a few cents to nothing.
alter table public.dividends
  add column exchange_rate numeric(18,6) check (exchange_rate > 0),
  add column amount_usd_after_tax numeric(18,2) check (amount_usd_after_tax >= 0),
  add column amount_inr_after_tax numeric(18,2) check (amount_inr_after_tax >= 0),
  add constraint dividends_after_tax_only_for_us check (
    market = 'US'
    or (exchange_rate is null and amount_usd_after_tax is null and amount_inr_after_tax is null)
  );
