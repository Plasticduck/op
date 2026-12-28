-- Store logins: the shared "MW 02" / mw02@ sign-ins, Managers with exactly one site
-- (every other Manager has 31 or more). They never see violations and see audits for
-- their own store only, photos and attachments included. Nobody else changes.

create or replace function public.auth_is_store_login() returns boolean
language sql stable security definer set search_path to 'public' as $$
  select exists (select 1 from users u where u.id = auth.uid()
    and u.account_id = '54f3e299-1f61-4ed2-9921-3d02160b72e6'
    and u.role = 'manager' and u.role_category is null and cardinality(u.location_ids) = 1)
$$;

-- The super admin has blocked this page for the caller (their own row, else their role's).
create or replace function public.auth_page_blocked(p_page text) returns boolean
language sql stable security definer set search_path to 'public' as $$
  select coalesce((
    select not pa.allowed from page_access pa
    join users u on u.id = auth.uid() and u.account_id = pa.account_id
    where pa.page = p_page and (pa.user_id = u.id or pa.perm_role = coalesce(u.role_category, u.role))
    order by (pa.user_id is not null) desc limit 1), false)
$$;

-- A new store login starts with Violations blocked. It's an ordinary page block, so it can be
-- lifted on the Team page; they would then see their own store's violations only.
create or replace function public.store_login_page_blocks() returns trigger
language plpgsql security definer set search_path to 'public' as $$
begin
  if new.account_id = '54f3e299-1f61-4ed2-9921-3d02160b72e6'
     and new.role = 'manager' and new.role_category is null and cardinality(new.location_ids) = 1 then
    insert into page_access (account_id, user_id, page, allowed)
    values (new.account_id, new.id, '/app/violations', false) on conflict do nothing;
  end if;
  return new;
end $$;
revoke all on function public.store_login_page_blocks() from public, anon, authenticated;
drop trigger if exists users_store_login_blocks on public.users;
create trigger users_store_login_blocks after insert on public.users
  for each row execute function public.store_login_page_blocks();

create policy site_audits_store_login on public.site_audits as restrictive for all to authenticated
  using (not (select auth_is_store_login()) or auth_has_location(location_id))
  with check (not (select auth_is_store_login()) or auth_has_location(location_id));

create policy site_violations_store_login on public.site_violations as restrictive for all to authenticated
  using (not (select auth_is_store_login())
         or (auth_has_location(location_id) and not (select auth_page_blocked('/app/violations'))))
  with check (not (select auth_is_store_login())
         or (auth_has_location(location_id) and not (select auth_page_blocked('/app/violations'))));

-- The checks inside run as the caller, so they only find audits and violations they may see.
create policy ops_attachments_store_login on public.ops_attachments as restrictive for select to authenticated
  using (not (select auth_is_store_login())
         or entity_type not in ('audit', 'violation')
         or (entity_type = 'audit' and exists (select 1 from site_audits a where a.id::text = entity_id::text))
         or (entity_type = 'violation' and exists (select 1 from site_violations v where v.id::text = entity_id::text)));

create policy "site audit photos store login" on storage.objects as restrictive for select to authenticated
  using (bucket_id <> 'site-audit-photos'
         or not (select public.auth_is_store_login())
         or owner_id = (select auth.uid())::text
         or exists (select 1 from public.site_audits_v2 a where a.id::text = (storage.foldername(name))[2])
         or exists (select 1 from public.site_audits a where strpos(to_jsonb(a)::text, (storage.foldername(name))[2]) > 0));

-- Anyone could change their own role or sites: users_update lets a person edit their own row
-- (name, phone, picture) and nothing limited the columns. Only an Admin may change what a login
-- can reach, and nobody moves a login to another account. Server jobs have no auth.uid().
create or replace function public.guard_user_access_change() returns trigger
language plpgsql security definer set search_path to 'public' as $$
begin
  if auth.uid() is null then return new; end if;
  if new.account_id is distinct from old.account_id or new.id is distinct from old.id then
    raise exception 'A login can''t be moved to another account.' using errcode = '42501';
  end if;
  if (new.role is distinct from old.role or new.role_category is distinct from old.role_category
      or new.location_ids is distinct from old.location_ids or new.email is distinct from old.email)
     and coalesce(auth_role(), '') <> 'owner' then
    raise exception 'Only an Admin can change a login''s role, sites or email.' using errcode = '42501';
  end if;
  return new;
end $$;
revoke all on function public.guard_user_access_change() from public, anon, authenticated;
drop trigger if exists guard_user_access_change on public.users;
create trigger guard_user_access_change before update on public.users
  for each row execute function public.guard_user_access_change();
