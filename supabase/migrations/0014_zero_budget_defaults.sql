-- New households start with an empty plan (ADR-030, amended 2026-12-11).
-- The groups seeded by 0006 carried one household's own plan (Fixos 30,6%, Cartões 12,6%,
-- Dia a dia R$ 6.000,00, Poupança 35,2%), so a fresh account showed a negative economic balance
-- before anything was entered. From now on every seeded group starts at zero: no savings target,
-- no envelope. A zero default means "not set": the app shows no "(padrão …)" next to it.
--
-- Only the seed functions change. Rows that already exist (every current household's groups and
-- month values) are not touched.

create or replace function public.seed_budget_groups(target_household_id uuid, daily_cents bigint)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.budget_groups (household_id, name, kind, default_type, default_value, sort)
  select target_household_id, g.name, g.kind, g.default_type, g.default_value, g.sort
  from (values
    ('Fixos', 'items', 'percent', 0::bigint, 1),
    ('Cartões', 'cards', 'percent', 0::bigint, 2),
    ('Dia a dia', 'daily', 'amount', daily_cents, 3),
    ('Poupança', 'savings', 'percent', 0::bigint, 4),
    ('Outros', 'items', 'percent', 0::bigint, 5)
  ) as g(name, kind, default_type, default_value, sort)
  where not exists (select 1 from public.budget_groups b where b.household_id = target_household_id);
$$;

revoke execute on function public.seed_budget_groups(uuid, bigint) from public, anon, authenticated;

create or replace function public.seed_budget_groups_for_new_household()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.seed_budget_groups(new.id, 0);
  return new;
end;
$$;

revoke execute on function public.seed_budget_groups_for_new_household() from public, anon, authenticated;
