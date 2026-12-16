-- Development (0294) fix, 2026-12-16: dev_same_account() checked every table's column in one
-- IF/ELSIF chain, and PL/pgSQL reads a record field even where the table test before it is
-- false, so a folder insert failed on new.folder_id ('record "new" has no field
-- "folder_id"'), and files and versions failed the same way on new.parent_id. Every write on
-- the page hit it. Each table's check now sits in its own branch and only reads its own columns.
create or replace function public.dev_same_account() returns trigger
language plpgsql set search_path = public as $$
begin
  if tg_table_name = 'dev_folders' then
    if new.parent_id is not null
       and not exists (select 1 from public.dev_folders p where p.id = new.parent_id and p.account_id = new.account_id) then
      raise exception 'Folder not found' using errcode = 'foreign_key_violation';
    end if;
  elsif tg_table_name = 'dev_files' then
    if new.folder_id is not null
       and not exists (select 1 from public.dev_folders p where p.id = new.folder_id and p.account_id = new.account_id) then
      raise exception 'Folder not found' using errcode = 'foreign_key_violation';
    end if;
  elsif tg_table_name = 'dev_file_versions' then
    if not exists (select 1 from public.dev_files f where f.id = new.file_id and f.account_id = new.account_id) then
      raise exception 'File not found' using errcode = 'foreign_key_violation';
    end if;
  end if;
  return new;
end $$;
