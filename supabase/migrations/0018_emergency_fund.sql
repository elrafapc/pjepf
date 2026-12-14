-- P-9 — Emergency fund suggestion (ADR-056).
--
-- accounts.is_emergency_fund marks the savings box that holds the household's reserve: at most one
-- per household, never another kind of account. households.emergency_fund_months is how many months
-- of spending the reserve should cover, when someone picked it; null follows the income profile.
-- The monthly cost and the suggested amount are computed by the app and never stored.
--
-- No new table: both keep their RLS policies (members read; members write while active, 0016).

alter table public.accounts
  add column is_emergency_fund boolean not null default false,
  add constraint accounts_emergency_fund_is_savings check (not is_emergency_fund or type = 'savings');

create unique index accounts_one_emergency_fund_per_household_idx
  on public.accounts (household_id)
  where is_emergency_fund;

alter table public.households
  add column emergency_fund_months smallint
    check (emergency_fund_months is null or emergency_fund_months in (3, 6, 12));
