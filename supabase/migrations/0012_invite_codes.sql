-- T16c — Invite-only sign-up (ADR-048).
-- Public sign-up is on in Supabase Auth, but every new auth user must bring an unused invite code
-- in its user metadata (`invite_code`). The trigger below consumes the code and, for a household
-- code, creates a household for the user. The new household gets only what the existing triggers
-- seed for every household: the default categories (0004) and budget groups (0006). No accounts,
-- no balances, no personal data.
--
-- Supabase Auth inserts admin-created users (dashboard "Add user", admin API) exactly like
-- sign-ups: at insert time neither has email_confirmed_at or custom app metadata yet. So there is
-- no exemption: every new user needs a code. A code with creates_household = false lets a user in
-- without a household (a second member linked by scripts/setup-household.sql, or the users
-- recreated before a restore, ADR-034).

create table public.invite_codes (
  code text primary key check (code = upper(code) and length(code) >= 8),
  creates_household boolean not null default true,
  created_at timestamptz not null default now(),
  used_by uuid references auth.users (id) on delete set null,
  used_at timestamptz
);

-- Codes are handled only in the SQL editor and by the trigger: no client role can touch them.
alter table public.invite_codes enable row level security;
revoke all on public.invite_codes from anon, authenticated;
-- No policies: with RLS on, every client operation is denied.

create function public.handle_new_user_invite()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  given text := upper(trim(coalesce(new.raw_user_meta_data ->> 'invite_code', '')));
  with_household boolean;
  new_household uuid;
begin
  -- Marking the code used in the same statement that checks it keeps two sign-ups from sharing it.
  update public.invite_codes
     set used_by = new.id, used_at = now()
   where code = given and used_at is null
  returning creates_household into with_household;

  if not found then
    raise exception 'invite_code_invalid' using errcode = 'P0001';
  end if;

  if with_household then
    insert into public.households (name) values ('Minha casa')
    returning id into new_household;
    insert into public.household_members (household_id, user_id) values (new_household, new.id);
  end if;

  return new;
end;
$$;

revoke execute on function public.handle_new_user_invite() from public, anon, authenticated;

-- AFTER insert: household_members.user_id references auth.users, so the row must exist. Raising
-- here still aborts the insert, and Supabase Auth answers "Database error saving new user".
create trigger on_auth_user_created_invite
  after insert on auth.users
  for each row execute function public.handle_new_user_invite();
