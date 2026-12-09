-- T11 — Default categories (pt-BR labels) for every household, existing and new.
-- Seeded once per household; after that they are the household's own rows, renamed or archived
-- like any other. Re-running the seed skips names the household already has
-- (categories_household_name_idx is unique on lower(name)), so nothing is duplicated.

create function public.seed_default_categories(target_household_id uuid)
returns void
language sql
security definer
set search_path = ''
as $$
  -- created_at follows the list order, so chips without usage keep this order ("Outros" last).
  insert into public.categories (household_id, name, created_at)
  select target_household_id, t.name, now() + t.position * interval '1 microsecond'
  from unnest(array[
    'Supermercado',
    'Restaurante/iFood/Padaria',
    'Farmácia',
    'Transporte',
    'Compras online',
    'Assinaturas',
    'Cuidado pessoal',
    'Casa',
    'Lazer',
    'Outros'
  ]) with ordinality as t(name, position)
  on conflict do nothing;
$$;

-- Runs as the owner, so nobody may call it directly (it could seed another household).
revoke execute on function public.seed_default_categories(uuid) from public, anon, authenticated;

create function public.seed_categories_for_new_household()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.seed_default_categories(new.id);
  return new;
end;
$$;

revoke execute on function public.seed_categories_for_new_household() from public, anon, authenticated;

create trigger households_seed_default_categories
  after insert on public.households
  for each row execute function public.seed_categories_for_new_household();

-- Households that already exist.
select public.seed_default_categories(id) from public.households;
