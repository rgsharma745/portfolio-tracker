-- "Debit card" as a way of paying in Expenses. It has no card_id: saved cards are credit cards.
alter table public.recurring_expenses
  drop constraint recurring_expenses_paid_by_check,
  add constraint recurring_expenses_paid_by_check
    check (paid_by in ('upi','cash','debit','bank','card'));

alter table public.expense_entries
  drop constraint expense_entries_paid_by_check,
  add constraint expense_entries_paid_by_check
    check (paid_by in ('upi','cash','debit','bank','card'));
