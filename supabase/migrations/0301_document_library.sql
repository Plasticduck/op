-- Documents works like Development (Kevan, 2026-12-21): one shared set of folders for the whole
-- company, versions of every file and a trash bin, instead of a flat list per site. The tables
-- mirror 0294's, kept apart from them because Development is private to five people and
-- Documents is open to everyone in the company.
--
-- Who: everyone in the company reads; Admins, managers and technicians change things
-- (auth_is_manager_plus(), as before). Nobody is told about uploads or deletions: no alert
-- function reads these tables, and none should be added without Kevan asking.
--
-- The old public.documents rows and their stored files are left as they were. Every site had
-- its own copy of the same files, so one of each is brought over, in a folder per category.

-- ------------------------------------------------------------------ tables
create table public.doc_folders (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references public.accounts(id) on delete cascade,
  parent_id uuid references public.doc_folders(id) on delete cascade,
  name text not null check (length(btrim(name)) between 1 and 200 and name !~ '[/\\]'),
  created_by uuid references public.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_by uuid references public.users(id) on delete set null,
  updated_at timestamptz not null default now(),
  -- Set on the folder that was deleted only; what is inside stays as it was.
  trashed_at timestamptz,
  trashed_by uuid references public.users(id) on delete set null,
  check (parent_id is distinct from id)
);
create unique index doc_folders_name_unq on public.doc_folders
  (account_id, coalesce(parent_id, '00000000-0000-0000-0000-000000000000'::uuid), lower(btrim(name)))
  where trashed_at is null;
create index doc_folders_parent_idx on public.doc_folders (account_id, parent_id);

