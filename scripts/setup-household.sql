do $$
declare
  household_name text := 'Nossa casa';
  member_email text := 'elrafapc@gmail.com';
  member_id uuid;
  target_household uuid;
begin
  select id into member_id from auth.users where lower(email) = lower(trim(member_email));
  if member_id is null then raise exception 'No auth user with email %', member_email; end if;

  select household_id into target_household
  from public.household_members
  where user_id = member_id
  limit 1;

  if target_household is null then
    insert into public.households (name) values (household_name)
    returning id into target_household;
  end if;

  insert into public.household_members (household_id, user_id)
  values (target_household, member_id)
  on conflict do nothing;

  raise notice 'Household % ready', target_household;
end $$;