-- T21 — History load (ADR-060). The importer (scripts/import-history.ts) sends the whole import as one
-- payload to import_history_batch, which writes it in ONE transaction and checks, before it commits:
--   - every account's computed balance (opening + all transactions) is the same as before, to the cent;
--   - every statement it wrote nets to zero on its card (nothing left to pay);
--   - nothing it wrote sits in or after the cutoff (the household's first month with data), and every
--     row that the months from the cutoff on are computed from is unchanged (a fingerprint);
-- and raises otherwise, which rolls everything back. undo_history_batch removes a batch whole.
-- Both are callable with the secret key (service_role) only.
--
-- Every row the import writes carries the batch id (`history-<12 hex>`) in `import_batch`.

-- Batch columns ----------------------------------------------------------------------------------

alter table public.month_entries add column import_batch text;
alter table public.recurring_items add column import_batch text;
-- Accounts the import created (--create-accounts), so an undo can take them away again.
alter table public.accounts add column import_batch text;

create index month_entries_import_batch_idx on public.month_entries (household_id, import_batch)
  where import_batch is not null;
create index recurring_items_import_batch_idx on public.recurring_items (household_id, import_batch)
  where import_batch is not null;
create index accounts_import_batch_idx on public.accounts (household_id, import_batch)
  where import_batch is not null;

-- import_batches: one row per import, written only by import_history_batch --------------------------

create table public.import_batches (
  household_id uuid not null references public.households (id) on delete cascade,
  id text not null check (id ~ '^history-[0-9a-f]{12}$'),
  -- sha256 of the spreadsheet and the map the batch came from.
  source_hash text not null,
  -- The household's first month with data when the batch ran; every imported row is before it.
  cutoff public.month_start not null,
  -- Rows written per table.
  counts jsonb not null,
  -- account id → cents added to its opening balance (undo subtracts them).
  opening_deltas jsonb not null,
  -- account id → computed balance before the import (accounts it created: 0).
  balances_before jsonb not null,
  created_at timestamptz not null default now(),
  primary key (household_id, id)
);

alter table public.import_batches enable row level security;
revoke all on public.import_batches from anon;
-- Members read their household's batches; no client writes them (no insert/update/delete policy
-- and no privilege).
revoke insert, update, delete, truncate on public.import_batches from authenticated;
create policy "members read their household's import batches" on public.import_batches
  for select to authenticated
  using (public.is_member(household_id));

-- account_balance_history: observed month-end balances (ADR-060), not transactions -----------------

create table public.account_balance_history (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id) on delete cascade,
  account_id uuid not null,
  month public.month_start not null,
  -- May be zero (an emptied box) or negative.
  balance_cents bigint not null,
  import_batch text,
  created_at timestamptz not null default now(),
  unique (household_id, id),
  unique (account_id, month),
  foreign key (household_id, account_id) references public.accounts (household_id, id) on delete cascade
);

create index account_balance_history_import_batch_idx on public.account_balance_history (household_id, import_batch)
  where import_batch is not null;

-- Like every household table since ADR-054: read always, write only while active.
alter table public.account_balance_history enable row level security;
revoke all on public.account_balance_history from anon;
create policy "members read their household's rows" on public.account_balance_history
  for select to authenticated
  using (public.is_member(household_id));
create policy "members add rows while active" on public.account_balance_history
  for insert to authenticated
  with check (public.is_member(household_id) and public.is_household_active(household_id));
create policy "members change rows while active" on public.account_balance_history
  for update to authenticated
  using (public.is_member(household_id) and public.is_household_active(household_id))
  with check (public.is_member(household_id) and public.is_household_active(household_id));
create policy "members delete rows while active" on public.account_balance_history
  for delete to authenticated
  using (public.is_member(household_id) and public.is_household_active(household_id));

-- Helpers (not callable by clients) ---------------------------------------------------------------