create table public.doc_files (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references public.accounts(id) on delete cascade,
  folder_id uuid references public.doc_folders(id) on delete cascade,
  name text not null check (length(btrim(name)) between 1 and 255 and name !~ '[/\\]'),
  -- The current version, copied from doc_file_versions so a folder lists in one read.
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
create unique index doc_files_name_unq on public.doc_files
  (account_id, coalesce(folder_id, '00000000-0000-0000-0000-000000000000'::uuid), lower(btrim(name)))
  where trashed_at is null;
create index doc_files_folder_idx on public.doc_files (account_id, folder_id);
create index doc_files_updated_idx on public.doc_files (account_id, updated_at desc);

create table public.doc_file_versions (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references public.accounts(id) on delete cascade,
  file_id uuid not null references public.doc_files(id) on delete cascade,
  version integer not null check (version >= 1),
  storage_path text not null,
  size bigint not null default 0 check (size >= 0),
  mime text,
  source text not null default 'upload' check (source in ('upload', 'office', 'restore')),
  created_by uuid references public.users(id) on delete set null,
  created_at timestamptz not null default now(),
  unique (file_id, version)
);
-- doc_carried_object() below looks a stored file up by its path.
create index doc_file_versions_path_idx on public.doc_file_versions (storage_path);

create or replace function public.doc_folders_no_cycle() returns trigger
language plpgsql set search_path = public as $$
begin
  if new.parent_id is not null and exists (
    with recursive up as (
      select f.id, f.parent_id from public.doc_folders f where f.id = new.parent_id
      union all
      select f.id, f.parent_id from public.doc_folders f join up on f.id = up.parent_id
    )
    select 1 from up where up.id = new.id
  ) then
    raise exception 'A folder can''t go inside itself' using errcode = 'check_violation';
  end if;
  return new;
end $$;
create trigger doc_folders_no_cycle before insert or update of parent_id on public.doc_folders
  for each row execute function public.doc_folders_no_cycle();

-- Items stay in their own account. Each table's check sits in its own branch (see 0295).
create or replace function public.doc_same_account() returns trigger
language plpgsql set search_path = public as $$
begin
  if tg_table_name = 'doc_folders' then
    if new.parent_id is not null
       and not exists (select 1 from public.doc_folders p where p.id = new.parent_id and p.account_id = new.account_id) then
      raise exception 'Folder not found' using errcode = 'foreign_key_violation';
    end if;
  elsif tg_table_name = 'doc_files' then
    if new.folder_id is not null
       and not exists (select 1 from public.doc_folders p where p.id = new.folder_id and p.account_id = new.account_id) then
      raise exception 'Folder not found' using errcode = 'foreign_key_violation';
    end if;
  elsif tg_table_name = 'doc_file_versions' then
    if not exists (select 1 from public.doc_files f where f.id = new.file_id and f.account_id = new.account_id) then
      raise exception 'File not found' using errcode = 'foreign_key_violation';
    end if;
  end if;
  return new;
end $$;
create trigger doc_folders_same_account before insert or update on public.doc_folders
  for each row execute function public.doc_same_account();
create trigger doc_files_same_account before insert or update on public.doc_files
  for each row execute function public.doc_same_account();
create trigger doc_file_versions_same_account before insert or update on public.doc_file_versions
  for each row execute function public.doc_same_account();

-- Every stored object under a folder, so the page can remove them from storage before
-- deleting the folder for good.
create or replace function public.doc_folder_objects(p_folder uuid) returns setof text
language sql stable security invoker set search_path = public as $$
  with recursive tree as (
    select f.id from public.doc_folders f where f.id = p_folder
    union all
    select c.id from public.doc_folders c join tree t on c.parent_id = t.id
  )
  select distinct v.storage_path
  from public.doc_file_versions v
  join public.doc_files fl on fl.id = v.file_id
  where fl.folder_id in (select id from tree)
$$;
revoke execute on function public.doc_folder_objects(uuid) from public, anon;

-- ------------------------------------------------------------------ RLS
alter table public.doc_folders enable row level security;
alter table public.doc_files enable row level security;
alter table public.doc_file_versions enable row level security;

-- What's in the trash is for the people who can put it back. The page reads a folder it can't
-- see as gone, so files inside a trashed folder drop out for everyone else too.
create policy doc_folders_read on public.doc_folders for select to authenticated
  using (account_id = (select public.auth_account_id())
         and (trashed_at is null or (select public.auth_is_manager_plus())));
create policy doc_folders_write on public.doc_folders for all to authenticated
  using (account_id = (select public.auth_account_id()) and (select public.auth_is_manager_plus()))
  with check (account_id = (select public.auth_account_id()) and (select public.auth_is_manager_plus()));

create policy doc_files_read on public.doc_files for select to authenticated
  using (account_id = (select public.auth_account_id())
         and (trashed_at is null or (select public.auth_is_manager_plus())));
create policy doc_files_write on public.doc_files for all to authenticated
  using (account_id = (select public.auth_account_id()) and (select public.auth_is_manager_plus()))
  with check (account_id = (select public.auth_account_id()) and (select public.auth_is_manager_plus()));

create policy doc_file_versions_read on public.doc_file_versions for select to authenticated
  using (account_id = (select public.auth_account_id()));
create policy doc_file_versions_write on public.doc_file_versions for all to authenticated
  using (account_id = (select public.auth_account_id()) and (select public.auth_is_manager_plus()))
  with check (account_id = (select public.auth_account_id()) and (select public.auth_is_manager_plus()));

-- ------------------------------------------------------------------ storage
-- The same private `documents` bucket. New files go in <account_id>/<file_id>/<object id>; the
-- ones brought over stay at <location_id>/<name>, readable through their version row by
-- everyone in the company, whichever sites they have. 0007's per-site rules stay beside these.
-- The path is checked against the company's own sites too: a version row's path is whatever its
-- writer put there, so on its own it can't open a stored file. Definer, because a manager
-- only sees their own sites.
create or replace function public.doc_carried_object(p_name text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.doc_file_versions v
                 where v.storage_path = p_name and v.account_id = public.auth_account_id())
     and exists (select 1 from public.locations l
                 where l.id::text = split_part(p_name, '/', 1) and l.account_id = public.auth_account_id())
$$;
revoke execute on function public.doc_carried_object(text) from public, anon;
grant execute on function public.doc_carried_object(text) to authenticated;

create policy doc_library_read on storage.objects for select to authenticated using (
  bucket_id = 'documents'
  and ((storage.foldername(objects.name))[1] = (select public.auth_account_id())::text
       or public.doc_carried_object(objects.name)));
create policy doc_library_insert on storage.objects for insert to authenticated with check (
  bucket_id = 'documents'
  and (storage.foldername(objects.name))[1] = (select public.auth_account_id())::text
  and (select public.auth_is_manager_plus()));
create policy doc_library_delete on storage.objects for delete to authenticated using (
  bucket_id = 'documents'
  and (select public.auth_is_manager_plus())
  and ((storage.foldername(objects.name))[1] = (select public.auth_account_id())::text
       or public.doc_carried_object(objects.name)));

-- ------------------------------------------------------------------ realtime
do $$
begin
  begin
    alter publication supabase_realtime add table public.doc_folders;
  exception when duplicate_object then null;
  end;
  begin
    alter publication supabase_realtime add table public.doc_files;
  exception when duplicate_object then null;
  end;
end $$;

-- ------------------------------------------------------------------ what was there
do $$
begin
  -- One copy stands for every site's, so they have to be the same file.
  if exists (
    select 1
    from public.documents d
    join public.locations l on l.id = d.location_id
    join storage.objects o on o.bucket_id = 'documents' and o.name = d.file_url
    where not d.archived
    group by l.account_id, d.category, lower(btrim(d.name))
    having count(distinct o.metadata ->> 'eTag') > 1
  ) then
    raise exception 'Two sites have different files under one name. Nothing was changed.';
  end if;

  create temp table doc_carry on commit drop as
    select distinct on (l.account_id, d.category, lower(btrim(d.name)))
      gen_random_uuid() as id, l.account_id, btrim(d.name) as name, d.file_url as path,
      coalesce((o.metadata ->> 'size')::bigint, 0) as size, o.metadata ->> 'mimetype' as mime,
      d.uploaded_by, d.created_at,
      case d.category when 'sop' then 'SOPs' when 'sds' then 'SDS' when 'policy' then 'Policies'
        when 'hr' then 'Human Resources' else 'Other' end as folder
    from public.documents d
    join public.locations l on l.id = d.location_id
    join storage.objects o on o.bucket_id = 'documents' and o.name = d.file_url
    where not d.archived
    order by l.account_id, d.category, lower(btrim(d.name)), d.created_at, d.id;

  insert into public.doc_folders (account_id, name, created_by, created_at, updated_by, updated_at)
  select account_id, folder, (array_agg(uploaded_by order by created_at))[1], min(created_at),
    (array_agg(uploaded_by order by created_at))[1], min(created_at)
  from doc_carry group by account_id, folder;

  insert into public.doc_files (id, account_id, folder_id, name, storage_path, size, mime, created_by, created_at, updated_by, updated_at)
  select c.id, c.account_id, f.id, c.name, c.path, c.size, c.mime, c.uploaded_by, c.created_at, c.uploaded_by, c.created_at
  from doc_carry c
  join public.doc_folders f on f.account_id = c.account_id and f.parent_id is null and f.name = c.folder;

  insert into public.doc_file_versions (account_id, file_id, version, storage_path, size, mime, created_by, created_at)
  select account_id, id, 1, path, size, mime, uploaded_by, created_at from doc_carry;
end $$;
