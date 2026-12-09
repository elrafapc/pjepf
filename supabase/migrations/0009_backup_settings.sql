-- T24a follow-up — in-app backup (ADR-034).
--
-- households.last_backup_at: when the household last saved a backup, from any source (Google Drive
-- or a download); the weekly prompt reads it.
-- households.drive_folder_id: the "PJ&PF – Backups" folder created in the user's Google Drive, so it
-- is created once. It is a folder id, not a secret; Google access tokens are never stored.
-- backup_member_emails(): the browser backup needs the id → email link of the members (restore
-- remaps them by email). auth.users is not readable by clients, so a security-definer function
-- returns it, for members of that household only.

alter table public.households
  add column last_backup_at timestamptz,
  add column drive_folder_id text;

create function public.backup_member_emails(target_household_id uuid)
returns table (user_id uuid, email text)
language sql
stable
security definer
set search_path = ''
as $$
  select m.user_id, u.email::text
  from public.household_members m
  join auth.users u on u.id = m.user_id
  where m.household_id = target_household_id
    and public.is_member(target_household_id);
$$;

revoke execute on function public.backup_member_emails(uuid) from public, anon;
grant execute on function public.backup_member_emails(uuid) to authenticated;
