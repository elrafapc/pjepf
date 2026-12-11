-- T16e — Access periods per household (ADR-054).
--
-- households.access_expires_at   when the household's access ends; null = never. Existing
--                                households stay null.
-- invite_codes.access_days       how long a household created by this code lasts, counted from
--                                the sign-up (default 60; null = no expiry)
-- invite_codes.access_until      or a fixed end instead (end of a day chosen by the admin);
--                                wins over access_days. A code that joins an existing household
--                                (creates_household = false) has neither: the person follows the
--                                household's own expiry.
--
-- An expired household is read-only, enforced here and not only on screen: RLS still lets its
-- members read (and export) every row, but refuses every insert, update and delete, through
-- is_household_active(). Members can't move their own expiry: only the admin RPCs (and the secret
-- key) change it.
--
-- Renewal: a member of an expired household, or of one that ends in 7 days or less, calls
-- request_renewal(message), which files an access request of type 'renewal'. Approving it moves the
-- expiry from max(now, current expiry).

-- Columns ----------------------------------------------------------------------------------------

alter table public.households
  add column access_expires_at timestamptz;

alter table public.invite_codes
  add column access_days integer default 60 check (access_days is null or access_days between 1 and 3650),
  add column access_until timestamptz;

-- Period helpers ---------------------------------------------------------------------------------

/**
 * The expiry a period gives: p_until = the end of that day in São Paulo; else p_days after p_base;
 * both null = no expiry. Refuses a period of 0 or more than 10 years, and a date in the past.
 */
create function public.access_expiry_from(p_base timestamptz, p_days integer, p_until date)
returns timestamptz
language plpgsql
stable
set search_path = ''
as $$
begin
  if p_until is not null then
    if p_until < (now() at time zone 'America/Sao_Paulo')::date then
      raise exception 'invalid_period' using errcode = 'P0001';
    end if;
    return ((p_until + 1)::timestamp at time zone 'America/Sao_Paulo') - interval '1 second';
  end if;
  if p_days is null then
    return null;
  end if;
  if p_days not between 1 and 3650 then
    raise exception 'invalid_period' using errcode = 'P0001';
  end if;
  return p_base + make_interval(days => p_days);
end;
$$;

revoke execute on function public.access_expiry_from(timestamptz, integer, date) from public, anon, authenticated;

/**
 * True when the household's access has not ended (no expiry, or an expiry still ahead), for a
 * member of it. Every write policy below asks it.
 */
create function public.is_household_active(target_household_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    (select h.access_expires_at is null or h.access_expires_at > now()
       from public.households h
      where h.id = target_household_id
        and public.is_member(target_household_id)),
    false);
$$;

revoke execute on function public.is_household_active(uuid) from public, anon;
grant execute on function public.is_household_active(uuid) to authenticated;

-- Members can't change their own expiry ---------------------------------------------------------

-- Not security definer, so current_user is the caller: a client role (anon, authenticated) is
-- refused; the admin RPCs (security definer, owned by postgres) and the secret key pass.
create function public.guard_access_expiry()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.access_expires_at is distinct from old.access_expires_at
     and current_user in ('anon', 'authenticated') then
    raise exception 'access_expiry_locked' using errcode = '42501';
  end if;
  return new;
end;
$$;

revoke execute on function public.guard_access_expiry() from public, anon, authenticated;

create trigger households_guard_access_expiry
  before update on public.households
  for each row execute function public.guard_access_expiry();

-- RLS: read always, write only while active ------------------------------------------------------

drop policy "members update their household" on public.households;

create policy "members update their household while active"
  on public.households for update
  to authenticated
  using (public.is_member(id) and public.is_household_active(id))
  with check (public.is_member(id) and public.is_household_active(id));

do $$
declare
  t text;
begin
  foreach t in array array[
    'accounts', 'categories', 'recurring_items', 'recurring_amounts', 'debts', 'debt_balances',
    'transactions', 'month_entries', 'month_settings', 'budget_groups', 'budget_month_values'
  ]
  loop
    execute format('drop policy "members manage their household''s rows" on public.%I', t);
    execute format(
      'create policy "members read their household''s rows" on public.%I
         for select to authenticated
         using (public.is_member(household_id))',
      t
    );
    execute format(
      'create policy "members add rows while active" on public.%I
         for insert to authenticated
         with check (public.is_member(household_id) and public.is_household_active(household_id))',
      t
    );
    execute format(
      'create policy "members change rows while active" on public.%I
         for update to authenticated
         using (public.is_member(household_id) and public.is_household_active(household_id))
         with check (public.is_member(household_id) and public.is_household_active(household_id))',
      t
    );
    execute format(
      'create policy "members delete rows while active" on public.%I
         for delete to authenticated
         using (public.is_member(household_id) and public.is_household_active(household_id))',
      t
    );
  end loop;
