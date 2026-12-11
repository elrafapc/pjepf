-- T16f — Onboarding (ADR-050).
-- A household that has never been set up sends its founder to /boas-vindas: six short questions
-- that end in a plan (the household's budget defaults), the Conta corrente, the Conta PJ when the
-- income comes through a CNPJ, and the recurring income items. Everything is written by one
-- function, finish_onboarding, so a half-saved onboarding can't happen.
--
-- households.onboarding_done      the household was set up, or the founder chose "Fazer depois"
-- households.onboarding_skipped   set up without a plan ("Fazer depois", or no income given):
--                                 Início offers "Montar meu plano", which clears it
-- households.income_profile       how the household earns: clt, cnpj or both (null = not asked)
-- household_members.display_name  how the member wants to be called ("Como quer ser chamado?")
-- recurring_items.is_salary       a salary (CLT) among the personal income items: unlike the
--                                 other "Entradas pessoais" (reimbursements, ADR-016) it counts
--                                 in renda pessoal, the base of the plan and of percent items

alter table public.households
  add column onboarding_done boolean not null default false,
  add column onboarding_skipped boolean not null default false,
  add column income_profile text check (income_profile in ('clt', 'cnpj', 'both'));

-- Households that already hold data were set up by hand: they never see the onboarding. Empty ones
-- (test accounts made after 0012) do.
update public.households h
   set onboarding_done = true
 where exists (select 1 from public.transactions t where t.household_id = h.id)
    or exists (select 1 from public.recurring_items i where i.household_id = h.id)
    or exists (select 1 from public.month_entries e where e.household_id = h.id);

alter table public.household_members
  add column display_name text check (display_name is null or length(trim(display_name)) between 1 and 60);

alter table public.recurring_items
  add column is_salary boolean not null default false,
  add constraint recurring_items_is_salary_kind check (not is_salary or kind = 'personal_income');

-- ---------------------------------------------------------------------------------------------
-- finish_onboarding: the only writer of the onboarding. A member of the household calls it.
--
-- p_plan null = no plan ("Fazer depois", or no income given): saves the name, marks the household
-- done and skipped, and changes nothing else. Already set up with a plan: only the name changes.
--
-- p_plan = {"fixed", "cards", "daily", "savings", "other"} in cents, adding up to the personal
-- income exactly: salary (clt, both) + revenue − costs (cnpj, both), the app's own rule (ADR-031,
-- ADR-050). Then, in this order:
--   1. months before p_month that have data and no value of their own for a group keep the
--      default they had, so the new defaults apply from p_month on ("editing a month never
--      changes another")
--   2. the five amounts become the defaults of Fixos, Cartões, Dia a dia, Poupança and Outros
--      (as amounts, so they close on the income to the cent); other items groups go to zero
--   3. Conta corrente and, for cnpj/both, Conta PJ, each only when the household has none
--   4. recurring items from p_month on, each only when an active one with the same kind and name
--      exists: Salário (salary to checking), Faturamento do CNPJ (into the Conta PJ), Custos e
--      impostos do CNPJ (out of it, when > 0) and Pró-labore (Conta PJ → checking, when > 0)
--   5. income_profile, done, not skipped
-- Called again after a full set-up it refuses (onboarding_already_done), so nothing is doubled.
create function public.finish_onboarding(
  p_household_id uuid,
  p_display_name text,
  p_month date,
  p_profile text,
  p_salary_cents bigint,
  p_revenue_cents bigint,
  p_costs_cents bigint,
  p_withdrawal_cents bigint,
  p_plan jsonb
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := (select auth.uid());
  h public.households%rowtype;
  salary bigint := 0;
  revenue bigint := 0;
  costs bigint := 0;
  withdrawal bigint := 0;
  income bigint;
  fixed_cents bigint;
  cards_cents bigint;
  daily_cents bigint;
  savings_cents bigint;
  other_cents bigint;
  fixed_group uuid;
  other_group uuid;
  first_month date;
begin
  if me is null or not public.is_member(p_household_id) then
    raise exception 'not_member' using errcode = '42501';
  end if;

  select * into h from public.households where id = p_household_id for update;

  if nullif(trim(coalesce(p_display_name, '')), '') is not null then
    update public.household_members
       set display_name = left(trim(p_display_name), 60)
     where household_id = p_household_id and user_id = me;
  end if;

  if p_plan is null then
    if not (h.onboarding_done and not h.onboarding_skipped) then
      update public.households
         set onboarding_done = true, onboarding_skipped = true
       where id = p_household_id;
    end if;
    return;
  end if;

  if h.onboarding_done and not h.onboarding_skipped then
    raise exception 'onboarding_already_done' using errcode = 'P0001';
  end if;
  if p_month is null or extract(day from p_month) <> 1 then
    raise exception 'onboarding_invalid' using errcode = 'P0001', detail = 'month';
  end if;
  if p_profile is null or p_profile not in ('clt', 'cnpj', 'both') then
    raise exception 'onboarding_invalid' using errcode = 'P0001', detail = 'profile';
  end if;

  if p_profile in ('clt', 'both') then salary := coalesce(p_salary_cents, 0); end if;
  if p_profile in ('cnpj', 'both') then
    revenue := coalesce(p_revenue_cents, 0);
    costs := coalesce(p_costs_cents, 0);
    withdrawal := coalesce(p_withdrawal_cents, 0);
  end if;
  if least(salary, revenue, costs, withdrawal) < 0 then
    raise exception 'onboarding_invalid' using errcode = 'P0001', detail = 'amounts';
  end if;
  income := salary + revenue - costs;

  fixed_cents := (p_plan ->> 'fixed')::bigint;
  cards_cents := (p_plan ->> 'cards')::bigint;
  daily_cents := (p_plan ->> 'daily')::bigint;
  savings_cents := (p_plan ->> 'savings')::bigint;
  other_cents := (p_plan ->> 'other')::bigint;
  if income <= 0
     or fixed_cents is null or cards_cents is null or daily_cents is null
     or savings_cents is null or other_cents is null
     or least(fixed_cents, cards_cents, daily_cents, savings_cents, other_cents) < 0
     or fixed_cents + cards_cents + daily_cents + savings_cents + other_cents <> income then
    raise exception 'onboarding_invalid' using errcode = 'P0001', detail = 'plan';
  end if;

  -- 1. Earlier months keep the defaults they were computed with.
  select min(m) into first_month from (
    select min(start_month)::date as m from public.recurring_items where household_id = p_household_id
    union all select min(month)::date from public.month_entries where household_id = p_household_id
    union all select min(competence_month)::date from public.transactions where household_id = p_household_id
  ) as starts;
  if first_month is not null and first_month < p_month then
    insert into public.budget_month_values (household_id, month, budget_group_id, value_type, value)
    select p_household_id, s.m::date, g.id, g.default_type, g.default_value
      from generate_series(first_month::timestamp, (p_month - interval '1 month')::timestamp, interval '1 month') as s(m)
     cross join public.budget_groups g
     where g.household_id = p_household_id and not g.archived
    on conflict (household_id, month, budget_group_id) do nothing;
  end if;

  -- 2. The plan becomes the defaults (the same groups src/domain/budget.ts defaultItemGroupId picks).
  select id into fixed_group from public.budget_groups
   where household_id = p_household_id and kind = 'items' and not archived
   order by sort, created_at limit 1;
  select coalesce(
           (select id from public.budget_groups
             where household_id = p_household_id and kind = 'items' and not archived
               and lower(trim(name)) = 'outros'
             order by sort, created_at limit 1),
           (select id from public.budget_groups
             where household_id = p_household_id and kind = 'items' and not archived
             order by sort desc, created_at desc limit 1))
    into other_group;

  update public.budget_groups
     set default_type = 'amount',
         default_value = case
           when kind = 'cards' then cards_cents
           when kind = 'daily' then daily_cents
           when kind = 'savings' then savings_cents
           else (case when id = fixed_group then fixed_cents else 0 end)
              + (case when id = other_group then other_cents else 0 end)
         end
   where household_id = p_household_id and not archived;

  -- 3. Accounts the household doesn't have yet.
  if not exists (select 1 from public.accounts where household_id = p_household_id and type = 'checking' and not archived) then
    insert into public.accounts (household_id, type, name, opening_balance_cents, color)
    values (p_household_id, 'checking', 'Conta corrente', 0, 'red');
  end if;
  if p_profile in ('cnpj', 'both')
     and not exists (select 1 from public.accounts where household_id = p_household_id and type = 'business') then
    insert into public.accounts (household_id, type, name, opening_balance_cents, color)
    values (p_household_id, 'business', 'Conta PJ', 0, 'yellow');
  end if;

  -- 4. Recurring income items, from p_month on.
  insert into public.recurring_items
    (household_id, kind, name, default_amount_cents, start_month, is_owner_salary, is_salary)
  select p_household_id, i.item_kind, i.item_name, i.cents, p_month, i.is_owner, i.is_sal
    from (values
      ('personal_income', 'Salário', salary, false, true, p_profile in ('clt', 'both')),
      ('business_revenue', 'Faturamento do CNPJ', revenue, false, false, p_profile in ('cnpj', 'both')),
      ('business_cost', 'Custos e impostos do CNPJ', costs, false, false, p_profile in ('cnpj', 'both')),
      ('business_cost', 'Pró-labore', withdrawal, true, false, p_profile in ('cnpj', 'both'))
    ) as i(item_kind, item_name, cents, is_owner, is_sal, wanted)
   where i.wanted
     and i.cents > 0
     and not exists (
       select 1 from public.recurring_items r
        where r.household_id = p_household_id
          and r.kind = i.item_kind
          and lower(trim(r.name)) = lower(i.item_name)
          and r.start_month <= p_month
          and (r.end_month is null or r.end_month >= p_month)
     );

  -- 5. Done.
  update public.households
     set onboarding_done = true, onboarding_skipped = false, income_profile = p_profile
   where id = p_household_id;
end;
$$;

revoke execute on function public.finish_onboarding(uuid, text, date, text, bigint, bigint, bigint, bigint, jsonb)
  from public, anon;
grant execute on function public.finish_onboarding(uuid, text, date, text, bigint, bigint, bigint, bigint, jsonb)
  to authenticated;
