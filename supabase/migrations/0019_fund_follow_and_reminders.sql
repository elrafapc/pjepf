-- P-9 additions (ADR-056, amended): a reserve whose goal follows the suggestion, the baseline of the
-- "suggestion changed" notice, and savings boxes left out of the weekly yield reminder.
--
-- accounts.follow_suggestion: the emergency fund's goal is rewritten by the app when the suggestion
-- changes. accounts.no_yield: "Esta caixinha não rende". households.last_notified_*: the suggestion
-- (and the months it covered) the household last saw, and when.
--
-- No new table: the existing RLS policies of accounts and households cover these columns.

alter table public.accounts
  add column follow_suggestion boolean not null default false,
  add column no_yield boolean not null default false,
  add constraint accounts_follow_suggestion_is_emergency_fund check (not follow_suggestion or is_emergency_fund),
  add constraint accounts_no_yield_is_savings check (not no_yield or type = 'savings');

alter table public.households
  add column last_notified_suggestion bigint check (last_notified_suggestion > 0),
  add column last_notified_at timestamptz,
  add column last_notified_months smallint check (last_notified_months in (3, 6, 12));
