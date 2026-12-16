-- Development delete alerts (Kevan, 2026-12-16: "I would like a text message and email to go
-- out when a file is removed as well"). dev-upload-alert announces a file or folder once it's
-- been in the trash past the page's Undo, and notes here which deletion it announced (the
-- trashed_at it saw), so the same deletion goes once and a later one goes again.
alter table public.dev_files add column if not exists trash_alerted_for timestamptz;
alter table public.dev_folders add column if not exists trash_alerted_for timestamptz;

-- Claims the ones still in the trash and not yet announced for this deletion; returns them.
create or replace function public.dev_claim_trash_alerts(p_account uuid, p_files uuid[], p_folders uuid[])
returns table (kind text, id uuid)
language sql security definer set search_path = public as $$
  with f as (
    update public.dev_files set trash_alerted_for = trashed_at
    where account_id = p_account and id = any(p_files) and trashed_at is not null
      and trash_alerted_for is distinct from trashed_at
    returning dev_files.id),
  d as (
    update public.dev_folders set trash_alerted_for = trashed_at
    where account_id = p_account and id = any(p_folders) and trashed_at is not null
      and trash_alerted_for is distinct from trashed_at
    returning dev_folders.id)
  select 'file'::text, f.id from f
  union all
  select 'folder'::text, d.id from d
$$;
revoke execute on function public.dev_claim_trash_alerts(uuid, uuid[], uuid[]) from public, anon, authenticated;
grant execute on function public.dev_claim_trash_alerts(uuid, uuid[], uuid[]) to service_role;
