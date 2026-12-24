-- Income tax slab of the person a portfolio belongs to, in percent. It is used only for the
-- estimated tax on short-term fund gains that are taxed as income. Null means not set.
alter table public.portfolios
  add column tax_slab smallint check (tax_slab between 0 and 100);
