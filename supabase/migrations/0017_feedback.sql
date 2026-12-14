-- T16h — Feedback channel (ADR-055).
--
-- feedback: a suggestion or a problem sent from the app, with the screen, the app version and the
-- browser it came from. It belongs to the user who sent it, not to a household: household_id only
-- says where they were (null without a household), so there is no is_member() and no
-- is_household_active() here, and a member of an expired household can still send.
--
-- Users insert their own rows and read their own, never change or delete them. Column grants keep
-- the rest out of their hands: they can only fill in what they wrote and where from (never the
-- author, the household, the date or the status), and can't read the admin's note. Admins work
-- through security-definer functions that check is_admin() first, like the rest of /admin (ADR-049).

create table public.feedback (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  household_id uuid references public.households (id) on delete set null,
  type text not null check (type in ('suggestion', 'bug')),
  message text not null check (char_length(message) between 1 and 2000 and message ~ '\S'),
  route text check (char_length(route) <= 200),
  app_version text check (char_length(app_version) <= 64),
  user_agent text check (char_length(user_agent) <= 512),
  viewport text check (char_length(viewport) <= 20),
  created_at timestamptz not null default now(),
  status text not null default 'new' check (status in ('new', 'in_review', 'resolved')),
  admin_note text check (char_length(admin_note) <= 2000)
);

create index feedback_by_user on public.feedback (user_id, created_at);
create index feedback_new on public.feedback (created_at) where status = 'new';

alter table public.feedback enable row level security;
revoke all on public.feedback from anon, authenticated;
grant insert (type, message, route, app_version, user_agent, viewport) on public.feedback to authenticated;
grant select (id, user_id, household_id, type, message, route, app_version, user_agent, viewport, created_at, status)
  on public.feedback to authenticated;

create policy "users send their own feedback" on public.feedback
  for insert to authenticated
  with check (user_id = (select auth.uid()));

create policy "users read their own feedback" on public.feedback
  for select to authenticated
  using (user_id = (select auth.uid()));

/**
 * Before a row goes in: fills in the author's household and refuses the 11th message of the day
 * (São Paulo). The lock makes two messages sent at once count one after the other.
 */
create function public.prepare_feedback()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  today timestamptz := date_trunc('day', now() at time zone 'America/Sao_Paulo') at time zone 'America/Sao_Paulo';
begin
  perform pg_advisory_xact_lock(hashtextextended('feedback:' || new.user_id::text, 0));
  if (select count(*) from public.feedback f where f.user_id = new.user_id and f.created_at >= today) >= 10 then
    raise exception 'feedback_limit' using errcode = 'P0001';
  end if;

  new.household_id := (
    select m.household_id
      from public.household_members m
      join public.households h on h.id = m.household_id
     where m.user_id = new.user_id
     order by h.created_at
     limit 1
  );
  return new;
end;
$$;

revoke execute on function public.prepare_feedback() from public, anon, authenticated;

create trigger feedback_prepare
  before insert on public.feedback
  for each row execute function public.prepare_feedback();

-- Admin functions --------------------------------------------------------------------------------

/** Every message, newest first. The email leaves the database already masked: "a***@example.com". */
create function public.list_feedback()
returns table (
  id uuid,
  type text,
  message text,
  status text,
  admin_note text,
  user_email text,
  household_name text,
  route text,
  app_version text,
  user_agent text,
  viewport text,
  created_at timestamptz
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform public.assert_admin();
  return query
    select f.id, f.type, f.message, f.status, f.admin_note,
           regexp_replace(u.email::text, '^(.).*(@[^@]*)$', '\1***\2'),
           h.name, f.route, f.app_version, f.user_agent, f.viewport, f.created_at
      from public.feedback f
      join auth.users u on u.id = f.user_id
      left join public.households h on h.id = f.household_id
     order by f.created_at desc, f.id;
end;
$$;

/** Sets the status and the note together; a blank note clears it. */
create function public.update_feedback(p_id uuid, p_status text, p_admin_note text default null)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  perform public.assert_admin();
  update public.feedback
     set status = p_status, admin_note = nullif(btrim(coalesce(p_admin_note, ''), E' \n\r\t'), '')
   where id = p_id;
  if not found then
    raise exception 'feedback_not_found' using errcode = 'P0001';
  end if;
end;
$$;

/** How many messages nobody has looked at yet, for the admin's "Pendências". */
create function public.count_new_feedback()
returns integer
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform public.assert_admin();
  return (select count(*)::integer from public.feedback where status = 'new');
end;
$$;

revoke execute on function public.list_feedback() from public, anon;
revoke execute on function public.update_feedback(uuid, text, text) from public, anon;
revoke execute on function public.count_new_feedback() from public, anon;
grant execute on function public.list_feedback() to authenticated;
grant execute on function public.update_feedback(uuid, text, text) to authenticated;
grant execute on function public.count_new_feedback() to authenticated;
