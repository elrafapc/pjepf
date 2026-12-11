-- T16d — Access requests and the admin panel (ADR-049).
-- Narrows 0012 (ADR-048): an invite code may be bound to one email and may be revoked. Someone
-- without a code can ask for access with the general code (the "master code" the admin shares by
-- hand); an admin approves the request, which creates a code bound to that email.
--
-- Nothing here belongs to a household: admins, the sign-up settings and the requests are global,
-- like invite_codes. Clients never read or write these tables: anon only calls request_access, and
-- the admin works through security-definer functions that check is_admin() first. No admin email
-- is written anywhere: an admin is added in the SQL editor (see the README "Admin" section).

create extension if not exists pgcrypto with schema extensions;

-- Admins ---------------------------------------------------------------------------------------

create table public.admins (
  user_id uuid primary key references auth.users (id) on delete cascade,
  created_at timestamptz not null default now()
);

alter table public.admins enable row level security;
revoke all on public.admins from anon, authenticated;

create function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.admins where user_id = (select auth.uid()));
$$;

revoke execute on function public.is_admin() from public, anon;
grant execute on function public.is_admin() to authenticated;

-- Refuses the call unless the signed-in user is an admin. 42501 = insufficient privilege.
create function public.assert_admin()
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.is_admin() then
    raise exception 'not_admin' using errcode = '42501';
  end if;
end;
$$;

revoke execute on function public.assert_admin() from public, anon, authenticated;

-- Invite codes: bound to an email, revocable -----------------------------------------------------

alter table public.invite_codes
  add column email text check (email is null or (email = lower(email) and length(email) <= 254)),
  add column revoked_at timestamptz;

-- A code with an email works only for a new user with that email; a revoked code never works.
create or replace function public.handle_new_user_invite()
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
   where code = given
     and used_at is null
     and revoked_at is null
     and (email is null or email = lower(new.email))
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

-- A fresh code: 12 characters without look-alikes (no 0/O, 1/I/L).
create function public.new_invite_code()
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  alphabet constant text := 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  bytes bytea := extensions.gen_random_bytes(12);
  result text := '';
begin
  for i in 0..11 loop
    result := result || substr(alphabet, 1 + (get_byte(bytes, i) % length(alphabet)), 1);
  end loop;
  return result;
end;
$$;

revoke execute on function public.new_invite_code() from public, anon, authenticated;

-- What a person types as a code: spaces dropped, upper case (same as /cadastro does).
create function public.normalize_code(value text)
returns text
language sql
immutable
set search_path = ''
as $$
  select upper(regexp_replace(coalesce(value, ''), '\s', '', 'g'));
$$;

revoke execute on function public.normalize_code(text) from public, anon, authenticated;

-- Sign-up settings (one row) ---------------------------------------------------------------------

create table public.signup_settings (
  id boolean primary key default true check (id),
  master_code_hash text,
  requests_enabled boolean not null default false,
  updated_at timestamptz not null default now()
);

insert into public.signup_settings (id) values (true);

alter table public.signup_settings enable row level security;
revoke all on public.signup_settings from anon, authenticated;

-- Access requests --------------------------------------------------------------------------------

create table public.access_requests (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(name) between 1 and 100),
  email text not null check (email = lower(email) and length(email) <= 254 and email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  message text check (message is null or length(message) <= 500),
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  created_at timestamptz not null default now(),
  decided_at timestamptz,
  decided_by uuid references auth.users (id) on delete set null,
  invite_code text references public.invite_codes (code) on delete set null
);

-- One pending request per email.
create unique index access_requests_one_pending on public.access_requests (email) where status = 'pending';

alter table public.access_requests enable row level security;
revoke all on public.access_requests from anon, authenticated;

-- Most pending requests at once: past it, nobody can add more until the admin decides some.
-- (A cheap brake on a leaked general code; the admin can also turn requests off.)

/**
 * Anyone (anon included) may ask for access with the general code. A wrong code and requests being
 * off give the same error, so the answer tells nothing about the code. A second request from an
 * email that already has one pending is accepted silently and changes nothing.
 */
create function public.request_access(p_name text, p_email text, p_master_code text, p_message text default null)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  settings public.signup_settings;
  clean_name text := trim(coalesce(p_name, ''));
  clean_email text := lower(trim(coalesce(p_email, '')));
  clean_message text := nullif(trim(coalesce(p_message, '')), '');
  given text := public.normalize_code(p_master_code);
  pending integer;
begin
  -- Locking the single row serializes requests, so the pending limit is exact.
  select * into settings from public.signup_settings where id for update;

  if not found
     or not settings.requests_enabled
     or settings.master_code_hash is null
     or extensions.crypt(given, settings.master_code_hash) <> settings.master_code_hash then
    raise exception 'request_refused' using errcode = 'P0001';
  end if;

  if length(clean_name) not between 1 and 100
     or length(clean_email) > 254
     or clean_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'
     or length(coalesce(clean_message, '')) > 500 then
    raise exception 'request_invalid' using errcode = 'P0001';
  end if;

  select count(*) into pending from public.access_requests where status = 'pending';
  if pending >= 20 then
    raise exception 'request_limit' using errcode = 'P0001';
  end if;

  insert into public.access_requests (name, email, message)
  values (clean_name, clean_email, clean_message)
  on conflict (email) where status = 'pending' do nothing;
