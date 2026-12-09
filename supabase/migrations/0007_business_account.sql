-- T09b — Business account ("Conta PJ"), ADR-031 (supersedes ADR-007's "the business is not an
-- account" and ADR-017's single profit-distribution row).
--
-- The company's money lives in an account of type 'business', at most one per household:
-- business revenue received enters it, business costs leave it, and the owner's salary and the
-- profit distributions are transfers business → checking. Distributions are ordinary transfers
-- (any number per month), so month_settings.profit_transaction_id goes away.
--
-- No new table: accounts and transactions keep their RLS policies (0002) and composite foreign
-- keys on (household_id, account_id), so a transfer can only touch the household's own accounts.

-- Account type. The inline check from 0002 is named accounts_type_check by Postgres.
alter table public.accounts drop constraint accounts_type_check;
alter table public.accounts
  add constraint accounts_type_check check (type in ('checking', 'savings', 'card', 'business'));

create unique index accounts_one_business_per_household_idx
  on public.accounts (household_id)
  where type = 'business';

-- Households with a received profit distribution need a business account to move it into a
-- transfer. Its opening balance cancels the legs moved below, so it starts at 0 until the real
-- bank balance is entered with "Conferir saldo".
insert into public.accounts (household_id, type, name, opening_balance_cents)
select ms.household_id, 'business', 'Conta PJ', sum(t.amount_cents)
  from public.month_settings ms
  join public.transactions t on t.household_id = ms.household_id and t.id = ms.profit_transaction_id
 where not exists (
         select 1 from public.accounts a where a.household_id = ms.household_id and a.type = 'business'
       )
 group by ms.household_id;

-- Each profit income in checking becomes the checking leg of a transfer, and its business leg
-- (same amount, negative, same date, competence and description) is added.
with moved as (
  update public.transactions t
     set type = 'transfer', transfer_group = gen_random_uuid()
    from public.month_settings ms
   where ms.household_id = t.household_id
     and ms.profit_transaction_id = t.id
  returning t.household_id, t.date, t.competence_month, t.amount_cents, t.description, t.transfer_group, t.created_by
)
insert into public.transactions
  (household_id, account_id, date, competence_month, amount_cents, type, description, transfer_group, created_by)
select m.household_id, a.id, m.date, m.competence_month, -m.amount_cents, 'transfer', m.description, m.transfer_group, m.created_by
  from moved m
  join public.accounts a on a.household_id = m.household_id and a.type = 'business';

-- The single profit row is gone; dropping the column drops its foreign key too.
drop index if exists public.month_settings_profit_transaction_idx;
alter table public.month_settings drop column profit_transaction_id;
