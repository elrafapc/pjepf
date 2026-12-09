-- T17b — Optional due day (ADR-038). An outflow item may say which day of the month it is due, so
-- Início can order "A pagar". Recurring items carry it for every month; a one-off carries its own.
-- A day past the end of a month means the month's last day. RLS already covers both tables.

alter table public.recurring_items add column due_day smallint check (due_day is null or due_day between 1 and 31);
alter table public.month_entries add column due_day smallint check (due_day is null or due_day between 1 and 31);
