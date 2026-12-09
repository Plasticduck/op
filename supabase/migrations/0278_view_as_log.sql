-- View as: the super admin (kevan@washlyfe.com) can open Operator signed in as
-- someone else in the account, read-only, to see exactly what they see. Each
-- start is logged here by the view-as edge function (service role); the
-- function refuses to hand out the sign-in link if this insert fails.
create table if not exists public.view_as_log (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references public.accounts(id) on delete cascade,
  actor_id uuid not null,
  actor_email text not null,
  target_id uuid not null,
  target_email text not null,
  target_name text,
  started_at timestamptz not null default now()
);

create index if not exists view_as_log_started_idx on public.view_as_log (started_at desc);

alter table public.view_as_log enable row level security;

-- Only the super admin can read it; nobody writes through the API.
drop policy if exists view_as_log_select on public.view_as_log;
create policy view_as_log_select on public.view_as_log
  for select using ((select public.auth_is_super_admin()));