/** account id → opening balance + every transaction, for every account of the household. */
create function public.history_import_balances(p_household uuid)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select coalesce(jsonb_object_agg(a.id::text, (a.opening_balance_cents + coalesce(t.total, 0))::bigint), '{}'::jsonb)
    from public.accounts a
    left join (
      select account_id, sum(amount_cents) as total
        from public.transactions
       where household_id = p_household
       group by account_id
    ) t on t.account_id = a.id
   where a.household_id = p_household;
$$;

/** The household's first month with data: getHouseholdStartMonth's rule (ADR-045). */
create function public.history_import_start_month(p_household uuid)
returns date
language sql
stable
set search_path = ''
as $$
  select least(
    (select min(start_month) from public.recurring_items where household_id = p_household),
    (select min(month) from public.month_entries where household_id = p_household),
    (select min(competence_month) from public.transactions where household_id = p_household)
  )::date;
$$;

/**
 * A fingerprint of every row the months from p_cutoff on are computed from: their plan lines and
 * items, amount changes, transactions dated or due in them, month settings, budget groups and values,
 * the household, and the accounts other than their opening balance (checked through the balances)
 * and other than the ones the batch created. Equal before and after = those months are unchanged.
 */
create function public.history_import_fingerprint(p_household uuid, p_cutoff date, p_batch text)
returns text
language sql
stable
set search_path = ''
as $$
  select md5(concat_ws('|',
    (select string_agg(to_jsonb(h)::text, ',') from public.households h where h.id = p_household),
    (select string_agg(to_jsonb(e)::text, ',' order by e.id) from public.month_entries e
      where e.household_id = p_household and e.month >= p_cutoff),
    (select string_agg(to_jsonb(r)::text, ',' order by r.id) from public.recurring_items r
      where r.household_id = p_household and (r.end_month is null or r.end_month >= p_cutoff)),
    (select string_agg(to_jsonb(r)::text, ',' order by r.id) from public.recurring_amounts r
      where r.household_id = p_household),
    (select string_agg(to_jsonb(t)::text, ',' order by t.id) from public.transactions t
      where t.household_id = p_household and (t.competence_month >= p_cutoff or t.invoice_month >= p_cutoff)),
    (select string_agg(to_jsonb(s)::text, ',' order by s.id) from public.month_settings s
      where s.household_id = p_household),
    (select string_agg(to_jsonb(g)::text, ',' order by g.id) from public.budget_groups g
      where g.household_id = p_household),
    (select string_agg(to_jsonb(v)::text, ',' order by v.id) from public.budget_month_values v
      where v.household_id = p_household),
    (select string_agg((to_jsonb(a) - 'opening_balance_cents')::text, ',' order by a.id) from public.accounts a
      where a.household_id = p_household and a.import_batch is distinct from p_batch)
  ));
$$;

/** An account of the household by payload reference (a new account's ref, or an id), of that type. */
create function public.history_import_account(p_household uuid, p_refs jsonb, p_ref text, p_type text)
returns uuid
language plpgsql
stable
set search_path = ''
as $$
declare
  wanted uuid := coalesce(
    (p_refs ->> p_ref)::uuid,
    case when p_ref ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then p_ref::uuid end
  );
  found_id uuid;
begin
  select a.id into found_id
    from public.accounts a
   where a.household_id = p_household
     and a.id = wanted
     and (p_type is null or a.type = p_type);
  if found_id is null then
    raise exception 'unknown_account' using errcode = 'P0001', detail = coalesce(p_ref, '(none)');
  end if;
  return found_id;
end;
$$;

/** Accounts whose balance differs between two snapshots, for the error message. */
create function public.history_import_balance_diff(p_before jsonb, p_after jsonb)
returns text
language sql
immutable
set search_path = ''
as $$
  select string_agg(format('%s: %s → %s', k, coalesce(p_before ->> k, 'none'), coalesce(p_after ->> k, 'none')), '; ' order by k)
    from (select jsonb_object_keys(p_before) as k union select jsonb_object_keys(p_after)) keys
   where p_before -> k is distinct from p_after -> k;
