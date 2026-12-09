-- T14b — Configurable budget groups (ADR-030; supersedes ADR-010's fixed groups and ADR-026's
-- Contributions group).
-- Every household has its own groups. A group's default is a percent of the month's base (basis
-- points, one decimal: multiples of 10) or a fixed amount (cents); a month may override it with
-- either. Nothing computed is stored: allocations, totals and "sem destino" live in
-- src/domain/budget.ts. The Dia a dia group's amount is the month's envelope, so the household
-- envelope and the per-month envelope columns go away.

-- ---------------------------------------------------------------------------
-- Groups. kind: cards, daily and savings exist once per household and are never archived;
-- items groups (Fixos, Outros, custom) plan the outflow items that reference them.
create table public.budget_groups (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id) on delete cascade,
  name text not null check (length(trim(name)) > 0),
  kind text not null check (kind in ('cards', 'daily', 'savings', 'items')),
  default_type text not null check (default_type in ('percent', 'amount')),
  default_value bigint not null check (default_value >= 0),
  sort integer not null default 0,
  archived boolean not null default false,
  created_at timestamptz not null default now(),
  unique (household_id, id),
  check (default_type <> 'percent' or (default_value <= 10000 and default_value % 10 = 0)),
  check (not archived or kind = 'items')
);

create unique index budget_groups_one_per_kind_idx on public.budget_groups (household_id, kind) where kind <> 'items';
create unique index budget_groups_name_idx on public.budget_groups (household_id, lower(name)) where not archived;

-- A month's own value for a group; a group without one follows its default.
create table public.budget_month_values (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id) on delete cascade,
  month public.month_start not null,
  budget_group_id uuid not null,
  value_type text not null check (value_type in ('percent', 'amount')),
  value bigint not null check (value >= 0),
  created_at timestamptz not null default now(),
  unique (household_id, id),
  -- household_id first, so another household's group can't be probed through this key (ADR-019).
  unique (household_id, month, budget_group_id),
  check (value_type <> 'percent' or (value <= 10000 and value % 10 = 0)),
  foreign key (household_id, budget_group_id)
    references public.budget_groups (household_id, id) on delete cascade
);

do $$
declare
  t text;
begin
  foreach t in array array['budget_groups', 'budget_month_values']
  loop
    execute format('alter table public.%I enable row level security', t);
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

-- ---------------------------------------------------------------------------
-- Default groups, seeded once per household (skipped when it already has groups).
create function public.seed_budget_groups(target_household_id uuid, daily_cents bigint)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.budget_groups (household_id, name, kind, default_type, default_value, sort)
  select target_household_id, g.name, g.kind, g.default_type, g.default_value, g.sort
  from (values
    ('Fixos', 'items', 'percent', 3060::bigint, 1),
    ('Cartões', 'cards', 'percent', 1260::bigint, 2),
    ('Dia a dia', 'daily', 'amount', daily_cents, 3),
    ('Poupança', 'savings', 'percent', 3520::bigint, 4),
    ('Outros', 'items', 'percent', 0::bigint, 5)
  ) as g(name, kind, default_type, default_value, sort)
  where not exists (select 1 from public.budget_groups b where b.household_id = target_household_id);
$$;

revoke execute on function public.seed_budget_groups(uuid, bigint) from public, anon, authenticated;

create function public.seed_budget_groups_for_new_household()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.seed_budget_groups(new.id, 600000);
  return new;
end;
$$;

revoke execute on function public.seed_budget_groups_for_new_household() from public, anon, authenticated;

create trigger households_seed_budget_groups
  after insert on public.households
  for each row execute function public.seed_budget_groups_for_new_household();

-- Households that already exist: Dia a dia starts from their envelope.
select public.seed_budget_groups(id, envelope_cents) from public.households;

-- ---------------------------------------------------------------------------
-- Outflow items and one-off outflows reference a group; null = the kind's default group
-- (src/domain/budget.ts). Contributions items move to Fixos.
alter table public.recurring_items
  add column budget_group_id uuid,
  add constraint recurring_items_budget_group_id_kind check (budget_group_id is null or kind in ('fixed', 'other_outflow')),
  add foreign key (household_id, budget_group_id) references public.budget_groups (household_id, id);

alter table public.month_entries
  add column budget_group_id uuid,
  add constraint month_entries_budget_group_id_kind check (budget_group_id is null or kind in ('fixed', 'other_outflow')),
  add foreign key (household_id, budget_group_id) references public.budget_groups (household_id, id);

create index recurring_items_budget_group_idx on public.recurring_items (household_id, budget_group_id)
  where budget_group_id is not null;
create index month_entries_budget_group_idx on public.month_entries (household_id, budget_group_id)
  where budget_group_id is not null;

update public.recurring_items i
set budget_group_id = g.id
from public.budget_groups g
where g.household_id = i.household_id
  and i.kind in ('fixed', 'other_outflow')
  and g.name = case when coalesce(i.budget_group, case i.kind when 'fixed' then 'fixed' else 'other' end) = 'other'
                    then 'Outros' else 'Fixos' end;

update public.month_entries e
set budget_group_id = g.id
from public.budget_groups g
where g.household_id = e.household_id
  and e.recurring_item_id is null
  and e.kind in ('fixed', 'other_outflow')
  and g.name = case when coalesce(e.budget_group, case e.kind when 'fixed' then 'fixed' else 'other' end) = 'other'
                    then 'Outros' else 'Fixos' end;

alter table public.recurring_items drop column budget_group;
alter table public.month_entries drop column budget_group;

-- ---------------------------------------------------------------------------
-- Month overrides move over, rounded to one decimal; Contributions' % is added to Fixos.
-- The old household defaults (month null) are replaced by the seeded groups above.
insert into public.budget_month_values (household_id, month, budget_group_id, value_type, value)
select p.household_id, p.month, g.id, 'percent', least(round(sum(p.percent) * 10) * 10, 10000)::bigint
from public.budget_percentages p
join public.budget_groups g
  on g.household_id = p.household_id
 and g.name = case p.budget_group
                when 'fixed' then 'Fixos'
                when 'contributions' then 'Fixos'
                when 'cards' then 'Cartões'
                when 'daily' then 'Dia a dia'
                when 'savings' then 'Poupança'
                else 'Outros'
              end
where p.month is not null
group by p.household_id, p.month, g.id;

-- A month's own envelope becomes that month's Dia a dia amount.
insert into public.budget_month_values (household_id, month, budget_group_id, value_type, value)
select s.household_id, s.month, g.id, 'amount', s.envelope_cents
from public.month_settings s
join public.budget_groups g on g.household_id = s.household_id and g.kind = 'daily'
where s.envelope_cents is not null
on conflict (household_id, month, budget_group_id)
  do update set value_type = excluded.value_type, value = excluded.value;

drop table public.budget_percentages;
alter table public.month_settings drop column envelope_cents;
alter table public.households drop column envelope_cents;
