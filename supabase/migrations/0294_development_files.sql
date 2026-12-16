-- Development (Operations - Admin, 2026-12-16): a shared file directory that works like
-- OneDrive. Folders inside folders, every file's versions kept, a trash bin. Kevan: "This page
-- will only be available to" ssspore@, kellyspiller@, arodriguez@, kspiller@ and kevan@, and
-- each of them can add, edit, move and delete. src/features/development/access.ts holds the
-- same list for the route and the menu; change both together. A super admin grant on
-- /app/development opens it for someone else, and a block shuts it for one of the five.

-- ------------------------------------------------------------------ access
create or replace function public.dev_reader() returns boolean
language sql stable security definer set search_path = public as $$
  select public.auth_is_super_admin() or coalesce(
    (select pa.allowed from public.page_access pa
     where pa.account_id = public.auth_account_id()
       and pa.page = '/app/development'
       and (pa.user_id = auth.uid() or pa.perm_role = public.auth_perm_role())
     order by (pa.user_id is not null) desc
     limit 1),
    exists (
      select 1 from public.users u
      where u.id = auth.uid()
        and lower(u.email) in (
          'kevan@washlyfe.com',
          'ssspore@mighty-wash.com',
          'kellyspiller@mighty-wash.com',
          'arodriguez@mighty-wash.com',
          'kspiller@mighty-wash.com')))
$$;
revoke execute on function public.dev_reader() from public, anon;

-- ------------------------------------------------------------------ tables
-- A name can't hold a slash (it would read as a path) and is unique among the live items
-- in its folder, case aside, as in Windows. Trashed items keep their names; restoring one
-- whose name has been taken since is renamed by the page.
create table public.dev_folders (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references public.accounts(id) on delete cascade,
  parent_id uuid references public.dev_folders(id) on delete cascade,
  name text not null check (length(btrim(name)) between 1 and 200 and name !~ '[/\\]'),
  created_by uuid references public.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_by uuid references public.users(id) on delete set null,
  updated_at timestamptz not null default now(),
  -- Set on the folder that was deleted only; what is inside stays as it was, so a restore
  -- brings back the whole folder and anything deleted inside it before stays in the trash.
  trashed_at timestamptz,
  trashed_by uuid references public.users(id) on delete set null,
  check (parent_id is distinct from id)
);
create unique index dev_folders_name_unq on public.dev_folders
  (account_id, coalesce(parent_id, '00000000-0000-0000-0000-000000000000'::uuid), lower(btrim(name)))
  where trashed_at is null;
create index dev_folders_parent_idx on public.dev_folders (account_id, parent_id);

create table public.dev_files (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references public.accounts(id) on delete cascade,
  folder_id uuid references public.dev_folders(id) on delete cascade,
  name text not null check (length(btrim(name)) between 1 and 255 and name !~ '[/\\]'),
  -- The current version, copied from dev_file_versions so a folder lists in one read.
  version integer not null default 1 check (version >= 1),
  storage_path text not null,
  size bigint not null default 0 check (size >= 0),
  mime text,
  created_by uuid references public.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_by uuid references public.users(id) on delete set null,
  updated_at timestamptz not null default now(),
  trashed_at timestamptz,
  trashed_by uuid references public.users(id) on delete set null
);
create unique index dev_files_name_unq on public.dev_files
  (account_id, coalesce(folder_id, '00000000-0000-0000-0000-000000000000'::uuid), lower(btrim(name)))
  where trashed_at is null;
create index dev_files_folder_idx on public.dev_files (account_id, folder_id);
create index dev_files_updated_idx on public.dev_files (account_id, updated_at desc);

-- Every version a file has had. Restoring an old one adds a new version that points at the
-- same stored object, so nothing is copied and the history reads in order.
create table public.dev_file_versions (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references public.accounts(id) on delete cascade,
  file_id uuid not null references public.dev_files(id) on delete cascade,
  version integer not null check (version >= 1),
  storage_path text not null,
  size bigint not null default 0 check (size >= 0),
  mime text,
  -- upload: added on the page. office: saved from Word, Excel or PowerPoint. restore: an
  -- older version brought back.
  source text not null default 'upload' check (source in ('upload', 'office', 'restore')),
  created_by uuid references public.users(id) on delete set null,
  created_at timestamptz not null default now(),
  unique (file_id, version)
);
create index dev_file_versions_file_idx on public.dev_file_versions (file_id, version desc);

