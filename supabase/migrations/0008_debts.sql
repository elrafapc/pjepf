-- T16 — Debts (ADR-033). The tables debts and debt_balances exist since 0002 with RLS; this adds
-- what the screens need and the link from a plan item to a debt.
--
-- debts: start month, optional installment amount and count (informational: the balance always
-- comes from the bank statement, never from an amortization schedule). total_cents is the original
-- amount.
-- recurring_items / month_entries: an outflow item may point at a debt; paying it puts that debt
-- on the transaction it creates (transactions.debt_id, 0002). Composite foreign keys keep the
-- link inside the household.

alter table public.debts add column start_month public.month_start;
update public.debts set start_month = date_trunc('month', created_at)::date where start_month is null;
alter table public.debts alter column start_month set not null;

alter table public.debts add column installment_cents bigint check (installment_cents is null or installment_cents > 0);
alter table public.debts add column installment_count integer check (installment_count is null or installment_count > 0);

alter table public.recurring_items add column debt_id uuid;
alter table public.recurring_items
  add foreign key (household_id, debt_id) references public.debts (household_id, id),
  add check (debt_id is null or kind in ('fixed', 'other_outflow'));

alter table public.month_entries add column debt_id uuid;
alter table public.month_entries
  add foreign key (household_id, debt_id) references public.debts (household_id, id),
  add check (debt_id is null or kind in ('fixed', 'other_outflow'));

create index recurring_items_debt_idx on public.recurring_items (household_id, debt_id) where debt_id is not null;
create index month_entries_debt_idx on public.month_entries (household_id, debt_id) where debt_id is not null;
