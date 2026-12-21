-- Documents: folders only certain people can open (Kevan, 2026-12-21: "I want the default to be
-- that everyone can access this page ... add an option that allows users to create folders where
-- only certain users have access. Also, give the ability to share access with other users. A
-- folder only gets restricted if instructed to be restricted").
--
-- How it works:
--   Every folder is open to the whole company until someone restricts it.
--   A restricted folder opens only for the people on its list (doc_folder_members), each able to
--   view or to edit. Everything inside follows it, however deep; a folder restricted inside a
--   restricted one needs both.
--   Who can restrict an open folder: the person who made it, or an Admin. Once restricted, the
--   people on its list who can edit share it with others.
--   Admins get no pass: a restricted folder is closed to them too unless they're on the list.
--   The super admin can always open every folder, so none can be locked away for good. In a
--   company without the super admin, a folder nobody is left to edit opens to its Admins.
-- Only managers, technicians and Admins change anything, as before; an employee on a list views.

alter table public.doc_folders
  add column restricted boolean not null default false,
  -- When its list last changed, so two people editing it at once don't undo each other.
  add column access_at timestamptz not null default now();

-- Written only by doc_folder_share(); no policy, so it can't be read directly either.
create table public.doc_folder_members (
  folder_id uuid not null references public.doc_folders(id) on delete cascade,
  user_id uuid not null references public.users(id) on delete cascade,
  account_id uuid not null references public.accounts(id) on delete cascade,
  can_edit boolean not null default false,
  added_by uuid references public.users(id) on delete set null,
  added_at timestamptz not null default now(),
  primary key (folder_id, user_id)
);
create index doc_folder_members_user_idx on public.doc_folder_members (user_id);
alter table public.doc_folder_members enable row level security;

-- ------------------------------------------------------------------ who can open what
-- The folders the caller can open, from the top down, and what they can do in each. The rules
-- below and the page both read it. can_manage: may change who opens it.
create or replace function public.doc_folder_access()
returns table (id uuid, can_edit boolean, can_manage boolean)
language sql stable security definer set search_path = public as $$
  with recursive me as materialized (
    select u.id as uid, u.account_id as acct, u.role = 'owner' as is_admin,
      u.role in ('owner', 'manager', 'technician') as is_editor, public.auth_is_super_admin() as is_super,
      u.role = 'owner' and not exists (
        select 1 from public.users s where s.account_id = u.account_id and lower(s.email) = 'kevan@washlyfe.com') as rescues
    from public.users u where u.id = auth.uid()
  ),
  opens as materialized (
    select f.id, me.is_super or (me.rescues and not exists (
        select 1 from public.doc_folder_members e join public.users u on u.id = e.user_id
        where e.folder_id = f.id and e.can_edit and u.role in ('owner', 'manager', 'technician'))) as always
    from public.doc_folders f join me on me.acct = f.account_id
    where f.restricted
  ),
  own as materialized (
    select f.id, f.parent_id, f.restricted, f.created_by,
      not f.restricted or o.always or m.user_id is not null as can_read,
      me.is_editor and (not f.restricted or o.always or coalesce(m.can_edit, false)) as can_edit
    from public.doc_folders f
    join me on me.acct = f.account_id
    left join opens o on o.id = f.id
    left join public.doc_folder_members m on m.folder_id = f.id and m.user_id = me.uid
  ),
  walk as (
    select o.id, o.restricted, o.created_by, o.can_edit from own o where o.parent_id is null and o.can_read
    union all
    select o.id, o.restricted, o.created_by, w.can_edit and o.can_edit
    from own o join walk w on o.parent_id = w.id where o.can_read
  )
  select w.id, w.can_edit,
    w.can_edit and (w.restricted or me.is_super or me.is_admin or coalesce(w.created_by = me.uid, false))
  from walk w cross join me
$$;
revoke execute on function public.doc_folder_access() from public, anon;
grant execute on function public.doc_folder_access() to authenticated;

-- ------------------------------------------------------------------ RLS
-- A new row isn't in doc_folder_access() until its insert is done, so reading a folder asks
-- about its parent and, only once it's restricted, about itself.
drop policy doc_folders_read on public.doc_folders;
drop policy doc_folders_write on public.doc_folders;
create policy doc_folders_read on public.doc_folders for select to authenticated
  using (account_id = (select public.auth_account_id())
         and (parent_id is null or parent_id in (select a.id from public.doc_folder_access() a))
         and (not restricted or id in (select a.id from public.doc_folder_access() a))
         and (trashed_at is null or id in (select a.id from public.doc_folder_access() a where a.can_edit)));
create policy doc_folders_insert on public.doc_folders for insert to authenticated
  with check (account_id = (select public.auth_account_id())
              and (select public.auth_is_manager_plus())
              and (parent_id is null or parent_id in (select a.id from public.doc_folder_access() a where a.can_edit)));
create policy doc_folders_update on public.doc_folders for update to authenticated
  using (id in (select a.id from public.doc_folder_access() a where a.can_edit))
  with check (account_id = (select public.auth_account_id())
              and (select public.auth_is_manager_plus())
              and (parent_id is null or parent_id in (select a.id from public.doc_folder_access() a where a.can_edit)));
create policy doc_folders_delete on public.doc_folders for delete to authenticated
  using (id in (select a.id from public.doc_folder_access() a where a.can_edit));

drop policy doc_files_read on public.doc_files;
drop policy doc_files_write on public.doc_files;
create policy doc_files_read on public.doc_files for select to authenticated
  using (account_id = (select public.auth_account_id())
         and (folder_id is null or folder_id in (select a.id from public.doc_folder_access() a))
         and (trashed_at is null
              or ((select public.auth_is_manager_plus())
                  and (folder_id is null or folder_id in (select a.id from public.doc_folder_access() a where a.can_edit)))));
create policy doc_files_insert on public.doc_files for insert to authenticated
  with check (account_id = (select public.auth_account_id())
              and (select public.auth_is_manager_plus())
              and (folder_id is null or folder_id in (select a.id from public.doc_folder_access() a where a.can_edit)));
create policy doc_files_update on public.doc_files for update to authenticated
  using (account_id = (select public.auth_account_id())
         and (select public.auth_is_manager_plus())
         and (folder_id is null or folder_id in (select a.id from public.doc_folder_access() a where a.can_edit)))
  with check (account_id = (select public.auth_account_id())
              and (select public.auth_is_manager_plus())
              and (folder_id is null or folder_id in (select a.id from public.doc_folder_access() a where a.can_edit)));
create policy doc_files_delete on public.doc_files for delete to authenticated
  using (account_id = (select public.auth_account_id())
         and (select public.auth_is_manager_plus())
         and (folder_id is null or folder_id in (select a.id from public.doc_folder_access() a where a.can_edit)));

-- A version goes with its file: the subquery is held to doc_files' own rules. Versions are
-- never edited, so there is no update policy.
drop policy doc_file_versions_read on public.doc_file_versions;
drop policy doc_file_versions_write on public.doc_file_versions;
create policy doc_file_versions_read on public.doc_file_versions for select to authenticated
  using (account_id = (select public.auth_account_id())
         and exists (select 1 from public.doc_files f where f.id = file_id));
create policy doc_file_versions_insert on public.doc_file_versions for insert to authenticated
  with check (account_id = (select public.auth_account_id())
              and (select public.auth_is_manager_plus())
              and exists (select 1 from public.doc_files f where f.id = file_id
                          and (f.folder_id is null or f.folder_id in (select a.id from public.doc_folder_access() a where a.can_edit))));
create policy doc_file_versions_delete on public.doc_file_versions for delete to authenticated
  using (account_id = (select public.auth_account_id())
         and (select public.auth_is_manager_plus())
         and exists (select 1 from public.doc_files f where f.id = file_id
                     and (f.folder_id is null or f.folder_id in (select a.id from public.doc_folder_access() a where a.can_edit))));

-- ------------------------------------------------------------------ guards
-- A folder with a restricted one inside that the caller can't edit: moving or deleting it would
-- take that one along unseen.
create or replace function public.doc_folder_blocked(p_folder uuid) returns boolean
language sql stable security definer set search_path = public as $$
  with recursive under as (
    select f.id from public.doc_folders f where f.id = p_folder and f.account_id = public.auth_account_id()
    union all
    select c.id from public.doc_folders c join under u on c.parent_id = u.id
  )
  select exists (select 1 from under u where u.id not in (select a.id from public.doc_folder_access() a where a.can_edit))
$$;
revoke execute on function public.doc_folder_blocked(uuid) from public, anon;
grant execute on function public.doc_folder_blocked(uuid) to authenticated;

-- Only for people working in the app: doc_folder_share() and an account's own clean-up run as
-- the table owner and pass. Who made a folder is fixed too, since its creator may restrict it.
create or replace function public.doc_folders_guard() returns trigger
language plpgsql set search_path = public as $$
begin
  if current_user = 'authenticated' then
    if tg_op = 'INSERT' then
      if new.restricted then raise exception 'Restrict a folder with Manage access.' using errcode = '42501'; end if;
      if new.created_by <> auth.uid() then raise exception 'A folder is made under your own name.' using errcode = '42501'; end if;
    else
      if tg_op = 'UPDATE' and (new.restricted, new.access_at, new.created_by) is distinct from (old.restricted, old.access_at, old.created_by) then
        raise exception 'Restrict a folder with Manage access.' using errcode = '42501';
      end if;
      if (tg_op = 'DELETE'
          or (new.trashed_at is not null and old.trashed_at is null)
          or new.parent_id is distinct from old.parent_id)
         and public.doc_folder_blocked(old.id) then
        raise exception 'There''s a restricted folder inside that you can''t change, so this folder can''t be moved or deleted.' using errcode = 'P0001';
      end if;
    end if;
  end if;
  if tg_op = 'DELETE' then return old; end if;
  return new;
end $$;
create trigger doc_folders_guard before insert or update or delete on public.doc_folders
  for each row execute function public.doc_folders_guard();

-- A version can only point at its own file's stored copies: a path taken from another file would
-- open that file's contents to whoever can open this one. Restoring a version reuses its path.
create or replace function public.doc_file_versions_guard() returns trigger
language plpgsql set search_path = public as $$
begin
  if current_user = 'authenticated'
     and split_part(new.storage_path, '/', 1) || '/' || split_part(new.storage_path, '/', 2) <> new.account_id::text || '/' || new.file_id::text
     and not exists (select 1 from public.doc_file_versions v where v.file_id = new.file_id and v.storage_path = new.storage_path) then
    raise exception 'That stored file belongs to something else.' using errcode = '42501';
  end if;
  return new;
end $$;
create trigger doc_file_versions_guard before insert or update on public.doc_file_versions
  for each row execute function public.doc_file_versions_guard();

-- The page removes these from storage before it deletes a folder for good, so it has to be
-- turned away here, before anything is gone.
create or replace function public.doc_folder_objects(p_folder uuid) returns setof text
language plpgsql stable security invoker set search_path = public as $$
begin
  if public.doc_folder_blocked(p_folder) then
    raise exception 'There''s a restricted folder inside that you can''t change, so this folder can''t be moved or deleted.' using errcode = 'P0001';
  end if;
  return query
    with recursive tree as (
      select f.id from public.doc_folders f where f.id = p_folder
      union all
      select c.id from public.doc_folders c join tree t on c.parent_id = t.id
    )
    select distinct v.storage_path
    from public.doc_file_versions v
    join public.doc_files fl on fl.id = v.file_id
    where fl.folder_id in (select id from tree);
end $$;

-- ------------------------------------------------------------------ storage
-- What the caller can do with one stored copy: 'edit', 'read' or null. It follows the folder its
-- file is in. A copy no file has yet (an upload that didn't finish) is its uploader's.
create or replace function public.doc_object_access(p_name text, p_owner text) returns text
language sql stable security definer set search_path = public as $$
  select case
    when bool_or(x.can_edit) then 'edit'
    when count(*) > 0 then 'read'
    when p_owner = auth.uid()::text
      and split_part(p_name, '/', 1) = public.auth_account_id()::text
      and not exists (select 1 from public.doc_file_versions v where v.storage_path = p_name) then 'edit'
  end
  from (
    select case when f.folder_id is null then public.auth_is_manager_plus() else a.can_edit end as can_edit
    from public.doc_file_versions v
    join public.doc_files f on f.id = v.file_id
    left join public.doc_folder_access() a on a.id = f.folder_id
    where v.storage_path = p_name
      and v.account_id = public.auth_account_id()
      and (f.folder_id is null or a.id is not null)
      and (split_part(p_name, '/', 1) = public.auth_account_id()::text
           or exists (select 1 from public.locations l
                      where l.id::text = split_part(p_name, '/', 1) and l.account_id = public.auth_account_id()))
  ) x
$$;
revoke execute on function public.doc_object_access(text, text) from public, anon;
grant execute on function public.doc_object_access(text, text) to authenticated;

drop policy doc_library_read on storage.objects;
drop policy doc_library_delete on storage.objects;
create policy doc_library_read on storage.objects for select to authenticated using (
  bucket_id = 'documents' and public.doc_object_access(objects.name, objects.owner_id) is not null);
create policy doc_library_delete on storage.objects for delete to authenticated using (
  bucket_id = 'documents' and public.doc_object_access(objects.name, objects.owner_id) = 'edit');
drop function public.doc_carried_object(text);

-- 0007's per-site rules on this bucket were for the old page, and would still open a carried
-- file to everyone at its old site after it's moved into a restricted folder. The old copies
-- stay in storage; only the library's rules reach the bucket now.
drop policy if exists documents_read on storage.objects;
drop policy if exists documents_write on storage.objects;
drop policy if exists documents_modify on storage.objects;
drop policy if exists documents_delete on storage.objects;

-- ------------------------------------------------------------------ sharing
-- Who can open a folder, for its Manage access window. Someone who can change it gets the whole
-- company to pick from; anyone else who can open it sees who else can.
create or replace function public.doc_folder_people(p_folder uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  f public.doc_folders;
  manage boolean;
  outer_id uuid;
  outer_name text;
  people jsonb;
begin
  select a.can_manage into manage from public.doc_folder_access() a where a.id = p_folder;
  if not found then raise exception 'You don''t have access to that folder.' using errcode = '42501'; end if;
  select * into f from public.doc_folders where id = p_folder;

  -- The nearest restricted folder above, whose list this one follows.
  with recursive up as (
    select d.id, d.parent_id, d.name, d.restricted, 1 as step from public.doc_folders d where d.id = f.parent_id
    union all
    select d.id, d.parent_id, d.name, d.restricted, up.step + 1 from public.doc_folders d join up on d.id = up.parent_id
  )
  select up.id, up.name into outer_id, outer_name from up where up.restricted order by up.step limit 1;

  with recursive up as (
    select d.id, d.parent_id, d.restricted from public.doc_folders d where d.id = f.parent_id
    union all
    select d.id, d.parent_id, d.restricted from public.doc_folders d join up on d.id = up.parent_id
  ),
  everyone as (
    select u.id, u.name, u.email, u.role, u.role_category,
      lower(u.email) = 'kevan@washlyfe.com' as always,
      -- Can they get this far: on the list of every restricted folder above.
      not exists (select 1 from up where up.restricted and not exists (
        select 1 from public.doc_folder_members m where m.folder_id = up.id and m.user_id = u.id)) as reaches,
      -- Could they be given editing: not an employee, and not only viewing further up.
      u.role in ('owner', 'manager', 'technician') and not exists (select 1 from up where up.restricted and not exists (
        select 1 from public.doc_folder_members m where m.folder_id = up.id and m.user_id = u.id and m.can_edit)) as may_edit,
      m.user_id is not null as listed, m.can_edit
    from public.users u
    left join public.doc_folder_members m on m.folder_id = p_folder and m.user_id = u.id
    where u.account_id = f.account_id
  )
  select coalesce(jsonb_agg(jsonb_build_object(
      'user_id', e.id, 'name', e.name, 'email', case when manage then e.email end, 'role', e.role, 'role_category', e.role_category,
      'always', e.always, 'listed', e.listed, 'reaches', e.always or e.reaches,
      'can_edit', coalesce(e.can_edit, false), 'may_edit', e.always or e.may_edit)
      order by e.name, e.email), '[]'::jsonb)
    into people
  from everyone e
  where (e.always or e.reaches or e.listed) and (manage or e.always or (f.restricted and e.listed));

  return jsonb_build_object('folder_id', f.id, 'name', f.name, 'restricted', f.restricted, 'access_at', f.access_at,
    'can_manage', manage, 'inside', case when outer_id is not null then jsonb_build_object('id', outer_id, 'name', outer_name) end,
    'people', people);
end $$;
revoke execute on function public.doc_folder_people(uuid) from public, anon;
grant execute on function public.doc_folder_people(uuid) to authenticated;

-- Saves who can open a folder: everyone (p_restricted false), or the people in p_people
-- ([{user_id, can_edit}]). Whoever saves it stays on the list, able to edit. p_seen is the
-- access_at they were looking at.
create or replace function public.doc_folder_share(p_folder uuid, p_restricted boolean, p_people jsonb, p_seen timestamptz)
returns timestamptz
language plpgsql security definer set search_path = public as $$
declare
  me uuid := auth.uid();
  f public.doc_folders;
  stamp timestamptz := clock_timestamp();
begin
  select * into f from public.doc_folders where id = p_folder and account_id = public.auth_account_id() for update;
  if not found or not exists (select 1 from public.doc_folder_access() a where a.id = p_folder and a.can_manage) then
    raise exception 'You can''t change who opens this folder. Its creator, an Admin, or someone who can edit it can.' using errcode = '42501';
  end if;
  if f.trashed_at is not null then raise exception 'That folder is in the trash.' using errcode = 'P0001'; end if;
  if f.access_at is distinct from p_seen then
    raise exception 'Someone changed who can open this folder a moment ago. Close this and open it again.' using errcode = 'P0001';
  end if;

  if not p_restricted then
    delete from public.doc_folder_members where folder_id = f.id;
  else
    if exists (select 1 from jsonb_array_elements(coalesce(p_people, '[]'::jsonb)) p
               where not exists (select 1 from public.users u where u.id = (p ->> 'user_id')::uuid and u.account_id = f.account_id)) then
      raise exception 'One of those people isn''t in your company.' using errcode = '42501';
    end if;
    delete from public.doc_folder_members m
    where m.folder_id = f.id and m.user_id <> me
      and not exists (select 1 from jsonb_array_elements(coalesce(p_people, '[]'::jsonb)) p where (p ->> 'user_id')::uuid = m.user_id);
    insert into public.doc_folder_members as m (folder_id, user_id, account_id, can_edit, added_by)
    select f.id, x.user_id, f.account_id, x.can_edit, me
    from (
      select u.id as user_id,
        bool_or(coalesce((p ->> 'can_edit')::boolean, false)) and u.role in ('owner', 'manager', 'technician') as can_edit
      from jsonb_array_elements(coalesce(p_people, '[]'::jsonb)) p
      join public.users u on u.id = (p ->> 'user_id')::uuid
      where u.id <> me
      group by u.id, u.role
      union all
      select me, true
    ) x
    on conflict (folder_id, user_id) do update set can_edit = excluded.can_edit;
  end if;
  -- Also what tells the pages open on it to look again.
  update public.doc_folders set restricted = p_restricted, access_at = stamp where id = f.id;
  return stamp;
end $$;
revoke execute on function public.doc_folder_share(uuid, boolean, jsonb, timestamptz) from public, anon;
grant execute on function public.doc_folder_share(uuid, boolean, jsonb, timestamptz) to authenticated;
