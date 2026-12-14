-- Utility Accruals (Finance > Utility Accruals, /app/utility-accruals): the monthly
-- report, which arrives by email at mwinvoices@washlyfe.com. poll-invoices-mailbox reads
-- that inbox for Invoice Approval and sends the emails with the report's subject here
-- instead. One row per file, with the original kept in the private utility-reports bucket.
--
-- Only the super admin and people they grant the page can read either one. Nothing in the
-- app writes: rows and files come from the mailbox reader (service role).

create table if not exists public.utility_reports (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references public.accounts(id) on delete cascade,
  received_at timestamptz not null default now(),
  sender_name text not null default '',
  sender_email text not null default '',
  subject text not null default '',
  message_id text not null,
  -- Empty, with no path, when the email arrived without a file that can be read.
  file_name text not null default '',
  file_path text,
  content_type text,
  file_size int,
  created_at timestamptz not null default now(),
  -- Reading the same email twice doesn't file it twice.
  unique (account_id, message_id, file_name)
);
create index if not exists utility_reports_received on public.utility_reports (account_id, received_at desc);

alter table public.utility_reports enable row level security;

drop policy if exists utility_reports_select on public.utility_reports;
create policy utility_reports_select on public.utility_reports
  for select to authenticated
  using (
    account_id = (select public.auth_account_id())
    and ((select public.auth_is_super_admin()) or (select public.auth_page_granted('/app/utility-accruals')))
  );

insert into storage.buckets (id, name, public, file_size_limit)
values ('utility-reports', 'utility-reports', false, 26214400)
on conflict (id) do nothing;

drop policy if exists utility_reports_files_read on storage.objects;
create policy utility_reports_files_read on storage.objects for select to authenticated using (
  bucket_id = 'utility-reports'
  and (storage.foldername(name))[1] = (select public.auth_account_id())::text
  and ((select public.auth_is_super_admin()) or (select public.auth_page_granted('/app/utility-accruals')))
);
