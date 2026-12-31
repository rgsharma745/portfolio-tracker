-- Expense tracker (docs/DATA_MODEL.md, "Expenses"): categories, monthly budgets, recurring items
-- and the ledger of expenses and income. A ledger by the owner's choice. Not part of net worth
-- or the daily snapshot, and separate from the credit card bills.

alter table public.credit_cards
  add constraint credit_cards_owner_id_key unique (owner_id, id);

-- Shared by every portfolio. A category with entries is retired (is_active = false), not deleted.
create table public.expense_categories (
  id         uuid primary key default gen_random_uuid(),
  owner_id   uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name       text not null check (length(trim(name)) between 1 and 40),
  kind       text not null default 'expense' check (kind in ('expense','income')),
  is_active  boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint expense_categories_owner_id_key unique (owner_id, id)
);
create unique index expense_categories_name_key
  on public.expense_categories (owner_id, kind, lower(trim(name)));

-- A budget holds from from_month until the next row for the same portfolio and category, so
-- changing it keeps earlier months as they were. A null amount ends the budget.
create table public.expense_budgets (
  id           uuid primary key default gen_random_uuid(),
  owner_id     uuid not null default auth.uid() references auth.users(id) on delete cascade,
  portfolio_id uuid not null,
  category_id  uuid not null,
  from_month   date not null check (extract(day from from_month) = 1),
  amount       numeric(14,2) check (amount > 0),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  constraint expense_budgets_month_key unique (portfolio_id, category_id, from_month),
  constraint expense_budgets_portfolio_fkey foreign key (owner_id, portfolio_id)
    references public.portfolios (owner_id, id) on delete cascade,
  constraint expense_budgets_category_fkey foreign key (owner_id, category_id)
    references public.expense_categories (owner_id, id) on delete cascade
);
create index expense_budgets_category_idx on public.expense_budgets (owner_id, category_id);

-- Items that repeat every month, such as rent or salary. Nothing is added on its own: the app
-- offers each one when it is due and the owner adds it.
create table public.recurring_expenses (
  id           uuid primary key default gen_random_uuid(),
  owner_id     uuid not null default auth.uid() references auth.users(id) on delete cascade,
  portfolio_id uuid not null,
  category_id  uuid not null,
  amount       numeric(14,2) not null check (amount > 0),
  -- A day the month does not have means its last day.
  day_of_month smallint not null check (day_of_month between 1 and 31),
  start_month  date not null check (extract(day from start_month) = 1),
  end_month    date check (extract(day from end_month) = 1),
  is_active    boolean not null default true,
  -- Null for income.
  paid_by      text check (paid_by in ('upi','cash','bank','card')),
  card_id      uuid,
  note         text check (length(trim(note)) between 1 and 200),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  constraint recurring_expenses_owner_id_key unique (owner_id, id),
  constraint recurring_expenses_months check (end_month >= start_month),
  constraint recurring_expenses_card check (card_id is null or paid_by is not distinct from 'card'),
  constraint recurring_expenses_portfolio_fkey foreign key (owner_id, portfolio_id)
    references public.portfolios (owner_id, id) on delete cascade,
  constraint recurring_expenses_category_fkey foreign key (owner_id, category_id)
    references public.expense_categories (owner_id, id),
  constraint recurring_expenses_card_fkey foreign key (owner_id, card_id)
    references public.credit_cards (owner_id, id) on delete set null (card_id)
);
create index recurring_expenses_portfolio_idx on public.recurring_expenses (owner_id, portfolio_id);
create index recurring_expenses_category_idx on public.recurring_expenses (owner_id, category_id);
create index recurring_expenses_card_idx on public.recurring_expenses (owner_id, card_id);

-- One row per expense or income; its category says which.
create table public.expense_entries (
  id              uuid primary key default gen_random_uuid(),
  owner_id        uuid not null default auth.uid() references auth.users(id) on delete cascade,
  portfolio_id    uuid not null,
  category_id     uuid not null,
  spent_on        date not null,
  amount          numeric(14,2) not null check (amount > 0),
  -- Null for income. 'card' without a card_id: the card was deleted.
  paid_by         text check (paid_by in ('upi','cash','bank','card')),
  card_id         uuid,
  note            text check (length(trim(note)) between 1 and 200),
  -- The recurring item this came from and the month it was added for.
  recurring_id    uuid,
  recurring_month date check (extract(day from recurring_month) = 1),
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  -- A recurring item is added at most once a month.
  constraint expense_entries_recurring_key unique (recurring_id, recurring_month),
  constraint expense_entries_recurring check (recurring_id is null or recurring_month is not null),
  constraint expense_entries_card check (card_id is null or paid_by is not distinct from 'card'),
  constraint expense_entries_portfolio_fkey foreign key (owner_id, portfolio_id)
    references public.portfolios (owner_id, id) on delete cascade,
  constraint expense_entries_category_fkey foreign key (owner_id, category_id)
    references public.expense_categories (owner_id, id),
  constraint expense_entries_card_fkey foreign key (owner_id, card_id)
    references public.credit_cards (owner_id, id) on delete set null (card_id),
  constraint expense_entries_recurring_fkey foreign key (owner_id, recurring_id)
    references public.recurring_expenses (owner_id, id) on delete set null (recurring_id)
);
create index expense_entries_owner_date_idx on public.expense_entries (owner_id, spent_on);
create index expense_entries_portfolio_idx on public.expense_entries (owner_id, portfolio_id);
create index expense_entries_category_idx on public.expense_entries (owner_id, category_id);
create index expense_entries_card_idx on public.expense_entries (owner_id, card_id);

create trigger t_expense_categories_touch before update on public.expense_categories
  for each row execute function public.touch_updated_at();
create trigger t_expense_budgets_touch before update on public.expense_budgets
  for each row execute function public.touch_updated_at();
create trigger t_recurring_expenses_touch before update on public.recurring_expenses
  for each row execute function public.touch_updated_at();
create trigger t_expense_entries_touch before update on public.expense_entries
  for each row execute function public.touch_updated_at();

alter table public.expense_categories enable row level security;
alter table public.expense_budgets enable row level security;
alter table public.recurring_expenses enable row level security;
alter table public.expense_entries enable row level security;

create policy "owner_all" on public.expense_categories for all to authenticated
  using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));
create policy "owner_all" on public.expense_budgets for all to authenticated
  using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));
create policy "owner_all" on public.recurring_expenses for all to authenticated
  using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));
create policy "owner_all" on public.expense_entries for all to authenticated
  using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));

revoke all on public.expense_categories, public.expense_budgets, public.recurring_expenses,
  public.expense_entries from public, anon;
grant select, insert, update, delete on public.expense_categories, public.expense_budgets,
  public.recurring_expenses, public.expense_entries to authenticated;
grant all on public.expense_categories, public.expense_budgets, public.recurring_expenses,
  public.expense_entries to service_role;
