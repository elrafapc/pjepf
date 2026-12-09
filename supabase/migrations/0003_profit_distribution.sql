-- T09 — Profit distribution received into checking (ADR-017).
-- Net profit is computed, never stored, so it has no month entry to carry a status. When the
-- month's profit distribution is marked received, the income transaction it created is linked
-- here; null = not received. Undoing deletes the transaction, which clears the link.
-- Composite foreign key, as in 0002, so the link cannot point at another household's row.

alter table public.month_settings
  add column profit_transaction_id uuid,
  add foreign key (household_id, profit_transaction_id)
    references public.transactions (household_id, id) on delete set null (profit_transaction_id);

create index month_settings_profit_transaction_idx
  on public.month_settings (household_id, profit_transaction_id)
  where profit_transaction_id is not null;
