-- One-time repair for the two verified test identities only. Run as project admin.
do $$
declare
  parent_uuid constant uuid := '243352ef-59cd-4779-99ad-01b2263b7aba';
  child_uuid constant uuid := '8894fcc6-44b3-4f98-be74-dcb0d1f9bf07';
begin
  if not exists (
    select 1 from auth.users u join public.profiles p on p.id = u.id
    where u.id = parent_uuid and u.email = 'fq9248331f@example.com' and p.role = 'parent'
  ) or not exists (
    select 1 from auth.users where id = child_uuid and email = 'nova92483@kids.familyquest.app'
  ) then
    raise exception 'Test accounts do not match. No changes made.';
  end if;

  insert into public.profiles (id, role, parent_id, username, display_name, avatar, stars)
  values (child_uuid, 'kid', parent_uuid, 'nova92483', 'Nova Test', '🦊', 0)
  on conflict (id) do nothing;

  if not exists (
    select 1 from public.profiles where id = child_uuid and role = 'kid'
      and parent_id = parent_uuid and username = 'nova92483'
  ) then
    raise exception 'Existing profile differs. Inspect it before making changes.';
  end if;
end $$;
