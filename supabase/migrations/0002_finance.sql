-- T05 — Finance schema + RLS (ADR-003, ADR-005..010)
-- Same pattern as 0001: every table carries household_id and is guarded by public.is_member().
--
-- Conventions:
-- - Money is bigint cents (ADR-005). Plan amounts (recurring items, entries) are positive;
--   transaction amounts are signed from the account's point of view (+ in, − out).
-- - A "month" is the date of its first day (public.month_start).
-- - Nothing computed is stored: no balances, statement totals, tithe or budget figures.
-- - Every table has unique (household_id, id), and references between finance rows are
--   composite foreign keys on (household_id, <ref>_id). Foreign-key checks bypass RLS, so this
--   is what stops a row from pointing at another household's row by guessing its id.

create domain public.month_start as date
  check (extract(day from value) = 1);

-- ---------------------------------------------------------------------------
-- Accounts: checking, savings boxes ("caixinhas") and credit cards (ADR-007, ADR-008).
-- The balance is never stored: opening balance + transactions.
create table public.accounts (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id) on delete cascade,
  type text not null check (type in ('checking', 'savings', 'card')),
  name text not null check (length(trim(name)) > 0),
  bank text,
  opening_balance_cents bigint not null default 0,
  opening_date date not null default current_date,
  goal_cents bigint check (goal_cents > 0),
  closing_day smallint check (closing_day between 1 and 31),
  due_day smallint check (due_day between 1 and 31),
  archived boolean not null default false,
  created_at timestamptz not null default now(),
  unique (household_id, id),
  -- Only savings boxes have a goal; cards (and only cards) have closing and due days.
  check (goal_cents is null or type = 'savings'),
  check ((type = 'card') = (closing_day is not null and due_day is not null)),
  check (type = 'card' or (closing_day is null and due_day is null))
);

-- ---------------------------------------------------------------------------
-- Categories, shared by daily spending and card purchases. Archived, never deleted once used.
create table public.categories (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id) on delete cascade,
  name text not null check (length(trim(name)) > 0),
  icon text,
  archived boolean not null default false,
  created_at timestamptz not null default now(),
  unique (household_id, id)
);

create unique index categories_household_name_idx on public.categories (household_id, lower(name));

-- ---------------------------------------------------------------------------
-- Recurrence (ADR-006): template + "from month X on" amounts + per-month entries.
-- Item kinds: business revenue/costs only feed net profit (the business is not an account);
-- personal income, fixed expenses and other outflows move the checking account when settled.
create table public.recurring_items (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id) on delete cascade,
  kind text not null check (kind in ('business_revenue', 'business_cost', 'personal_income', 'fixed', 'other_outflow')),
  name text not null check (length(trim(name)) > 0),
  default_amount_cents bigint not null check (default_amount_cents >= 0),
  start_month public.month_start not null,
  -- Last month the item appears in (inclusive); null = no end.
  end_month public.month_start,
  -- The owner's salary is a business cost that is also personal income.
  is_owner_salary boolean not null default false,
  category_id uuid,
  created_at timestamptz not null default now(),
  unique (household_id, id),
  check (end_month >= start_month),
  check (not is_owner_salary or kind = 'business_cost'),
  foreign key (household_id, category_id) references public.categories (household_id, id)
);

create index recurring_items_category_idx on public.recurring_items (household_id, category_id);

-- Amount change effective from from_month on (until the next change).
create table public.recurring_amounts (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id) on delete cascade,
  recurring_item_id uuid not null,
  from_month public.month_start not null,
  amount_cents bigint not null check (amount_cents >= 0),
  created_at timestamptz not null default now(),
  unique (household_id, id),
  unique (recurring_item_id, from_month),
  foreign key (household_id, recurring_item_id)
    references public.recurring_items (household_id, id) on delete cascade
);

-- ---------------------------------------------------------------------------
-- Debts (non-card), with their monthly outstanding balance as reported by the creditor.
create table public.debts (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id) on delete cascade,
  name text not null check (length(trim(name)) > 0),
  creditor text,
  total_cents bigint not null check (total_cents >= 0),
  archived boolean not null default false,
  created_at timestamptz not null default now(),
  unique (household_id, id)
);

create table public.debt_balances (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id) on delete cascade,
  debt_id uuid not null,
  month public.month_start not null,
  balance_cents bigint not null check (balance_cents >= 0),
  created_at timestamptz not null default now(),
  unique (household_id, id),
  unique (debt_id, month),
  foreign key (household_id, debt_id) references public.debts (household_id, id) on delete cascade
);

