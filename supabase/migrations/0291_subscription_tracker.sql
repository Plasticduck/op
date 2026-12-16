-- IT > Subscriptions (Kevan, 2026-12-16): every service Mighty Wash IT pays for on a
-- schedule (cameras, alarm monitoring, internet, phones, POS support, software, domains)
-- with what it costs, when it started, when it ends or renews, how much notice it takes to
-- cancel, who owns it, the vendor's contacts, files and an activity log.
--
-- Emails: each subscription carries its own alert schedule (alerts jsonb: N days before a
-- date, or on a set date, at a set time) and its own people (watcher_ids, watcher_emails).
-- subs-alerts (cron every 15 minutes) sends what has come due and keeps every send in
-- subs_alert_sends, so an alert goes once per date per person even if a run repeats.
--
-- Found in Gmail: subs-gmail-scan reads one person's mailbox once, with their consent,
-- for receipts and renewal notices, and keeps only what it worked out (vendor, amount,
-- dates) in subs_found, visible to that person alone. No mail token is kept.
--
-- Access: the super admin and anyone they grant /app/subscriptions (page_access).

-- ------------------------------------------------------------------ access
create or replace function public.subs_reader() returns boolean
language sql stable security definer set search_path = public as $$
  select public.auth_is_super_admin() or public.auth_page_granted('/app/subscriptions')
$$;
revoke execute on function public.subs_reader() from public, anon;

-- The same for a given user, for the edge functions (service role).
create or replace function public.subs_reader_for(p_user uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select lower(u.email) = 'kevan@washlyfe.com' from public.users u where u.id = p_user), false)
    or public.page_granted_for(p_user, '/app/subscriptions')
$$;
revoke execute on function public.subs_reader_for(uuid) from public, anon, authenticated;
grant execute on function public.subs_reader_for(uuid) to service_role;

