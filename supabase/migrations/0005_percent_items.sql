-- T13 — Percentage-based items; tithe is an ordinary item (ADR-026, supersedes the tithe part of ADR-010).
-- A recurring item is either a fixed amount or a percent of a base computed for each month
-- (src/domain/percent.ts). Nothing computed is stored: the month's amount of a percent item is
-- never written, except 0 in a month entry to skip that month.

-- Amount type, percent in basis points (1000 = 10%) and base.
alter table public.recurring_items
  add column amount_type text not null default 'fixed' check (amount_type in ('fixed', 'percent')),
  add column percent integer check (percent between 1 and 10000),
  add column base text check (base in ('gross_revenue', 'net_profit', 'personal_income')),
  -- Outflows only; null = by kind (fixed → fixed, other_outflow → other).
  add column budget_group text check (budget_group in ('fixed', 'contributions', 'other'));

alter table public.recurring_items
  add constraint recurring_items_amount_shape check (
    (amount_type = 'fixed' and percent is null and base is null)
    or (amount_type = 'percent' and percent is not null and base is not null)
  ),
  -- Business costs: % of gross revenue; personal outflows: % of net profit or personal income.
  -- Revenue and personal income items are always fixed.
  add constraint recurring_items_base_by_kind check (
    base is null
    or (kind = 'business_cost' and base = 'gross_revenue')
    or (kind in ('fixed', 'other_outflow') and base in ('net_profit', 'personal_income'))
  ),
  add constraint recurring_items_budget_group_kind check (budget_group is null or kind in ('fixed', 'other_outflow'));

-- "Alterar % a partir deste mês": a change row carries either an amount (fixed items) or a
-- percent (percent items), never both.
alter table public.recurring_amounts
  alter column amount_cents drop not null,
  add column percent integer check (percent between 1 and 10000),
  add constraint recurring_amounts_one_value check ((amount_cents is null) <> (percent is null));

-- One-off outflows carry their budget group too (e.g. a one-off offering in Contribuições).
alter table public.month_entries
  add column budget_group text check (budget_group in ('fixed', 'contributions', 'other')),
  add constraint month_entries_budget_group_kind check (budget_group is null or kind in ('fixed', 'other_outflow'));

-- Budget group "Tithe/Offering" becomes "Contributions".
alter table public.budget_percentages drop constraint budget_percentages_budget_group_check;
update public.budget_percentages set budget_group = 'contributions' where budget_group = 'tithe_offering';
alter table public.budget_percentages
  add constraint budget_percentages_budget_group_check
  check (budget_group in ('fixed', 'cards', 'daily', 'contributions', 'savings', 'other'));

-- The built-in tithe goes away: no base setting, no "no tithe" month, no offering field.
alter table public.month_settings
  drop column no_tithe,
  drop column offering_cents;
alter table public.households drop column tithe_base;
