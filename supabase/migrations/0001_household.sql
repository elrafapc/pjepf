-- T04 — Household schema + RLS (ADR-003)
-- Every table in this app carries household_id and is guarded by public.is_member().
-- Households and memberships are managed by scripts/setup-household.sql (runs as
-- the database owner), so clients get read access only, plus updating their own household.

create table public.households (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(trim(name)) > 0),
  -- Which income the tithe is computed on (rule lives in src/domain/tithe.ts, T13).
  tithe_base text not null default 'personal_income',
  -- Monthly daily-spending envelope, in cents (ADR-005, ADR-010).
  envelope_cents bigint not null default 600000 check (envelope_cents >= 0),
  created_at timestamptz not null default now()
);

create table public.household_members (
  household_id uuid not null references public.households (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (household_id, user_id)
);

create index household_members_user_id_idx on public.household_members (user_id);

-- True when the signed-in user belongs to the household.
-- SECURITY DEFINER so policies on household_members can call it without recursing into RLS.
create function public.is_member(target_household_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.household_members m
    where m.household_id = target_household_id
      and m.user_id = (select auth.uid())
  );
$$;

revoke execute on function public.is_member(uuid) from public, anon;
grant execute on function public.is_member(uuid) to authenticated;

alter table public.households enable row level security;
alter table public.household_members enable row level security;

-- Anonymous visitors get nothing, even before RLS is evaluated.
revoke all on public.households from anon;
revoke all on public.household_members from anon;

create policy "members read their household"
  on public.households for select
  to authenticated
  using (public.is_member(id));

create policy "members update their household"
  on public.households for update
  to authenticated
  using (public.is_member(id))
  with check (public.is_member(id));

create policy "members read their household's members"
  on public.household_members for select
  to authenticated
  using (public.is_member(household_id));

-- No insert/delete policies on households and no write policies on household_members:
-- with RLS on, those operations are denied to every client role.