-- ------------------------------------------------------------------ tables
create table public.subs_categories (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references public.accounts(id) on delete cascade,
  name text not null check (length(btrim(name)) between 1 and 60),
  color text not null default 'slate' check (color ~ '^[a-z]{3,12}$'),
  icon text not null default 'tag' check (icon ~ '^[a-z0-9-]{2,30}$'),
  sort integer not null default 0,
  archived boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index subs_categories_name_unq on public.subs_categories (account_id, lower(btrim(name))) where not archived;

-- One alert: {id, anchor, days_before, send_on, time, note, enabled}. anchor is which date
-- it counts back from (see subs-alerts/schedule.ts): key | renewal | end | cancel_by |
-- trial_end, or 'date' for a set day (send_on). time is HH:MM in the account's time zone.
create or replace function public.subs_alerts_valid(a jsonb) returns boolean
language sql immutable set search_path = public as $$
  select jsonb_typeof(a) = 'array' and jsonb_array_length(a) <= 20 and not exists (
    select 1 from jsonb_array_elements(a) e
    where jsonb_typeof(e) <> 'object'
       or coalesce(e->>'id', '') !~ '^[A-Za-z0-9-]{6,40}$'
       or coalesce(e->>'anchor', '') not in ('key', 'renewal', 'end', 'cancel_by', 'trial_end', 'date')
       or coalesce(e->>'time', '') !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'
       -- CASE, because OR doesn't promise to check the pattern before the cast.
       or (e->>'anchor' <> 'date' and case when coalesce(e->>'days_before', '') ~ '^[0-9]{1,3}$'
                                           then (e->>'days_before')::int > 730 else true end)
       or (e->>'anchor' = 'date' and coalesce(e->>'send_on', '') !~ '^\d{4}-\d{2}-\d{2}$')
       or length(coalesce(e->>'note', '')) > 1000
       or (e ? 'enabled' and jsonb_typeof(e->'enabled') <> 'boolean')
  )
$$;

create table public.subs_services (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references public.accounts(id) on delete cascade,
  name text not null check (length(btrim(name)) between 1 and 160),
  vendor text,
  vendor_website text,
  -- The vendor's email domain (e.g. spot.ai), so Find in Gmail knows it's already here.
  vendor_domain text check (vendor_domain is null or vendor_domain ~ '^[a-z0-9.-]+\.[a-z]{2,}$'),
  category_id uuid references public.subs_categories(id) on delete set null,
  status text not null default 'active' check (status in ('active', 'trial', 'pending', 'cancelled', 'expired')),
  description text check (length(description) <= 4000),
  plan text,
  quantity integer check (quantity > 0),
  unit_label text,                -- seats, cameras, lines, sites ...
  cost numeric(12, 2) check (cost >= 0),          -- per billing cycle, all units
  billing_cycle text not null default 'monthly'
    check (billing_cycle in ('monthly', 'quarterly', 'semiannual', 'annual', 'biennial', 'triennial', 'custom', 'one_time', 'usage')),
  cycle_months integer check (cycle_months between 1 and 120),  -- billing_cycle 'custom'
  -- How it's paid, e.g. "Amex ending 1004" or "ACH invoice". Never a whole card number.
  payment_method text check (payment_method is null or payment_method !~ '[0-9]{9,}'),
  gl_code text,
  account_number text,
  contract_number text,
  login_url text,
  login_username text,            -- never a password; those belong in the password manager
  owner_id uuid references public.users(id) on delete set null,
  owner_name text,
  start_date date,
  end_date date,                  -- the end of the contract term
  -- The contract's length, so a term that renews by itself can move to the next one.
  term_months integer check (term_months between 1 and 120),
  renewal_date date,              -- the next renewal or bill date
  trial_end_date date,
  auto_renew boolean not null default true,
  cancel_notice_days integer check (cancel_notice_days between 0 and 730),
  all_sites boolean not null default false,
  location_ids uuid[] not null default '{}',
  support_phone text,
  support_email text,
  support_url text,
  rep_name text,
  rep_email text,
  rep_phone text,
  notes text check (length(notes) <= 8000),
  -- Who gets this subscription's alerts: logins in the account, and other addresses.
  watcher_ids uuid[] not null default '{}',
  watcher_emails text[] not null default '{}' check (cardinality(watcher_emails) <= 20),
  alerts jsonb not null default '[]'::jsonb check (public.subs_alerts_valid(alerts)),
  alerts_paused boolean not null default false,
  source text not null default 'manual' check (source in ('manual', 'receipt', 'gmail', 'import')),
  cancelled_on date,
  created_by uuid references public.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (end_date is null or start_date is null or end_date >= start_date),
  check (billing_cycle <> 'custom' or cycle_months is not null)
);
create index subs_services_account_idx on public.subs_services (account_id, status);

create table public.subs_files (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references public.accounts(id) on delete cascade,
  service_id uuid not null references public.subs_services(id) on delete cascade,
  kind text not null default 'other' check (kind in ('contract', 'invoice', 'receipt', 'quote', 'renewal_notice', 'other')),
  name text not null,
  path text not null unique,
  size bigint,
  mime text,
  uploaded_by uuid references public.users(id) on delete set null,
  uploaded_by_name text,
  created_at timestamptz not null default now()
);
create index subs_files_service_idx on public.subs_files (service_id);

-- The activity log: field changes (triggers), notes (the app), alerts sent and automatic
-- renewals (subs-alerts). Never edited; goes with its subscription.
create table public.subs_events (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references public.accounts(id) on delete cascade,
  service_id uuid not null references public.subs_services(id) on delete cascade,
  at timestamptz not null default now(),
  actor_id uuid references public.users(id) on delete set null,
  actor_name text,
  kind text not null,
  text text,
  data jsonb not null default '{}'::jsonb
);
create index subs_events_service_idx on public.subs_events (service_id, at);

create table public.subs_settings (
  account_id uuid primary key references public.accounts(id) on delete cascade,
  timezone text not null default 'America/Chicago',
  -- Added to a new subscription: [{anchor, days_before}].
  default_alerts jsonb not null default
    '[{"anchor":"key","days_before":30},{"anchor":"key","days_before":14},{"anchor":"key","days_before":7},{"anchor":"key","days_before":1}]'::jsonb
    check (jsonb_typeof(default_alerts) = 'array' and jsonb_array_length(default_alerts) <= 10),
  default_send_time time not null default '08:00',
  -- A weekly overview of what's coming up, to these people, on this weekday (0 = Sunday).
  digest_user_ids uuid[] not null default '{}',
  digest_weekday integer not null default 1 check (digest_weekday between 0 and 6),
  alerts_enabled boolean not null default true,
  updated_at timestamptz not null default now(),
  updated_by uuid references public.users(id) on delete set null
);

-- Every email subs-alerts sent (or tried to). The unique index is what makes an alert go
-- once per date per person; a failed send is marked ok = false, which frees it to retry.
create table public.subs_alert_sends (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references public.accounts(id) on delete cascade,
  service_id uuid references public.subs_services(id) on delete cascade,
  kind text not null default 'alert' check (kind in ('alert', 'digest', 'test')),
  alert_key text,
  anchor_date date,
  recipient text not null,
  sent_at timestamptz not null default now(),
  ok boolean not null default true,
  error text
);
create unique index subs_alert_sends_once on public.subs_alert_sends (service_id, alert_key, anchor_date, lower(recipient))
  where kind = 'alert' and ok;
create unique index subs_digest_once on public.subs_alert_sends (account_id, anchor_date, lower(recipient))
  where kind = 'digest' and ok;
create index subs_alert_sends_service_idx on public.subs_alert_sends (service_id, sent_at desc);

-- Find in Gmail: one row per scan, and one per sender found (per person who scanned).
create table public.subs_scan_runs (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references public.accounts(id) on delete cascade,
  user_id uuid not null references public.users(id) on delete cascade,
  google_email text,
  status text not null default 'running' check (status in ('running', 'done', 'failed')),
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  messages integer not null default 0,
  senders integer not null default 0,
  found integer not null default 0,
  note text
);
create index subs_scan_runs_user_idx on public.subs_scan_runs (user_id, started_at desc);

create table public.subs_found (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references public.accounts(id) on delete cascade,
  found_by uuid not null references public.users(id) on delete cascade,
  run_id uuid references public.subs_scan_runs(id) on delete set null,
  group_key text not null,          -- the sender's domain, or platform + name (Stripe, QuickBooks ...)
  sender text,
  sender_name text,
  subject text,
  last_seen date,
  message_count integer not null default 0,
  gmail_ids text[] not null default '{}',
  google_email text,
  data jsonb not null default '{}'::jsonb,   -- what was worked out: see _shared/subs_extract.ts
  is_subscription boolean not null default true,
  confidence text,
  status text not null default 'new' check (status in ('new', 'added', 'dismissed')),
  service_id uuid references public.subs_services(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (account_id, found_by, group_key)
);

-- ------------------------------------------------------------------ triggers
create or replace function public.subs_actor() returns table (id uuid, name text)
language sql stable security definer set search_path = public as $$
  select u.id, u.name from public.users u where u.id = auth.uid()
$$;

create or replace function public.subs_categories_before() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  new.name := btrim(new.name);
  new.updated_at := now();
  if tg_op = 'UPDATE' then
    new.account_id := old.account_id;
    new.created_at := old.created_at;
  end if;
  return new;
end $$;
create trigger subs_categories_before before insert or update on public.subs_categories
  for each row execute function public.subs_categories_before();

create or replace function public.subs_services_before() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  new.name := btrim(new.name);
  new.vendor_domain := nullif(lower(btrim(coalesce(new.vendor_domain, ''))), '');
  new.updated_at := now();
  if tg_op = 'INSERT' then
    new.created_by := coalesce(auth.uid(), new.created_by);
    new.created_at := now();
  else
    new.account_id := old.account_id;
    new.created_by := old.created_by;
    new.created_at := old.created_at;
    new.source := old.source;
  end if;
  if new.billing_cycle <> 'custom' then new.cycle_months := null; end if;
  -- Categories, sites and people are kept to this account: alerts are emailed to people.
  if new.category_id is not null and not exists (
    select 1 from public.subs_categories c where c.id = new.category_id and c.account_id = new.account_id) then
    new.category_id := null;
  end if;
  if new.owner_id is not null and not exists (
    select 1 from public.users u where u.id = new.owner_id and u.account_id = new.account_id) then
    new.owner_id := null;
  end if;
  if new.owner_id is not null and (tg_op = 'INSERT' or new.owner_id is distinct from old.owner_id) then
    new.owner_name := (select u.name from public.users u where u.id = new.owner_id);
  end if;
  new.location_ids := array(
    select distinct l.id from public.locations l
    where l.id = any(coalesce(new.location_ids, '{}')) and l.account_id = new.account_id order by l.id);
  new.watcher_ids := array(
    select distinct u.id from public.users u
    where u.id = any(coalesce(new.watcher_ids, '{}')) and u.account_id = new.account_id order by u.id);
  new.watcher_emails := array(
    select distinct lower(btrim(e)) from unnest(coalesce(new.watcher_emails, '{}')) e
    where btrim(e) ~* '^[^@\s]+@[^@\s]+\.[a-z]{2,}$' order by 1);
  if new.status = 'cancelled' and new.cancelled_on is null then
    new.cancelled_on := (now() at time zone 'America/Chicago')::date;
  elsif new.status <> 'cancelled' then
    new.cancelled_on := null;
  end if;
  return new;
end $$;
create trigger subs_services_before before insert or update on public.subs_services
  for each row execute function public.subs_services_before();

create or replace function public.subs_services_log() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  a record;
  tracked constant text[] := array[
    'name', 'vendor', 'vendor_website', 'vendor_domain', 'category_id', 'status', 'description', 'plan', 'quantity',
    'unit_label', 'cost', 'billing_cycle', 'cycle_months', 'payment_method', 'gl_code', 'account_number',
    'contract_number', 'login_url', 'login_username', 'owner_name', 'start_date', 'end_date', 'renewal_date',
    'trial_end_date', 'term_months', 'auto_renew', 'cancel_notice_days', 'all_sites', 'location_ids', 'support_phone',
    'support_email', 'support_url', 'rep_name', 'rep_email', 'rep_phone', 'notes', 'watcher_ids',
    'watcher_emails', 'alerts', 'alerts_paused'];
  o jsonb;
  n jsonb;
  f text;
  changes jsonb := '[]'::jsonb;
begin
  select * into a from public.subs_actor();
  if tg_op = 'INSERT' then
    insert into public.subs_events (account_id, service_id, actor_id, actor_name, kind, data)
    values (new.account_id, new.id, a.id, a.name, 'created',
      jsonb_build_object('cost', new.cost, 'billing_cycle', new.billing_cycle, 'status', new.status, 'source', new.source));
    return new;
  end if;
  o := to_jsonb(old);
  n := to_jsonb(new);
  foreach f in array tracked loop
    if o->f is distinct from n->f then
      -- Long or list fields are logged as changed, without their contents.
      changes := changes || jsonb_build_array(case
        when f in ('notes', 'description', 'location_ids', 'watcher_ids', 'watcher_emails', 'alerts') then jsonb_build_object('f', f)
        else jsonb_build_object('f', f, 'from', o->f, 'to', n->f) end);
    end if;
  end loop;
  if jsonb_array_length(changes) > 0 then
    insert into public.subs_events (account_id, service_id, actor_id, actor_name, kind, data)
    values (new.account_id, new.id, a.id, a.name, 'updated', jsonb_build_object('changes', changes));
  end if;
  return new;
end $$;
create trigger subs_services_log after insert or update on public.subs_services
  for each row execute function public.subs_services_log();

-- Files take their account from their subscription; who uploaded comes from the login.
create or replace function public.subs_files_before() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  a record;
begin
  if tg_op = 'UPDATE' then
    new.service_id := old.service_id;
    new.path := old.path;
    new.uploaded_by := old.uploaded_by;
    new.uploaded_by_name := old.uploaded_by_name;
    new.created_at := old.created_at;
  else
    select * into a from public.subs_actor();
    new.uploaded_by := a.id;
    new.uploaded_by_name := a.name;
    new.created_at := now();
  end if;
  new.account_id := (select s.account_id from public.subs_services s where s.id = new.service_id);
  if new.account_id is null then raise exception 'subscription not found'; end if;
  return new;
end $$;
create trigger subs_files_before before insert or update on public.subs_files
  for each row execute function public.subs_files_before();

create or replace function public.subs_files_log() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  a record;
  r record;
begin
  if tg_op = 'DELETE' then r := old; else r := new; end if;
  -- Deleting the subscription takes its files with it; nothing to log then.
  if tg_op = 'DELETE' and not exists (select 1 from public.subs_services s where s.id = old.service_id) then
    return null;
  end if;
  select * into a from public.subs_actor();
  insert into public.subs_events (account_id, service_id, actor_id, actor_name, kind, data)
  values (r.account_id, r.service_id, a.id, a.name,
    case when tg_op = 'INSERT' then 'file_added' else 'file_removed' end,
    jsonb_build_object('name', r.name, 'kind', r.kind));
  return null;
end $$;
create trigger subs_files_log after insert or delete on public.subs_files
  for each row execute function public.subs_files_log();

-- Notes from the app: always the signed-in person, now.
create or replace function public.subs_events_before() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  a record;
begin
  if auth.uid() is not null then
    select * into a from public.subs_actor();
    new.actor_id := a.id;
    new.actor_name := a.name;
    new.at := now();
  end if;
  new.account_id := (select s.account_id from public.subs_services s where s.id = new.service_id);
  return new;
end $$;
create trigger subs_events_before before insert on public.subs_events
  for each row execute function public.subs_events_before();

create or replace function public.subs_settings_before() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  perform now() at time zone new.timezone;  -- raises on a time zone Postgres doesn't know
  new.updated_at := now();
  new.updated_by := coalesce(auth.uid(), new.updated_by);
  new.digest_user_ids := array(
    select u.id from public.users u
    where u.id = any(coalesce(new.digest_user_ids, '{}')) and u.account_id = new.account_id order by u.name);
  return new;
end $$;
create trigger subs_settings_before before insert or update on public.subs_settings
  for each row execute function public.subs_settings_before();

create or replace function public.subs_found_before() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  new.updated_at := now();
  if tg_op = 'UPDATE' then
    new.account_id := old.account_id;
    new.found_by := old.found_by;
    new.group_key := old.group_key;
    new.created_at := old.created_at;
  end if;
  if new.service_id is not null and not exists (
    select 1 from public.subs_services s where s.id = new.service_id and s.account_id = new.account_id) then
    new.service_id := null;
  end if;
  return new;
end $$;
create trigger subs_found_before before insert or update on public.subs_found
  for each row execute function public.subs_found_before();

-- The trigger functions run only as triggers.
revoke execute on function public.subs_actor() from public, anon;
revoke execute on function public.subs_categories_before() from public, anon, authenticated;
revoke execute on function public.subs_services_before() from public, anon, authenticated;
revoke execute on function public.subs_services_log() from public, anon, authenticated;
revoke execute on function public.subs_files_before() from public, anon, authenticated;
revoke execute on function public.subs_files_log() from public, anon, authenticated;
revoke execute on function public.subs_events_before() from public, anon, authenticated;
revoke execute on function public.subs_settings_before() from public, anon, authenticated;
revoke execute on function public.subs_found_before() from public, anon, authenticated;

-- ------------------------------------------------------------------ RLS
alter table public.subs_categories enable row level security;
alter table public.subs_services enable row level security;
alter table public.subs_files enable row level security;
alter table public.subs_events enable row level security;
alter table public.subs_settings enable row level security;
alter table public.subs_alert_sends enable row level security;
alter table public.subs_scan_runs enable row level security;
alter table public.subs_found enable row level security;

create policy subs_categories_rw on public.subs_categories for all to authenticated
  using (account_id = (select public.auth_account_id()) and (select public.subs_reader()))
  with check (account_id = (select public.auth_account_id()) and (select public.subs_reader()));
create policy subs_services_rw on public.subs_services for all to authenticated
  using (account_id = (select public.auth_account_id()) and (select public.subs_reader()))
  with check (account_id = (select public.auth_account_id()) and (select public.subs_reader()));
create policy subs_files_rw on public.subs_files for all to authenticated
  using (account_id = (select public.auth_account_id()) and (select public.subs_reader()))
  with check (account_id = (select public.auth_account_id()) and (select public.subs_reader()));
create policy subs_events_read on public.subs_events for select to authenticated
  using (account_id = (select public.auth_account_id()) and (select public.subs_reader()));
create policy subs_events_note on public.subs_events for insert to authenticated
  with check (
    account_id = (select public.auth_account_id()) and (select public.subs_reader())
    and kind = 'note' and actor_id = auth.uid() and length(btrim(coalesce(text, ''))) between 1 and 4000);
create policy subs_settings_rw on public.subs_settings for all to authenticated
  using (account_id = (select public.auth_account_id()) and (select public.subs_reader()))
  with check (account_id = (select public.auth_account_id()) and (select public.subs_reader()));
create policy subs_alert_sends_read on public.subs_alert_sends for select to authenticated
  using (account_id = (select public.auth_account_id()) and (select public.subs_reader()));
-- A scan and what it found belong to the person whose mailbox it was.
create policy subs_scan_runs_read on public.subs_scan_runs for select to authenticated
  using (account_id = (select public.auth_account_id()) and user_id = auth.uid() and (select public.subs_reader()));
create policy subs_found_read on public.subs_found for select to authenticated
  using (account_id = (select public.auth_account_id()) and found_by = auth.uid() and (select public.subs_reader()));
create policy subs_found_update on public.subs_found for update to authenticated
  using (account_id = (select public.auth_account_id()) and found_by = auth.uid() and (select public.subs_reader()))
  with check (account_id = (select public.auth_account_id()) and found_by = auth.uid() and (select public.subs_reader()));
create policy subs_found_delete on public.subs_found for delete to authenticated
  using (account_id = (select public.auth_account_id()) and found_by = auth.uid() and (select public.subs_reader()));

-- ------------------------------------------------------------------ storage
-- <account_id>/<service_id>/<file>
insert into storage.buckets (id, name, public, file_size_limit)
values ('subscription-files', 'subscription-files', false, 26214400)
on conflict (id) do nothing;

create policy subscription_files_read on storage.objects for select to authenticated using (
  bucket_id = 'subscription-files'
  and (storage.foldername(name))[1] = (select public.auth_account_id())::text
  and (select public.subs_reader()));
create policy subscription_files_insert on storage.objects for insert to authenticated with check (
  bucket_id = 'subscription-files'
  and (storage.foldername(name))[1] = (select public.auth_account_id())::text
  and (select public.subs_reader()));
create policy subscription_files_delete on storage.objects for delete to authenticated using (
  bucket_id = 'subscription-files'
  and (storage.foldername(name))[1] = (select public.auth_account_id())::text
  and (select public.subs_reader()));

-- ------------------------------------------------------------------ Mighty Wash
-- Starting categories for car wash IT. They can be renamed, recolored, added to or archived.
insert into public.subs_categories (account_id, name, color, icon, sort)
select '54f3e299-1f61-4ed2-9921-3d02160b72e6', c.name, c.color, c.icon, c.sort
from (values
  ('Cameras & Video', 'blue', 'camera', 10),
  ('Security & Alarm', 'red', 'shield', 20),
  ('Internet & Networking', 'cyan', 'wifi', 30),
  ('Phones & Mobile', 'green', 'phone', 40),
  ('POS & Wash Systems', 'violet', 'store', 50),
  ('Payments & PCI', 'amber', 'credit-card', 60),
  ('Software & Licenses', 'indigo', 'app-window', 70),
  ('Cybersecurity & Backup', 'rose', 'lock', 80),
  ('Domains & Websites', 'teal', 'globe', 90),
  ('Digital Signage', 'orange', 'monitor', 100),
  ('Fleet & GPS', 'lime', 'truck', 110),
  ('Support & Warranties', 'slate', 'wrench', 120),
  ('Other', 'stone', 'tag', 130)
) as c(name, color, icon, sort)
where exists (select 1 from public.accounts where id = '54f3e299-1f61-4ed2-9921-3d02160b72e6')
  and not exists (select 1 from public.subs_categories where account_id = '54f3e299-1f61-4ed2-9921-3d02160b72e6');

insert into public.subs_settings (account_id)
select '54f3e299-1f61-4ed2-9921-3d02160b72e6'
where exists (select 1 from public.accounts where id = '54f3e299-1f61-4ed2-9921-3d02160b72e6')
on conflict (account_id) do nothing;

-- ------------------------------------------------------------------ cron
-- subs-alerts every 15 minutes, so an alert set for 8:30 goes at 8:30.
select cron.unschedule('subs-alerts')
where exists (select 1 from cron.job where jobname = 'subs-alerts');

select cron.schedule(
  'subs-alerts',
  '*/15 * * * *',
  $$
  select net.http_post(
    url := 'https://ppwjqifyyihesuoubixk.supabase.co/functions/v1/subs-alerts',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'weather_service_key')
    ),
    body := '{"action":"run"}'::jsonb,
    timeout_milliseconds := 120000
  );
  $$
);