$$;

revoke execute on function public.history_import_balances(uuid) from public, anon, authenticated;
revoke execute on function public.history_import_start_month(uuid) from public, anon, authenticated;
revoke execute on function public.history_import_fingerprint(uuid, date, text) from public, anon, authenticated;
revoke execute on function public.history_import_account(uuid, jsonb, text, text) from public, anon, authenticated;
revoke execute on function public.history_import_balance_diff(jsonb, jsonb) from public, anon, authenticated;

-- import_history_batch ---------------------------------------------------------------------------

/**
 * Writes one history batch. Payload (built by scripts/import/write.ts):
 *   household_id, batch_id, source_hash, cutoff (the household's first month with data),
 *   expected_balances  account id → balance the script saw (refused when it moved since),
 *   new_accounts       [{ref, type card|checking|savings, name, color, closing_day, due_day, in_use, is_emergency_fund}]
 *   checking           ref or id of the conta corrente that pays the statements
 *   emergency_fund     ref or id of the box the month-end balances belong to
 *   entries            [{month, kind, name, amount_cents}]  one-off lines, done, no transaction
 *   owner_salary       {name, start_month, end_month, months: [{month, amount_cents}]} or null
 *   statements         [{card, invoice_month, amount_cents, closing_date, due_date, description}]
 *   balances           [{month, balance_cents}]
 *   opening_deltas     ref or id → cents added to the opening balance
 * Any failed check raises, and nothing is kept.
 */
