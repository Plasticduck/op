-- Accounting Processes & Procedures (Finance, /app/accounting-processes): how-to pages for
-- the accounting team, one row per process, under Accounts Payable or Accounts Receivable.
--
-- The contents are kept here and not in the code: they name bank accounts, rents and
-- vendors, and the site's files can be read without signing in. Screenshots are kept as
-- base64 next to the process for the same reason, so one rule covers both.
--
-- Only the super admin and people they grant the page can read either table. Nothing in
-- the app writes.

create table if not exists public.accounting_processes (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references public.accounts(id) on delete cascade,
  area text not null check (area in ('payable', 'receivable')),
  slug text not null check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  title text not null,
  summary text not null default '',
  sort int not null default 0,
  -- The page, top to bottom, as blocks: see ProcessBlock in src/lib/queries/accountingProcesses.ts.
  body jsonb not null default '[]'::jsonb check (jsonb_typeof(body) = 'array'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (account_id, slug)
);

create table if not exists public.accounting_process_images (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references public.accounts(id) on delete cascade,
  process_id uuid not null references public.accounting_processes(id) on delete cascade,
  -- What a block's image points at.
  key text not null,
  alt text not null default '',
  mime text not null check (mime in ('image/webp', 'image/png', 'image/jpeg')),
  width int not null check (width > 0),
  height int not null check (height > 0),
  data text not null,
  created_at timestamptz not null default now(),
  unique (process_id, key)
);

alter table public.accounting_processes enable row level security;
alter table public.accounting_process_images enable row level security;

drop policy if exists accounting_processes_select on public.accounting_processes;
create policy accounting_processes_select on public.accounting_processes
  for select to authenticated
  using (
    account_id = (select public.auth_account_id())
    and ((select public.auth_is_super_admin()) or (select public.auth_page_granted('/app/accounting-processes')))
  );

drop policy if exists accounting_process_images_select on public.accounting_process_images;
create policy accounting_process_images_select on public.accounting_process_images
  for select to authenticated
  using (
    account_id = (select public.auth_account_id())
    and ((select public.auth_is_super_admin()) or (select public.auth_page_granted('/app/accounting-processes')))
  );