end $$;

-- finish_onboarding writes as its owner (security definer), past RLS: the same rule is checked in
-- front of it. The 0015 function stays as the body, callable only through the new one.
alter function public.finish_onboarding(uuid, text, date, text, bigint, bigint, bigint, bigint, jsonb)
  rename to finish_onboarding_body;

revoke execute on function public.finish_onboarding_body(uuid, text, date, text, bigint, bigint, bigint, bigint, jsonb)
  from public, anon, authenticated;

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
begin
  if (select auth.uid()) is null or not public.is_member(p_household_id) then
    raise exception 'not_member' using errcode = '42501';
  end if;
  if not public.is_household_active(p_household_id) then
    raise exception 'access_expired' using errcode = '42501';
  end if;
  perform public.finish_onboarding_body(
    p_household_id, p_display_name, p_month, p_profile,
    p_salary_cents, p_revenue_cents, p_costs_cents, p_withdrawal_cents, p_plan
  );
end;
$$;

revoke execute on function public.finish_onboarding(uuid, text, date, text, bigint, bigint, bigint, bigint, jsonb)
  from public, anon;
grant execute on function public.finish_onboarding(uuid, text, date, text, bigint, bigint, bigint, bigint, jsonb)
  to authenticated;

-- Sign-up: a household code gives the new household its period ----------------------------------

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
  new_household uuid;
begin
  -- Marking the code used in the same statement that checks it keeps two sign-ups from sharing it.
  update public.invite_codes
     set used_by = new.id, used_at = now()
   where code = given
     and used_at is null
     and revoked_at is null
     and (email is null or email = lower(new.email))
  returning creates_household, access_days, access_until into with_household, period_days, ends_at;

  if not found then
    raise exception 'invite_code_invalid' using errcode = 'P0001';
  end if;

  if with_household then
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

-- Renewal requests -------------------------------------------------------------------------------

alter table public.access_requests
  add column type text not null default 'access' check (type in ('access', 'renewal')),
  add column household_id uuid references public.households (id) on delete cascade,
  add constraint access_requests_renewal_household check ((type = 'renewal') = (household_id is not null));

-- One pending renewal per household (the one-pending-per-email index from 0013 still applies).
create unique index access_requests_one_pending_renewal
  on public.access_requests (household_id) where status = 'pending' and type = 'renewal';

/**
 * A member asks for more time: the household has ended, or ends in 7 days or less. A second
 * request while one is pending is accepted and changes nothing.
 */
create function public.request_renewal(p_message text default null)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  me uuid := (select auth.uid());
  target public.households;
  member_email text;
  member_name text;
  clean_message text := nullif(trim(coalesce(p_message, '')), '');
begin
  select h.* into target
    from public.households h
    join public.household_members m on m.household_id = h.id
   where m.user_id = me
   order by h.created_at
   limit 1;
  if me is null or not found then
    raise exception 'not_member' using errcode = '42501';
  end if;
  if target.access_expires_at is null or target.access_expires_at > now() + interval '7 days' then
    raise exception 'renewal_not_needed' using errcode = 'P0001';
  end if;
  if length(coalesce(clean_message, '')) > 500 then
    raise exception 'request_invalid' using errcode = 'P0001';
  end if;

  select lower(u.email::text) into member_email from auth.users u where u.id = me;
  select coalesce(nullif(trim(m.display_name), ''), split_part(member_email, '@', 1)) into member_name
    from public.household_members m
   where m.household_id = target.id and m.user_id = me;

  insert into public.access_requests (type, household_id, name, email, message)
  values ('renewal', target.id, left(member_name, 100), member_email, clean_message)
  on conflict do nothing;
end;
$$;

revoke execute on function public.request_renewal(text) from public, anon;
grant execute on function public.request_renewal(text) to authenticated;

-- Admin functions: periods, renewals, households --------------------------------------------------

drop function public.list_requests();