create function public.import_history_batch(payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  hid uuid := (payload ->> 'household_id')::uuid;
  batch text := payload ->> 'batch_id';
  cutoff date := (payload ->> 'cutoff')::date;
  refs jsonb := '{}'::jsonb;
  deltas jsonb := '{}'::jsonb;
  before jsonb;
  after jsonb;
  print_before text;
  item jsonb;
  new_id uuid;
  salary_id uuid;
  checking_id uuid;
  card_id uuid;
  fund_id uuid;
  delta_key text;
  delta_value jsonb;
  closing date;
  due date;
  invoice date;
  amount bigint;
  transfer uuid;
  problem text;
  counts jsonb;
begin
  if hid is null or batch is null or batch !~ '^history-[0-9a-f]{12}$'
     or cutoff is null or extract(day from cutoff) <> 1 or coalesce(payload ->> 'source_hash', '') = '' then
    raise exception 'invalid_payload' using errcode = 'P0001';
  end if;

  -- One import at a time per household.
  perform 1 from public.households where id = hid for update;
  if not found then
    raise exception 'household_not_found' using errcode = 'P0001';
  end if;

  if exists (select 1 from public.import_batches where household_id = hid)
     or exists (select 1 from public.transactions where household_id = hid and import_batch like 'history-%')
     or exists (select 1 from public.month_entries where household_id = hid and import_batch like 'history-%')
     or exists (select 1 from public.recurring_items where household_id = hid and import_batch like 'history-%')
     or exists (select 1 from public.accounts where household_id = hid and import_batch like 'history-%')
     or exists (select 1 from public.account_balance_history where household_id = hid and import_batch like 'history-%') then
    raise exception 'earlier_batch' using errcode = 'P0001';
  end if;

  if public.history_import_start_month(hid) is distinct from cutoff then
    raise exception 'cutoff_changed' using errcode = 'P0001',
      detail = format('payload %s, household %s', cutoff, public.history_import_start_month(hid));
  end if;

  before := public.history_import_balances(hid);
  if payload ? 'expected_balances' and (payload -> 'expected_balances') <> before then
    raise exception 'balances_changed_since_plan' using errcode = 'P0001',
      detail = public.history_import_balance_diff(payload -> 'expected_balances', before);
  end if;
  print_before := public.history_import_fingerprint(hid, cutoff, batch);

  -- Accounts the household lacked (--create-accounts), at R$ 0,00.
  for item in select value from jsonb_array_elements(coalesce(payload -> 'new_accounts', '[]'::jsonb))
  loop
    if coalesce(item ->> 'type', '') not in ('card', 'checking', 'savings') or coalesce(item ->> 'ref', '') = '' then
      raise exception 'invalid_payload' using errcode = 'P0001', detail = 'new account';
    end if;
    insert into public.accounts (household_id, type, name, color, closing_day, due_day, in_use, is_emergency_fund, opening_balance_cents, import_batch)
    values (
      hid, item ->> 'type', item ->> 'name', item ->> 'color',
      (item ->> 'closing_day')::smallint, (item ->> 'due_day')::smallint,
      coalesce((item ->> 'in_use')::boolean, true), coalesce((item ->> 'is_emergency_fund')::boolean, false),
      0, batch
    )
    returning id into new_id;
    refs := refs || jsonb_build_object(item ->> 'ref', new_id);
    before := before || jsonb_build_object(new_id::text, 0);
  end loop;

  -- Plan lines: one-off entries, done, with no transaction (they move no money).
  for item in select value from jsonb_array_elements(coalesce(payload -> 'entries', '[]'::jsonb))
  loop
    if (item ->> 'month')::date >= cutoff then
      raise exception 'not_before_cutoff' using errcode = 'P0001', detail = item ->> 'month';
    end if;
    insert into public.month_entries (household_id, month, kind, name, amount_cents, status, import_batch)
    values (hid, (item ->> 'month')::date, item ->> 'kind', item ->> 'name', (item ->> 'amount_cents')::bigint, 'done', batch);
  end loop;

  -- The owner's salary: one recurring item ended before the cutoff, a done entry per month.
  item := payload -> 'owner_salary';
  if item is not null and jsonb_typeof(item) = 'object' then
    if (item ->> 'end_month')::date >= cutoff then
      raise exception 'not_before_cutoff' using errcode = 'P0001', detail = 'owner salary end';
    end if;
    insert into public.recurring_items (household_id, kind, name, default_amount_cents, start_month, end_month, is_owner_salary, import_batch)
    values (hid, 'business_cost', item ->> 'name', 0, (item ->> 'start_month')::date, (item ->> 'end_month')::date, true, batch)
    returning id into salary_id;
    if exists (
      select 1 from jsonb_array_elements(item -> 'months') as e(m)
       where (m ->> 'month')::date not between (item ->> 'start_month')::date and (item ->> 'end_month')::date
    ) then
      raise exception 'invalid_payload' using errcode = 'P0001', detail = 'owner salary month outside the item';
    end if;
    insert into public.month_entries (household_id, month, recurring_item_id, kind, amount_cents, status, import_batch)
    select hid, (m ->> 'month')::date, salary_id, 'business_cost', (m ->> 'amount_cents')::bigint, 'done', batch
      from jsonb_array_elements(item -> 'months') as e(m);
  end if;

  -- Card statements: pre-loaded on the card (closing day) and paid from checking (due date).
  if jsonb_array_length(coalesce(payload -> 'statements', '[]'::jsonb)) > 0 then
    checking_id := public.history_import_account(hid, refs, payload ->> 'checking', 'checking');
  end if;
  for item in select value from jsonb_array_elements(coalesce(payload -> 'statements', '[]'::jsonb))
  loop
    card_id := public.history_import_account(hid, refs, item ->> 'card', 'card');
    invoice := (item ->> 'invoice_month')::date;
    closing := (item ->> 'closing_date')::date;
    due := (item ->> 'due_date')::date;
    amount := (item ->> 'amount_cents')::bigint;
    if invoice >= cutoff or closing >= cutoff or due >= cutoff then
      raise exception 'not_before_cutoff' using errcode = 'P0001', detail = item ->> 'invoice_month';
    end if;
    if amount is null or amount <= 0 then
      raise exception 'invalid_payload' using errcode = 'P0001', detail = 'statement amount';
    end if;
    if exists (
      select 1 from public.transactions
       where household_id = hid and account_id = card_id and type = 'preloaded_statement' and invoice_month = invoice
    ) then
      raise exception 'statement_exists' using errcode = 'P0001', detail = item ->> 'invoice_month';
    end if;
    transfer := gen_random_uuid();
    insert into public.transactions
      (household_id, account_id, date, competence_month, amount_cents, type, invoice_month, transfer_group, description, import_batch)
    values
      (hid, card_id, closing, date_trunc('month', closing::timestamp)::date, -amount, 'preloaded_statement', invoice, null, null, batch),
      (hid, checking_id, due, date_trunc('month', due::timestamp)::date, -amount, 'transfer', null, transfer, item ->> 'description', batch),
      (hid, card_id, due, date_trunc('month', due::timestamp)::date, amount, 'transfer', invoice, transfer, item ->> 'description', batch);
  end loop;

  -- Observed month-end balances of the emergency fund.
  if jsonb_array_length(coalesce(payload -> 'balances', '[]'::jsonb)) > 0 then
    fund_id := public.history_import_account(hid, refs, payload ->> 'emergency_fund', 'savings');
    insert into public.account_balance_history (household_id, account_id, month, balance_cents, import_batch)
    select hid, fund_id, (b ->> 'month')::date, (b ->> 'balance_cents')::bigint, batch
      from jsonb_array_elements(payload -> 'balances') as e(b);
    if exists (select 1 from public.account_balance_history where household_id = hid and import_batch = batch and month >= cutoff) then
      raise exception 'not_before_cutoff' using errcode = 'P0001', detail = 'balance';
    end if;
  end if;

  -- Opening balances: what keeps today's balances where they were.
  for delta_key, delta_value in select key, value from jsonb_each(coalesce(payload -> 'opening_deltas', '{}'::jsonb))
  loop
    new_id := public.history_import_account(hid, refs, delta_key, null);
    update public.accounts
       set opening_balance_cents = opening_balance_cents + (delta_value #>> '{}')::bigint
     where household_id = hid and id = new_id;
    deltas := deltas || jsonb_build_object(new_id::text, (delta_value #>> '{}')::bigint);
  end loop;

  -- Checks. Any failure rolls back the whole batch.
  after := public.history_import_balances(hid);
  if after <> before then
    raise exception 'balance_changed' using errcode = 'P0001', detail = public.history_import_balance_diff(before, after);
  end if;

  select string_agg(format('%s %s', s.account_id, s.invoice_month), '; ') into problem
    from (
      select t.account_id, t.invoice_month
        from public.transactions t
       where t.household_id = hid
         and (t.account_id, t.invoice_month) in (
           select account_id, invoice_month from public.transactions
            where household_id = hid and import_batch = batch and type = 'preloaded_statement')
       group by t.account_id, t.invoice_month
      having sum(t.amount_cents) <> 0
    ) s;
  if problem is not null then
    raise exception 'statement_left_to_pay' using errcode = 'P0001', detail = problem;
  end if;

  if exists (select 1 from public.transactions where household_id = hid and import_batch = batch
              and (competence_month >= cutoff or invoice_month >= cutoff))
     or exists (select 1 from public.month_entries where household_id = hid and import_batch = batch and month >= cutoff)
     or exists (select 1 from public.recurring_items where household_id = hid and import_batch = batch
                 and (end_month is null or end_month >= cutoff)) then
    raise exception 'not_before_cutoff' using errcode = 'P0001';
  end if;

  if public.history_import_fingerprint(hid, cutoff, batch) <> print_before then
    raise exception 'cutoff_months_changed' using errcode = 'P0001';
  end if;

  counts := jsonb_build_object(
    'accounts', (select count(*) from public.accounts where household_id = hid and import_batch = batch),
    'month_entries', (select count(*) from public.month_entries where household_id = hid and import_batch = batch),
    'recurring_items', (select count(*) from public.recurring_items where household_id = hid and import_batch = batch),
    'transactions', (select count(*) from public.transactions where household_id = hid and import_batch = batch),
    'account_balance_history', (select count(*) from public.account_balance_history where household_id = hid and import_batch = batch)
  );

  insert into public.import_batches (household_id, id, source_hash, cutoff, counts, opening_deltas, balances_before)
  values (hid, batch, payload ->> 'source_hash', cutoff, counts, deltas, before);

  return jsonb_build_object(
    'batch_id', batch,
    'counts', counts,
    'opening_deltas', deltas,
    'balances_before', before,
    'balances_after', after,
    'start_month', public.history_import_start_month(hid)
  );
end;
$$;

revoke execute on function public.import_history_batch(jsonb) from public, anon, authenticated;
grant execute on function public.import_history_batch(jsonb) to service_role;

-- undo_history_batch -----------------------------------------------------------------------------

/**
 * Removes a batch whole: its entries, the owner's-salary item, both legs of every statement payment,
 * the pre-loaded statements, the month-end balances, the opening-balance changes, and the accounts
 * it created when nothing else uses them (a kept one loses its batch mark). Every account that stays
 * must keep its balance, and a removed one must have been at zero; otherwise nothing is undone.
 */
create function public.undo_history_batch(p_household uuid, p_batch text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  rec public.import_batches;
  before jsonb;
  after jsonb;
  delta_key text;
  delta_value jsonb;
  counts jsonb := '{}'::jsonb;
  removed integer;
  problem text;
begin
  perform 1 from public.households where id = p_household for update;
  if not found then
    raise exception 'household_not_found' using errcode = 'P0001';
  end if;
  select * into rec from public.import_batches where household_id = p_household and id = p_batch;
  if not found then
    raise exception 'batch_not_found' using errcode = 'P0001';
  end if;

  before := public.history_import_balances(p_household);

  delete from public.month_entries where household_id = p_household and import_batch = p_batch;
  get diagnostics removed = row_count;
  counts := counts || jsonb_build_object('month_entries', removed);
  delete from public.recurring_items where household_id = p_household and import_batch = p_batch;
  get diagnostics removed = row_count;
  counts := counts || jsonb_build_object('recurring_items', removed);
  delete from public.transactions where household_id = p_household and import_batch = p_batch;
  get diagnostics removed = row_count;
  counts := counts || jsonb_build_object('transactions', removed);
  delete from public.account_balance_history where household_id = p_household and import_batch = p_batch;
  get diagnostics removed = row_count;
  counts := counts || jsonb_build_object('account_balance_history', removed);

  for delta_key, delta_value in select key, value from jsonb_each(rec.opening_deltas)
  loop
    update public.accounts
       set opening_balance_cents = opening_balance_cents - (delta_value #>> '{}')::bigint
     where household_id = p_household and id = delta_key::uuid;
  end loop;

  delete from public.accounts a
   where a.household_id = p_household and a.import_batch = p_batch
     and not exists (select 1 from public.transactions t where t.household_id = p_household and t.account_id = a.id)
     and not exists (select 1 from public.account_balance_history b where b.household_id = p_household and b.account_id = a.id);
  get diagnostics removed = row_count;
  counts := counts || jsonb_build_object('accounts', removed);
  update public.accounts set import_batch = null where household_id = p_household and import_batch = p_batch;

  after := public.history_import_balances(p_household);
  select string_agg(k, '; ') into problem
    from jsonb_object_keys(before) k
   where (after ? k and after -> k <> before -> k)
      or (not after ? k and (before ->> k)::bigint <> 0);
  if problem is not null then
    raise exception 'balance_changed' using errcode = 'P0001', detail = public.history_import_balance_diff(before, after);
  end if;

  delete from public.import_batches where household_id = p_household and id = p_batch;

  return jsonb_build_object('batch_id', p_batch, 'counts', counts, 'balances_before', before, 'balances_after', after);
end;
$$;

revoke execute on function public.undo_history_batch(uuid, text) from public, anon, authenticated;
grant execute on function public.undo_history_batch(uuid, text) to service_role;
