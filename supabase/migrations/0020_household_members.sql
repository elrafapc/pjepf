-- T16b — Household members and who entered each thing (ADR-057).
--
-- invite_codes.join_household_id   a code made by a member: whoever signs up with it joins that
--                                  household (no new household, no period of its own: the person
--                                  follows the household's expiry). Always bound to an email.
-- invite_codes.invited_by          the member who made it ("Convite pendente" is theirs).
--
-- Members work through RPCs on their own household: list_members and list_member_invites also
-- while its access has ended (it is read-only, ADR-054); create_member_invite,
-- cancel_member_invite, remove_member and set_display_name only while it is active.
--
-- created_by on transactions (since 0002), recurring_items, recurring_amounts and month_entries:
-- stamped by a trigger, so a client can neither choose nor change it. Savings-box movements are
-- transactions.

-- Invite codes that join a household -------------------------------------------------------------

alter table public.invite_codes
  add column join_household_id uuid references public.households (id) on delete cascade,
  add column invited_by uuid references auth.users (id) on delete set null,
  add constraint invite_codes_join_is_bound check (
    join_household_id is null
    or (email is not null and not creates_household and access_days is null and access_until is null)
  );

create index invite_codes_join_household_idx
  on public.invite_codes (join_household_id) where join_household_id is not null;

-- Members per household. One place, read by the sign-up trigger and by create_member_invite.
create function public.max_household_members()
returns integer
language sql
immutable
set search_path = ''
as $$ select 5 $$;

revoke execute on function public.max_household_members() from public, anon, authenticated;

create or replace function public.handle_new_user_invite()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  given text := upper(trim(coalesce(new.raw_user_meta_data ->> 'invite_code', '')));
  with_household boolean;
  period_days integer;
  ends_at timestamptz;
  joined_household uuid;
  new_household uuid;
begin
  -- Marking the code used in the same statement that checks it keeps two sign-ups from sharing it.
  update public.invite_codes
     set used_by = new.id, used_at = now()
   where code = given
     and used_at is null
     and revoked_at is null
     and (email is null or email = lower(new.email))
  returning creates_household, access_days, access_until, join_household_id
       into with_household, period_days, ends_at, joined_household;

  if not found then
    raise exception 'invite_code_invalid' using errcode = 'P0001';
  end if;

  if joined_household is not null then
    -- Two people joining at once wait for each other, so the limit holds. Raising undoes the
    -- update above: the code stays unused.
    perform 1 from public.households where id = joined_household for no key update;
    if (select count(*) from public.household_members where household_id = joined_household)
         >= public.max_household_members() then
      raise exception 'member_limit' using errcode = 'P0001';
    end if;
    insert into public.household_members (household_id, user_id) values (joined_household, new.id);
  elsif with_household then
    insert into public.households (name, access_expires_at)
    values (
      'Minha casa',
      case
        when ends_at is not null then ends_at
        when period_days is not null then now() + make_interval(days => period_days)
      end
    )
    returning id into new_household;
    insert into public.household_members (household_id, user_id) values (new_household, new.id);
  end if;

  return new;
end;
$$;

revoke execute on function public.handle_new_user_invite() from public, anon, authenticated;

-- Member functions -------------------------------------------------------------------------------

/**
 * The caller's household, the one the app shows (the oldest). Refuses someone without one and,
 * with p_write, a household whose access has ended. With p_write its row is locked too, so
 * changes to its members happen one at a time.
 */
create function public.my_household_id(p_write boolean)
returns uuid
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  me uuid := (select auth.uid());
  mine uuid;
begin
  select h.id into mine
    from public.households h
    join public.household_members m on m.household_id = h.id
   where m.user_id = me
   order by h.created_at
   limit 1;
  if me is null or mine is null then
    raise exception 'not_member' using errcode = '42501';
  end if;
  if p_write then
    perform 1 from public.households where id = mine for no key update;
    -- Removed while waiting for the lock.
    if not exists (select 1 from public.household_members where household_id = mine and user_id = me) then
      raise exception 'not_member' using errcode = '42501';
    end if;
    if not public.is_household_active(mine) then
      raise exception 'access_expired' using errcode = '42501';
    end if;
  end if;
  return mine;
end;
$$;

/** 'ana@example.com' → 'a***@example.com', as in list_feedback (0017). */
create function public.mask_email(p_email text)
returns text
language sql
immutable
set search_path = ''
as $$ select regexp_replace(p_email, '^(.).*(@[^@]*)$', '\1***\2') $$;

/** The household's members, oldest first. Only the caller's own email comes whole. */
create function public.list_members()
returns table (user_id uuid, name text, email text, joined_at timestamptz, is_me boolean)
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  mine uuid := public.my_household_id(false);
begin
  return query
    select m.user_id,
           coalesce(nullif(trim(m.display_name), ''), split_part(u.email::text, '@', 1)),
           case when m.user_id = auth.uid() then u.email::text else public.mask_email(u.email::text) end,
           m.created_at,
           m.user_id = auth.uid()
      from public.household_members m
      join auth.users u on u.id = m.user_id
     where m.household_id = mine
     order by m.created_at, m.user_id;
end;
$$;

/** The household's invites, newest first. The code and the whole email only while it is pending. */
create function public.list_member_invites()
returns table (code text, email text, created_at timestamptz, status text, is_mine boolean)
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  mine uuid := public.my_household_id(false);
begin
  return query
    select case when s.status = 'pending' then c.code end,
           case when s.status = 'pending' then c.email else public.mask_email(c.email) end,
           c.created_at,
           s.status,
           coalesce(c.invited_by = auth.uid(), false)
      from public.invite_codes c
      cross join lateral (
        select case
                 when c.used_at is not null then 'used'
                 when c.revoked_at is not null then 'cancelled'
                 else 'pending'
               end as status
      ) s
     where c.join_household_id = mine
     order by c.created_at desc;
end;
$$;

/** A code for one person, by email, to join the caller's household. At most 10 pending, 5 members. */
create function public.create_member_invite(p_email text)
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  mine uuid := public.my_household_id(true);
  clean_email text := lower(trim(coalesce(p_email, '')));
  new_code text;
begin
  if length(clean_email) > 254 or clean_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
    raise exception 'invalid_email' using errcode = 'P0001';
  end if;
  if (select count(*) from public.household_members where household_id = mine)
       >= public.max_household_members() then
    raise exception 'member_limit' using errcode = 'P0001';
  end if;
  -- A code only works at sign-up, so it would never work for someone who has an account.
  if exists (select 1 from auth.users u where lower(u.email::text) = clean_email) then
    raise exception 'email_has_account' using errcode = 'P0001';
  end if;
  if exists (
    select 1 from public.invite_codes
     where join_household_id = mine and email = clean_email and used_at is null and revoked_at is null
  ) then
    raise exception 'invite_pending' using errcode = 'P0001';
  end if;
  if (select count(*) from public.invite_codes
       where join_household_id = mine and used_at is null and revoked_at is null) >= 10 then
    raise exception 'invite_limit' using errcode = 'P0001';
  end if;

  new_code := public.new_invite_code();
  insert into public.invite_codes (code, creates_household, email, access_days, join_household_id, invited_by)
  values (new_code, false, clean_email, null, mine, auth.uid());
  return new_code;
end;
$$;

/** Withdraws a pending invite of the caller's household, whoever made it. */
create function public.cancel_member_invite(p_code text)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  mine uuid := public.my_household_id(true);
begin
  update public.invite_codes
     set revoked_at = now()
   where code = public.normalize_code(p_code)
     and join_household_id = mine
     and used_at is null
     and revoked_at is null;
  if not found then
    raise exception 'invite_not_pending' using errcode = 'P0001';
  end if;
end;
$$;

/**
 * Takes someone out of the caller's household: the account stays, the access ends. Nobody removes
 * themselves, so the caller always remains and the household is never empty. The pending invites
 * that person made are withdrawn, or they could come back with one.
 */
create function public.remove_member(p_user_id uuid)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  mine uuid := public.my_household_id(true);
begin
  if p_user_id = auth.uid() then
    raise exception 'cannot_remove_self' using errcode = 'P0001';
  end if;
  delete from public.household_members where household_id = mine and user_id = p_user_id;
  if not found then
    raise exception 'member_not_found' using errcode = 'P0001';
  end if;
  update public.invite_codes
     set revoked_at = now()
   where join_household_id = mine and invited_by = p_user_id and used_at is null and revoked_at is null;
end;
$$;

/** The caller's own name in the household. Someone who joined never sees the onboarding that asks it. */
create function public.set_display_name(p_name text)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  mine uuid := public.my_household_id(true);
  clean_name text := trim(coalesce(p_name, ''));
begin
  if length(clean_name) not between 1 and 60 then
    raise exception 'invalid_name' using errcode = 'P0001';
  end if;
  update public.household_members set display_name = clean_name where household_id = mine and user_id = auth.uid();
end;
$$;

revoke execute on function public.my_household_id(boolean) from public, anon, authenticated;
revoke execute on function public.mask_email(text) from public, anon, authenticated;
revoke execute on function public.list_members() from public, anon;
revoke execute on function public.list_member_invites() from public, anon;
revoke execute on function public.create_member_invite(text) from public, anon;
revoke execute on function public.cancel_member_invite(text) from public, anon;
revoke execute on function public.remove_member(uuid) from public, anon;
revoke execute on function public.set_display_name(text) from public, anon;
grant execute on function public.list_members() to authenticated;
grant execute on function public.list_member_invites() to authenticated;
grant execute on function public.create_member_invite(text) to authenticated;
grant execute on function public.cancel_member_invite(text) to authenticated;
grant execute on function public.remove_member(uuid) to authenticated;
grant execute on function public.set_display_name(text) to authenticated;

-- Who entered it ---------------------------------------------------------------------------------

alter table public.recurring_items
  add column created_by uuid default auth.uid() references auth.users (id) on delete set null;
alter table public.recurring_amounts
  add column created_by uuid default auth.uid() references auth.users (id) on delete set null;
alter table public.month_entries
  add column created_by uuid default auth.uid() references auth.users (id) on delete set null;

-- Existing rows: with exactly one member there is only one possible author. With more, nobody can
-- tell any more, so null stays null.
do $$
declare
  t text;
begin
  foreach t in array array['transactions', 'recurring_items', 'recurring_amounts', 'month_entries']
  loop
    execute format(
      'update public.%I r
          set created_by = only_member.user_id
         from (select household_id, (array_agg(user_id))[1] as user_id
                 from public.household_members
                group by household_id
               having count(*) = 1) only_member
        where only_member.household_id = r.household_id
          and r.created_by is null',
      t
    );
  end loop;
end $$;

-- Not security definer, so current_user is the caller (as guard_access_expiry, 0016): a client role
-- gets its own id on a new row and can't change it later, upserts included. Restore (secret key),
-- security definer functions and the foreign key's "set null" pass.
create function public.stamp_created_by()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if current_user in ('anon', 'authenticated') then
    if tg_op = 'INSERT' then
      new.created_by := auth.uid();
    else
      new.created_by := old.created_by;
    end if;
  end if;
  return new;
end;
$$;

revoke execute on function public.stamp_created_by() from public, anon, authenticated;

do $$
declare
  t text;
begin
  foreach t in array array['transactions', 'recurring_items', 'recurring_amounts', 'month_entries']
  loop
    execute format(
      'create trigger %I before insert or update on public.%I
         for each row execute function public.stamp_created_by()',
      t || '_stamp_created_by', t
    );
  end loop;
end $$;