-- A folder can't be moved inside itself or anything under it.
create or replace function public.dev_folders_no_cycle() returns trigger
language plpgsql set search_path = public as $$
begin
  if new.parent_id is not null and exists (
    with recursive up as (
      select f.id, f.parent_id from public.dev_folders f where f.id = new.parent_id
      union all
      select f.id, f.parent_id from public.dev_folders f join up on f.id = up.parent_id
    )
    select 1 from up where up.id = new.id
  ) then
    raise exception 'A folder can''t go inside itself' using errcode = 'check_violation';
  end if;
  return new;
end $$;
create trigger dev_folders_no_cycle before insert or update of parent_id on public.dev_folders
  for each row execute function public.dev_folders_no_cycle();

-- Items stay in their own account: a folder's parent, a file's folder and a version's file.
create or replace function public.dev_same_account() returns trigger
language plpgsql set search_path = public as $$
begin
  if tg_table_name = 'dev_folders' and new.parent_id is not null
     and not exists (select 1 from public.dev_folders p where p.id = new.parent_id and p.account_id = new.account_id) then
    raise exception 'Folder not found' using errcode = 'foreign_key_violation';
  elsif tg_table_name = 'dev_files' and new.folder_id is not null
     and not exists (select 1 from public.dev_folders p where p.id = new.folder_id and p.account_id = new.account_id) then
    raise exception 'Folder not found' using errcode = 'foreign_key_violation';
  elsif tg_table_name = 'dev_file_versions'
     and not exists (select 1 from public.dev_files f where f.id = new.file_id and f.account_id = new.account_id) then
    raise exception 'File not found' using errcode = 'foreign_key_violation';
  end if;
  return new;
end $$;
create trigger dev_folders_same_account before insert or update on public.dev_folders
  for each row execute function public.dev_same_account();
create trigger dev_files_same_account before insert or update on public.dev_files
  for each row execute function public.dev_same_account();
create trigger dev_file_versions_same_account before insert or update on public.dev_file_versions
  for each row execute function public.dev_same_account();

-- Every stored object under a folder (all its files' versions, at any depth), so the page
-- can remove them from storage before deleting the folder for good.
create or replace function public.dev_folder_objects(p_folder uuid) returns setof text
language sql stable security invoker set search_path = public as $$
  with recursive tree as (
    select f.id from public.dev_folders f where f.id = p_folder
    union all
    select c.id from public.dev_folders c join tree t on c.parent_id = t.id
  )
  select distinct v.storage_path
  from public.dev_file_versions v
  join public.dev_files fl on fl.id = v.file_id
  where fl.folder_id in (select id from tree)
$$;
revoke execute on function public.dev_folder_objects(uuid) from public, anon;

-- ------------------------------------------------------------------ RLS
alter table public.dev_folders enable row level security;
alter table public.dev_files enable row level security;
alter table public.dev_file_versions enable row level security;

create policy dev_folders_rw on public.dev_folders for all to authenticated
  using (account_id = (select public.auth_account_id()) and (select public.dev_reader()))
  with check (account_id = (select public.auth_account_id()) and (select public.dev_reader()));
create policy dev_files_rw on public.dev_files for all to authenticated
  using (account_id = (select public.auth_account_id()) and (select public.dev_reader()))
  with check (account_id = (select public.auth_account_id()) and (select public.dev_reader()));
create policy dev_file_versions_rw on public.dev_file_versions for all to authenticated
  using (account_id = (select public.auth_account_id()) and (select public.dev_reader()))
  with check (account_id = (select public.auth_account_id()) and (select public.dev_reader()));

-- ------------------------------------------------------------------ storage
-- <account_id>/<file_id>/<object id>. Names live in the tables, so renaming and moving never
-- touch storage. No size limit of the bucket's own: the project's upload limit applies.
insert into storage.buckets (id, name, public)
values ('development', 'development', false)
on conflict (id) do nothing;

create policy development_read on storage.objects for select to authenticated using (
  bucket_id = 'development'
  and (storage.foldername(name))[1] = (select public.auth_account_id())::text
  and (select public.dev_reader()));
create policy development_insert on storage.objects for insert to authenticated with check (
  bucket_id = 'development'
  and (storage.foldername(name))[1] = (select public.auth_account_id())::text
  and (select public.dev_reader()));
create policy development_delete on storage.objects for delete to authenticated using (
  bucket_id = 'development'
  and (storage.foldername(name))[1] = (select public.auth_account_id())::text
  and (select public.dev_reader()));

-- ------------------------------------------------------------------ realtime
-- Each open page refreshes when someone else adds, moves or deletes something.
do $$
begin
  begin
    alter publication supabase_realtime add table public.dev_folders;
  exception when duplicate_object then null;
  end;
  begin
    alter publication supabase_realtime add table public.dev_files;
  exception when duplicate_object then null;
  end;
end $$;