end;
$$;

revoke execute on function public.request_access(text, text, text, text) from public;
grant execute on function public.request_access(text, text, text, text) to anon, authenticated;

-- Admin functions --------------------------------------------------------------------------------

create function public.list_requests()
returns table (
  id uuid,
  name text,
  email text,
  message text,
  status text,
  created_at timestamptz,
  decided_at timestamptz,
  invite_code text
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform public.assert_admin();
  return query
    select r.id, r.name, r.email, r.message, r.status, r.created_at, r.decided_at, r.invite_code
      from public.access_requests r
     order by r.created_at desc;
end;
$$;

/** Approves a pending request: a code bound to its email that creates a household. Returns the code. */
create function public.approve_request(p_id uuid)
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  request public.access_requests;
  new_code text := public.new_invite_code();
begin
  perform public.assert_admin();
  select * into request from public.access_requests where id = p_id and status = 'pending' for update;
  if not found then
    raise exception 'request_not_pending' using errcode = 'P0001';
  end if;

  insert into public.invite_codes (code, creates_household, email) values (new_code, true, request.email);
  update public.access_requests
     set status = 'approved', decided_at = now(), decided_by = auth.uid(), invite_code = new_code
   where id = p_id;
  return new_code;
end;
$$;

create function public.reject_request(p_id uuid)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  perform public.assert_admin();
  update public.access_requests
     set status = 'rejected', decided_at = now(), decided_by = auth.uid()
   where id = p_id and status = 'pending';
  if not found then
    raise exception 'request_not_pending' using errcode = 'P0001';
  end if;
end;
$$;

/** A code bound to an email. creates_household = false: the account starts without a household. */
create function public.create_invite(p_email text, p_creates_household boolean)
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  clean_email text := lower(trim(coalesce(p_email, '')));
  new_code text := public.new_invite_code();
begin
  perform public.assert_admin();
  if length(clean_email) > 254 or clean_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
    raise exception 'invalid_email' using errcode = 'P0001';
  end if;
  insert into public.invite_codes (code, creates_household, email)
  values (new_code, coalesce(p_creates_household, true), clean_email);
  return new_code;
end;
$$;

create function public.list_codes()
returns table (
  code text,
  email text,
  creates_household boolean,
  created_at timestamptz,
  used_at timestamptz,
  revoked_at timestamptz
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform public.assert_admin();
  return query
    select c.code, c.email, c.creates_household, c.created_at, c.used_at, c.revoked_at
      from public.invite_codes c
     order by c.created_at desc;
end;
$$;

/** Only an unused code can be revoked; a used one already did its job. */
create function public.revoke_code(p_code text)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  perform public.assert_admin();
  update public.invite_codes
     set revoked_at = now()
   where code = public.normalize_code(p_code) and used_at is null and revoked_at is null;
  if not found then
    raise exception 'code_not_revocable' using errcode = 'P0001';
  end if;
end;
$$;

/** Whether requests are on and a general code is set; the code itself is never returned (only its hash is kept). */
create function public.get_signup_settings()
returns table (requests_enabled boolean, has_master_code boolean, updated_at timestamptz)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform public.assert_admin();
  return query
    select s.requests_enabled, s.master_code_hash is not null, s.updated_at
      from public.signup_settings s
     where s.id;
end;
$$;

create function public.set_master_code(p_code text)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  clean text := public.normalize_code(p_code);
begin
  perform public.assert_admin();
  if length(clean) < 8 then
    raise exception 'master_code_too_short' using errcode = 'P0001';
  end if;
  update public.signup_settings
     set master_code_hash = extensions.crypt(clean, extensions.gen_salt('bf', 10)), updated_at = now()
   where id;
end;
$$;

create function public.set_requests_enabled(p_enabled boolean)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  perform public.assert_admin();
  update public.signup_settings set requests_enabled = coalesce(p_enabled, false), updated_at = now() where id;
end;
$$;

-- Callable by signed-in users only; each one refuses non-admins itself.
revoke execute on function public.list_requests() from public, anon;
revoke execute on function public.approve_request(uuid) from public, anon;
revoke execute on function public.reject_request(uuid) from public, anon;
revoke execute on function public.create_invite(text, boolean) from public, anon;
revoke execute on function public.list_codes() from public, anon;
revoke execute on function public.revoke_code(text) from public, anon;
revoke execute on function public.get_signup_settings() from public, anon;
revoke execute on function public.set_master_code(text) from public, anon;
revoke execute on function public.set_requests_enabled(boolean) from public, anon;
grant execute on function public.list_requests() to authenticated;
grant execute on function public.approve_request(uuid) to authenticated;
grant execute on function public.reject_request(uuid) to authenticated;
grant execute on function public.create_invite(text, boolean) to authenticated;
grant execute on function public.list_codes() to authenticated;
grant execute on function public.revoke_code(text) to authenticated;
grant execute on function public.get_signup_settings() to authenticated;
grant execute on function public.set_master_code(text) to authenticated;
grant execute on function public.set_requests_enabled(boolean) to authenticated;