create function public.list_requests()
returns table (
  id uuid,
  type text,
  name text,
  email text,
  message text,
  status text,
  created_at timestamptz,
  decided_at timestamptz,
  invite_code text,
  household_id uuid,
  household_name text,
  access_expires_at timestamptz
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform public.assert_admin();
  return query
    select r.id, r.type, r.name, r.email, r.message, r.status, r.created_at, r.decided_at, r.invite_code,
           r.household_id, h.name, h.access_expires_at
      from public.access_requests r
      left join public.households h on h.id = r.household_id
     order by r.created_at desc;
end;
$$;

drop function public.approve_request(uuid);

/**
 * Approves a pending request. Access: a code bound to its email that creates a household lasting
 * the period (default 60 days); returns the code. Renewal: the household's expiry moves by the
 * period from max(now, current expiry), or to the chosen date, or away (no expiry); returns null.
 */
create function public.approve_request(p_id uuid, p_access_days integer default 60, p_access_until date default null)
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  request public.access_requests;
  new_code text;
  ends_at timestamptz;
begin
  perform public.assert_admin();
  select * into request from public.access_requests where id = p_id and status = 'pending' for update;
  if not found then
    raise exception 'request_not_pending' using errcode = 'P0001';
  end if;

  if request.type = 'renewal' then
    update public.households
       set access_expires_at = public.access_expiry_from(
             greatest(now(), coalesce(access_expires_at, now())), p_access_days, p_access_until)
     where id = request.household_id;
    update public.access_requests
       set status = 'approved', decided_at = now(), decided_by = auth.uid()
     where id = p_id;
    return null;
  end if;

  ends_at := public.access_expiry_from(now(), p_access_days, p_access_until);
  new_code := public.new_invite_code();
  insert into public.invite_codes (code, creates_household, email, access_days, access_until)
  values (new_code, true, request.email, case when p_access_until is null then p_access_days end,
          case when p_access_until is not null then ends_at end);
  update public.access_requests
     set status = 'approved', decided_at = now(), decided_by = auth.uid(), invite_code = new_code
   where id = p_id;
  return new_code;
end;
$$;

drop function public.create_invite(text, boolean);

/**
 * A code bound to an email. creates_household = true: the new household lasts the period (default
 * 60 days). false: the account starts without a household and later follows the one it joins.
 */
create function public.create_invite(
  p_email text,
  p_creates_household boolean,
  p_access_days integer default 60,
  p_access_until date default null
)
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  clean_email text := lower(trim(coalesce(p_email, '')));
  with_household boolean := coalesce(p_creates_household, true);
  ends_at timestamptz;
  new_code text;
begin
  perform public.assert_admin();
  if length(clean_email) > 254 or clean_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
    raise exception 'invalid_email' using errcode = 'P0001';
  end if;
  ends_at := public.access_expiry_from(now(), p_access_days, p_access_until);
  new_code := public.new_invite_code();
  insert into public.invite_codes (code, creates_household, email, access_days, access_until)
  values (
    new_code, with_household, clean_email,
    case when with_household and p_access_until is null then p_access_days end,
    case when with_household and p_access_until is not null then ends_at end
  );
  return new_code;
end;
$$;

/** Every household, newest first: members' emails, expiry and its status. */
create function public.list_households()
returns table (
  id uuid,
  name text,
  member_emails text[],
  created_at timestamptz,
  access_expires_at timestamptz,
  status text
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform public.assert_admin();
  return query
    select h.id,
           h.name,
           coalesce(array_agg(u.email::text order by m.created_at) filter (where u.email is not null), '{}'::text[]),
           h.created_at,
           h.access_expires_at,
           case
             when h.access_expires_at is null then 'unlimited'
             when h.access_expires_at <= now() then 'expired'
             when h.access_expires_at <= now() + interval '7 days' then 'expiring'
             else 'active'
           end
      from public.households h
      left join public.household_members m on m.household_id = h.id
      left join auth.users u on u.id = m.user_id
     group by h.id
     order by h.created_at desc;
end;
$$;

/**
 * Changes a household's access: p_access_days from max(now, current expiry), or until the end of
 * p_access_until, or, both null, no expiry. Returns the new expiry.
 */
create function public.extend_access(p_household_id uuid, p_access_days integer default null, p_access_until date default null)
returns timestamptz
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  result timestamptz;
begin
  perform public.assert_admin();
  update public.households
     set access_expires_at = public.access_expiry_from(
           greatest(now(), coalesce(access_expires_at, now())), p_access_days, p_access_until)
   where id = p_household_id
  returning access_expires_at into result;
  if not found then
    raise exception 'household_not_found' using errcode = 'P0001';
  end if;
  return result;
end;
$$;

-- Callable by signed-in users only; each one refuses non-admins itself.
revoke execute on function public.list_requests() from public, anon;
revoke execute on function public.approve_request(uuid, integer, date) from public, anon;
revoke execute on function public.create_invite(text, boolean, integer, date) from public, anon;
revoke execute on function public.list_households() from public, anon;
revoke execute on function public.extend_access(uuid, integer, date) from public, anon;
grant execute on function public.list_requests() to authenticated;
grant execute on function public.approve_request(uuid, integer, date) to authenticated;
grant execute on function public.create_invite(text, boolean, integer, date) to authenticated;
grant execute on function public.list_households() to authenticated;
grant execute on function public.extend_access(uuid, integer, date) to authenticated;