-- ---------------------------------------------------------------------------
-- Transactions: the actuals (ADR-007). Every balance is opening balance + these.
--   income/expense      money in/out of an account (card purchases are expenses on the card)
--   transfer            one leg of a move between two accounts, legs share transfer_group
--                       (savings deposit, statement payment checking → card)
--   yield               savings box yield
--   withdrawal          money taken out of a savings box; the reason (description) is mandatory
--   adjustment          reconciliation difference, shown as "unidentified" (ADR-009)
--   preloaded_statement existing card statement without detail (ADR-008)
create table public.transactions (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id) on delete cascade,
  account_id uuid not null,
  date date not null,
  competence_month public.month_start not null,
  amount_cents bigint not null check (amount_cents <> 0),
  type text not null check (type in ('income', 'expense', 'transfer', 'yield', 'withdrawal', 'adjustment', 'preloaded_statement')),
  category_id uuid,
  description text,
  transfer_group uuid,
  -- Card only: the statement (by due month) this transaction belongs to.
  invoice_month public.month_start,
  installment_number smallint,
  installment_count smallint,
  purchase_group uuid,
  month_entry_id uuid,
  debt_id uuid,
  import_batch text,
  created_by uuid default auth.uid() references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  unique (household_id, id),
  check (type <> 'transfer' or transfer_group is not null),
  check (type <> 'withdrawal' or length(trim(coalesce(description, ''))) > 0),
  check (
    (installment_number is null and installment_count is null)
    or (installment_count >= 1 and installment_number between 1 and installment_count)
  ),
  foreign key (household_id, account_id) references public.accounts (household_id, id),
  foreign key (household_id, category_id) references public.categories (household_id, id),
  foreign key (household_id, debt_id) references public.debts (household_id, id)
);

create index transactions_account_date_idx on public.transactions (household_id, account_id, date);
create index transactions_competence_idx on public.transactions (household_id, competence_month);
create index transactions_invoice_idx on public.transactions (household_id, invoice_month) where invoice_month is not null;
create index transactions_category_idx on public.transactions (household_id, category_id) where category_id is not null;
create index transactions_debt_idx on public.transactions (household_id, debt_id) where debt_id is not null;
create index transactions_month_entry_idx on public.transactions (household_id, month_entry_id) where month_entry_id is not null;
create index transactions_transfer_group_idx on public.transactions (transfer_group) where transfer_group is not null;
create index transactions_purchase_group_idx on public.transactions (purchase_group) where purchase_group is not null;
create index transactions_import_batch_idx on public.transactions (household_id, import_batch) where import_batch is not null;

-- A month's override, status or one-off item. A row exists only when the month was edited,
-- settled, or the item is a one-off (recurring_item_id null).
create table public.month_entries (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id) on delete cascade,
  month public.month_start not null,
  recurring_item_id uuid,
  kind text not null check (kind in ('business_revenue', 'business_cost', 'personal_income', 'fixed', 'other_outflow')),
  -- Null on an entry for a recurring item = use the item's name / current amount.
  name text check (length(trim(name)) > 0),
  amount_cents bigint check (amount_cents >= 0),
  -- done = paid (outflows) or received (income).
  status text not null default 'pending' check (status in ('pending', 'done')),
  transaction_id uuid,
  created_at timestamptz not null default now(),
  unique (household_id, id),
  unique (recurring_item_id, month),
  check (recurring_item_id is not null or (name is not null and amount_cents is not null)),
  foreign key (household_id, recurring_item_id)
    references public.recurring_items (household_id, id) on delete cascade,
  -- Undoing a payment deletes its transaction; the entry stays.
  foreign key (household_id, transaction_id)
    references public.transactions (household_id, id) on delete set null (transaction_id)
);

create index month_entries_month_idx on public.month_entries (household_id, month);
create index month_entries_transaction_idx on public.month_entries (household_id, transaction_id) where transaction_id is not null;

alter table public.transactions
  add foreign key (household_id, month_entry_id)
    references public.month_entries (household_id, id) on delete set null (month_entry_id);

-- ---------------------------------------------------------------------------
-- Budget (ADR-010): groups are fixed in code, percentages live here.
-- month null = global default; a row with a month overrides that month. Sum = 100 is
-- validated in src/domain/budget.ts.
create table public.budget_percentages (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id) on delete cascade,
  month public.month_start,
  budget_group text not null check (budget_group in ('fixed', 'cards', 'daily', 'tithe_offering', 'savings', 'other')),
  percent numeric(5, 2) not null check (percent between 0 and 100),
  created_at timestamptz not null default now(),
  unique (household_id, id),
  unique nulls not distinct (household_id, month, budget_group)
);

-- Per-month settings. envelope_cents null = the household's default envelope.
create table public.month_settings (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id) on delete cascade,
  month public.month_start not null,
  no_tithe boolean not null default false,
  offering_cents bigint not null default 0 check (offering_cents >= 0),
  envelope_cents bigint check (envelope_cents >= 0),
  closed_at timestamptz,
  created_at timestamptz not null default now(),
  unique (household_id, id),
  unique (household_id, month)
);

-- ---------------------------------------------------------------------------
-- RLS: members of the household can read and write its rows; nobody else sees anything.
do $$
declare
  t text;
begin
  foreach t in array array[
    'accounts', 'categories', 'recurring_items', 'recurring_amounts', 'debts', 'debt_balances',
    'transactions', 'month_entries', 'budget_percentages', 'month_settings'
  ]
  loop
    execute format('alter table public.%I enable row level security', t);
    -- Anonymous visitors get nothing, even before RLS is evaluated.
    execute format('revoke all on public.%I from anon', t);
    execute format(
      'create policy "members manage their household''s rows" on public.%I
         for all to authenticated
         using (public.is_member(household_id))
         with check (public.is_member(household_id))',
      t
    );
  end loop;
end $$;
