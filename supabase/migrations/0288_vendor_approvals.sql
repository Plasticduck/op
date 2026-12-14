-- Vendor Approval Guide (Accounting Processes & Procedures): the list of who approves each
-- vendor's invoices, kept a row per vendor so it can be edited on the page, and the
-- regionals it means by "Regional". The rest of the guides stay read-only (0287).
--
-- Reading follows the page: the super admin and whoever they grant it to. Changing who
-- approves is kept tighter: the super admin, and Admins with the page.

create or replace function public.auth_can_edit_vendor_approvals()
returns boolean language sql stable security definer set search_path = public as $$
  select public.auth_is_super_admin()
      or (public.auth_role() = 'owner' and public.auth_page_granted('/app/accounting-processes'))
$$;

create table public.accounting_vendor_approvals (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null default public.auth_account_id() references public.accounts(id) on delete cascade,
  vendor text not null check (length(btrim(vendor)) between 1 and 120),
  -- [{ "for": "Safety", "names": ["..."] }]: "for" is what those people approve, empty
  -- when it's everything. No entries means nobody approves it (see the notes).
  approvers jsonb not null default '[]'::jsonb check (jsonb_typeof(approvers) = 'array'),
  notes text not null default '' check (length(notes) <= 500),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  updated_by uuid references public.users(id) on delete set null
);
create unique index accounting_vendor_approvals_vendor
  on public.accounting_vendor_approvals (account_id, lower(btrim(vendor)));

create table public.accounting_regionals (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null default public.auth_account_id() references public.accounts(id) on delete cascade,
  region text not null check (length(btrim(region)) between 1 and 60),
  name text not null check (length(btrim(name)) between 1 and 80),
  created_at timestamptz not null default now()
);
create unique index accounting_regionals_region
  on public.accounting_regionals (account_id, lower(btrim(region)));

-- Who last changed a vendor, taken from the login and not from what the page sends.
create or replace function public.accounting_vendor_approvals_stamp()
returns trigger language plpgsql set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    new.updated_at := now();
    new.updated_by := auth.uid();
  elsif (new.vendor, new.approvers, new.notes) is distinct from (old.vendor, old.approvers, old.notes) then
    new.updated_at := now();
    new.updated_by := auth.uid();
  end if;
  return new;
end $$;
create trigger accounting_vendor_approvals_stamp
  before insert or update on public.accounting_vendor_approvals
  for each row execute function public.accounting_vendor_approvals_stamp();

alter table public.accounting_vendor_approvals enable row level security;
alter table public.accounting_regionals enable row level security;

create policy accounting_vendor_approvals_select on public.accounting_vendor_approvals
  for select to authenticated
  using (
    account_id = (select public.auth_account_id())
    and ((select public.auth_is_super_admin()) or (select public.auth_page_granted('/app/accounting-processes')))
  );
create policy accounting_vendor_approvals_insert on public.accounting_vendor_approvals
  for insert to authenticated
  with check (account_id = (select public.auth_account_id()) and (select public.auth_can_edit_vendor_approvals()));
create policy accounting_vendor_approvals_update on public.accounting_vendor_approvals
  for update to authenticated
  using (account_id = (select public.auth_account_id()) and (select public.auth_can_edit_vendor_approvals()))
  with check (account_id = (select public.auth_account_id()) and (select public.auth_can_edit_vendor_approvals()));
create policy accounting_vendor_approvals_delete on public.accounting_vendor_approvals
  for delete to authenticated
  using (account_id = (select public.auth_account_id()) and (select public.auth_can_edit_vendor_approvals()));

create policy accounting_regionals_select on public.accounting_regionals
  for select to authenticated
  using (
    account_id = (select public.auth_account_id())
    and ((select public.auth_is_super_admin()) or (select public.auth_page_granted('/app/accounting-processes')))
  );
create policy accounting_regionals_insert on public.accounting_regionals
  for insert to authenticated
  with check (account_id = (select public.auth_account_id()) and (select public.auth_can_edit_vendor_approvals()));
create policy accounting_regionals_update on public.accounting_regionals
  for update to authenticated
  using (account_id = (select public.auth_account_id()) and (select public.auth_can_edit_vendor_approvals()))
  with check (account_id = (select public.auth_account_id()) and (select public.auth_can_edit_vendor_approvals()));
create policy accounting_regionals_delete on public.accounting_regionals
  for delete to authenticated
  using (account_id = (select public.auth_account_id()) and (select public.auth_can_edit_vendor_approvals()));
