-- Finance > Order Tracker (Kevan, 2026-12-03): equipment orders from the day they're
-- placed to installed. PO number, the payment schedule (deposit and later payments),
-- ship / delivery / install dates, files and an activity log.
--
-- Admins only (Kevan: "All Admins only"), or anyone the super admin grants the page
-- (/app/order-tracker) to; a super admin block on an Admin also closes the data.
-- order-tracker-notify (cron, 8am Central) emails the person who placed the order,
-- the CFO and accounts payable (order_tracker_settings) as payments and dates come
-- due, and keeps what it sent in equipment_order_reminders so nothing goes twice.

-- ------------------------------------------------------------------ access
-- An explicit page_access row (grant or block) wins; otherwise Admins. Callable
-- once per statement from RLS through (select ...).
create or replace function public.order_tracker_reader() returns boolean
language sql stable security definer set search_path = public as $$
  select public.auth_is_super_admin() or coalesce((
    select pa.allowed from public.page_access pa
    where pa.account_id = public.auth_account_id()
      and pa.page = '/app/order-tracker'
      and (pa.user_id = auth.uid() or pa.perm_role = public.auth_perm_role())
    order by (pa.user_id is not null) desc
    limit 1
  ), public.auth_role() = 'owner')
$$;
revoke execute on function public.order_tracker_reader() from public, anon;

-- The same for a given user, for order-tracker-notify (service role).
create or replace function public.order_tracker_reader_for(p_user uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select lower(u.email) = 'kevan@washlyfe.com' from public.users u where u.id = p_user), false)
    or coalesce((
      select pa.allowed from public.page_access pa
      join public.users u on u.id = p_user and u.account_id = pa.account_id
      where pa.page = '/app/order-tracker'
        and (pa.user_id = p_user or pa.perm_role = coalesce(u.role_category, u.role))
      order by (pa.user_id is not null) desc
      limit 1
    ), (select u.role = 'owner' from public.users u where u.id = p_user), false)
$$;
revoke execute on function public.order_tracker_reader_for(uuid) from public, anon, authenticated;

-- ------------------------------------------------------------------ tables
create sequence if not exists public.equipment_order_number_seq start 1001;

create table public.equipment_orders (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references public.accounts(id) on delete cascade,
  number integer not null unique default nextval('public.equipment_order_number_seq'),
  title text not null check (length(btrim(title)) between 1 and 200),
  category text,
  status text not null default 'ordered'
    check (status in ('ordered', 'in_production', 'shipped', 'delivered', 'installed', 'closed', 'cancelled')),
  vendor text,
  vendor_contact text,
  vendor_email text,
  vendor_phone text,
  vendor_ref text,            -- the vendor's quote or sales order number
  po_number text,
  gl_code text,
  location_id uuid references public.locations(id) on delete set null,  -- null = corporate / no one site
  ordered_by uuid references public.users(id) on delete set null,
  ordered_by_name text,
  date_placed date not null default ((now() at time zone 'America/Chicago')::date),
  -- [{description, model, qty, unit_cost}]; subtotal and total are worked out here.
  items jsonb not null default '[]'::jsonb check (jsonb_typeof(items) = 'array' and jsonb_array_length(items) <= 100),
  subtotal numeric(12,2) not null default 0,
  freight numeric(12,2) not null default 0 check (freight >= 0),
  tax numeric(12,2) not null default 0 check (tax >= 0),
  total numeric(12,2) not null default 0,
  expected_ship_date date,
  shipped_date date,
  carrier text,
  tracking_number text,
  expected_delivery_date date,
  delivered_date date,
  received_by text,
  install_date date,
  installed_date date,
  warranty_until date,
  notes text,
  notify_user_ids uuid[] not null default '{}',
  reminders_paused boolean not null default false,
  cancelled_reason text,
  created_by uuid references public.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index equipment_orders_account_idx on public.equipment_orders (account_id, status);

create table public.equipment_order_payments (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references public.accounts(id) on delete cascade,
  order_id uuid not null references public.equipment_orders(id) on delete cascade,
  kind text not null default 'payment' check (kind in ('deposit', 'payment', 'final')),
  label text,
  amount numeric(12,2) not null check (amount >= 0),
  due_date date,
  paid_date date,
  method text,
  reference text,             -- check number, ACH or card confirmation
  paid_by uuid references public.users(id) on delete set null,
  paid_by_name text,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index equipment_order_payments_order_idx on public.equipment_order_payments (order_id);
create index equipment_order_payments_due_idx on public.equipment_order_payments (account_id, due_date) where paid_date is null;

create table public.equipment_order_files (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references public.accounts(id) on delete cascade,
  order_id uuid not null references public.equipment_orders(id) on delete cascade,
  kind text not null default 'other'
    check (kind in ('quote', 'po', 'invoice', 'contract', 'receipt', 'packing_slip', 'photo', 'other')),
  name text not null,
  path text not null unique,
  size bigint,
  mime text,
  uploaded_by uuid references public.users(id) on delete set null,
  uploaded_by_name text,
  created_at timestamptz not null default now()
);
create index equipment_order_files_order_idx on public.equipment_order_files (order_id);

-- The activity log. Notes come from the app; everything else from the triggers below
-- and from order-tracker-notify (reminders). Nothing is edited or deleted, except
-- with its order.
create table public.equipment_order_events (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references public.accounts(id) on delete cascade,
  order_id uuid not null references public.equipment_orders(id) on delete cascade,
  at timestamptz not null default now(),
  actor_id uuid references public.users(id) on delete set null,
  actor_name text,
  kind text not null,
  text text,
  data jsonb not null default '{}'::jsonb
);
create index equipment_order_events_order_idx on public.equipment_order_events (order_id, at);

-- Who the reminders go to besides the person who placed the order and anyone added
-- on the order itself.
create table public.order_tracker_settings (
  account_id uuid primary key references public.accounts(id) on delete cascade,
  cfo_ids uuid[] not null default '{}',
  ap_ids uuid[] not null default '{}',
  updated_at timestamptz not null default now(),
  updated_by uuid references public.users(id) on delete set null
);

-- What order-tracker-notify has sent: one row per thing, due date and stage, so a
-- reminder goes once (a changed due date starts over).
create table public.equipment_order_reminders (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references public.accounts(id) on delete cascade,
  order_id uuid references public.equipment_orders(id) on delete cascade,
  ref text not null,          -- payment:<id> | ship | delivery | install | weekly
  due_date date not null,
  stage text not null,        -- d7 | d3 | d1 | d0 | late-<n> | weekly
  sent_on date not null,
  recipients text[] not null default '{}',
  created_at timestamptz not null default now()
);
create unique index equipment_order_reminders_once
  on public.equipment_order_reminders (account_id, coalesce(order_id, '00000000-0000-0000-0000-000000000000'::uuid), ref, due_date, stage);

-- ------------------------------------------------------------------ triggers
create or replace function public.equipment_order_actor() returns table (id uuid, name text)
language sql stable security definer set search_path = public as $$
  select u.id, u.name from public.users u where u.id = auth.uid()
$$;

-- Totals from the equipment list; who logged it; the status moves forward when a
-- shipped / delivered / installed date is filled in.
create or replace function public.equipment_orders_before() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  rank_of constant jsonb := '{"ordered":0,"in_production":1,"shipped":2,"delivered":3,"installed":4,"closed":5,"cancelled":6}';
  want text;
begin
  new.title := btrim(new.title);
  new.subtotal := coalesce((
    select round(sum(coalesce(nullif(e->>'qty', '')::numeric, 0) * coalesce(nullif(e->>'unit_cost', '')::numeric, 0)), 2)
    from jsonb_array_elements(new.items) e
  ), 0);
  new.total := new.subtotal + coalesce(new.freight, 0) + coalesce(new.tax, 0);
  new.updated_at := now();
  if tg_op = 'INSERT' then
    new.created_by := coalesce(auth.uid(), new.created_by);
    new.created_at := now();
  else
    new.number := old.number;
    new.account_id := old.account_id;
    new.created_by := old.created_by;
    new.created_at := old.created_at;
  end if;
  -- People are kept to this account's logins: reminders are emailed to them.
  if new.ordered_by is not null and not exists (select 1 from public.users u where u.id = new.ordered_by and u.account_id = new.account_id) then
    new.ordered_by := null;
  end if;
  if new.ordered_by is not null and (tg_op = 'INSERT' or new.ordered_by is distinct from old.ordered_by) then
    new.ordered_by_name := (select u.name from public.users u where u.id = new.ordered_by);
  end if;
  new.notify_user_ids := array(
    select distinct u.id from public.users u where u.id = any(coalesce(new.notify_user_ids, '{}')) and u.account_id = new.account_id);
  if new.status not in ('closed', 'cancelled') then
    want := case
      when new.installed_date is not null then 'installed'
      when new.delivered_date is not null then 'delivered'
      when new.shipped_date is not null then 'shipped'
    end;
    if want is not null and (rank_of->>want)::int > (rank_of->>new.status)::int then new.status := want; end if;
  end if;
  return new;
end $$;
create trigger equipment_orders_before before insert or update on public.equipment_orders
  for each row execute function public.equipment_orders_before();

create or replace function public.equipment_orders_log() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  a record;
  tracked constant text[] := array[
    'title', 'category', 'status', 'vendor', 'vendor_contact', 'vendor_email', 'vendor_phone', 'vendor_ref',
    'po_number', 'gl_code', 'location_id', 'ordered_by_name', 'date_placed', 'items', 'freight', 'tax', 'total',
    'expected_ship_date', 'shipped_date', 'carrier', 'tracking_number', 'expected_delivery_date', 'delivered_date',
    'received_by', 'install_date', 'installed_date', 'warranty_until', 'notes', 'notify_user_ids',
    'reminders_paused', 'cancelled_reason'];
  o jsonb;
  n jsonb;
  f text;
  changes jsonb := '[]'::jsonb;
begin
  select * into a from public.equipment_order_actor();
  if tg_op = 'INSERT' then
    insert into public.equipment_order_events (account_id, order_id, actor_id, actor_name, kind, data)
    values (new.account_id, new.id, a.id, a.name, 'created', jsonb_build_object('total', new.total, 'status', new.status));
    return new;
  end if;
  o := to_jsonb(old);
  n := to_jsonb(new);
  foreach f in array tracked loop
    if o->f is distinct from n->f then
      -- Long or list fields are logged as changed, without their contents.
      changes := changes || jsonb_build_array(case
        when f in ('items', 'notes', 'notify_user_ids') then jsonb_build_object('f', f)
        else jsonb_build_object('f', f, 'from', o->f, 'to', n->f) end);
    end if;
  end loop;
  if jsonb_array_length(changes) > 0 then
    insert into public.equipment_order_events (account_id, order_id, actor_id, actor_name, kind, data)
    values (new.account_id, new.id, a.id, a.name, 'updated', jsonb_build_object('changes', changes));
  end if;
  return new;
end $$;
create trigger equipment_orders_log after insert or update on public.equipment_orders
  for each row execute function public.equipment_orders_log();

-- Payments and files take their account from their order.
create or replace function public.equipment_order_child_before() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  a record;
begin
  if tg_op = 'UPDATE' then
    new.order_id := old.order_id;
  end if;
  new.account_id := (select o.account_id from public.equipment_orders o where o.id = new.order_id);
  if new.account_id is null then raise exception 'order not found'; end if;
  if tg_table_name = 'equipment_order_payments' then
    new.updated_at := now();
    if tg_op = 'UPDATE' then new.created_at := old.created_at; end if;
    -- Who marked it paid comes from the login, never from the app.
    if new.paid_date is null then
      new.paid_by := null;
      new.paid_by_name := null;
    elsif tg_op = 'INSERT' or old.paid_date is null then
      select * into a from public.equipment_order_actor();
      if a.id is not null then new.paid_by := a.id; new.paid_by_name := a.name; end if;
    else
      new.paid_by := old.paid_by;
      new.paid_by_name := old.paid_by_name;
    end if;
  elsif tg_op = 'INSERT' then
    select * into a from public.equipment_order_actor();
    new.uploaded_by := a.id;
    new.uploaded_by_name := a.name;
    new.created_at := now();
  else
    new.path := old.path;
    new.uploaded_by := old.uploaded_by;
    new.uploaded_by_name := old.uploaded_by_name;
    new.created_at := old.created_at;
  end if;
  return new;
end $$;
create trigger equipment_order_payments_before before insert or update on public.equipment_order_payments
  for each row execute function public.equipment_order_child_before();
create trigger equipment_order_files_before before insert or update on public.equipment_order_files
  for each row execute function public.equipment_order_child_before();

create or replace function public.equipment_order_child_log() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  a record;
  r record;
  k text;
  d jsonb;
begin
  select * into a from public.equipment_order_actor();
  if tg_op = 'DELETE' then r := old; else r := new; end if;
  -- Deleting the order takes its payments and files with it; nothing to log then.
  if tg_op = 'DELETE' and not exists (select 1 from public.equipment_orders o where o.id = old.order_id) then
    return null;
  end if;
  if tg_table_name = 'equipment_order_payments' then
    d := jsonb_build_object('payment_id', r.id, 'kind', r.kind, 'label', r.label, 'amount', r.amount,
      'due_date', r.due_date, 'paid_date', r.paid_date, 'method', r.method, 'reference', r.reference);
    k := case
      when tg_op = 'INSERT' then 'payment_added'
      when tg_op = 'DELETE' then 'payment_removed'
      when old.paid_date is null and new.paid_date is not null then 'payment_paid'
      when old.paid_date is not null and new.paid_date is null then 'payment_unpaid'
      when (old.amount, old.due_date, old.kind, old.label, old.paid_date, old.method, old.reference)
        is not distinct from (new.amount, new.due_date, new.kind, new.label, new.paid_date, new.method, new.reference) then null
      else 'payment_updated' end;
    if k = 'payment_updated' then
      d := d || jsonb_build_object('from', jsonb_build_object('amount', old.amount, 'due_date', old.due_date, 'paid_date', old.paid_date));
    end if;
  else
    if tg_op = 'UPDATE' then return null; end if;
    k := case when tg_op = 'INSERT' then 'file_added' else 'file_removed' end;
    d := jsonb_build_object('name', r.name, 'kind', r.kind);
  end if;
  if k is not null then
    insert into public.equipment_order_events (account_id, order_id, actor_id, actor_name, kind, data)
    values (r.account_id, r.order_id, a.id, a.name, k, d);
  end if;
  return null;
end $$;
create trigger equipment_order_payments_log after insert or update or delete on public.equipment_order_payments
  for each row execute function public.equipment_order_child_log();
create trigger equipment_order_files_log after insert or delete on public.equipment_order_files
  for each row execute function public.equipment_order_child_log();

-- Notes from the app: always the signed-in person, now.
create or replace function public.equipment_order_events_before() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  a record;
begin
  if auth.uid() is not null then
    select * into a from public.equipment_order_actor();
    new.actor_id := a.id;
    new.actor_name := a.name;
    new.at := now();
  end if;
  new.account_id := (select o.account_id from public.equipment_orders o where o.id = new.order_id);
  return new;
end $$;
create trigger equipment_order_events_before before insert on public.equipment_order_events
  for each row execute function public.equipment_order_events_before();

create or replace function public.order_tracker_settings_before() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  new.updated_at := now();
  new.updated_by := coalesce(auth.uid(), new.updated_by);
  new.cfo_ids := array(select u.id from public.users u where u.id = any(coalesce(new.cfo_ids, '{}')) and u.account_id = new.account_id order by u.name);
  new.ap_ids := array(select u.id from public.users u where u.id = any(coalesce(new.ap_ids, '{}')) and u.account_id = new.account_id order by u.name);
  return new;
end $$;
create trigger order_tracker_settings_before before insert or update on public.order_tracker_settings
  for each row execute function public.order_tracker_settings_before();

-- The trigger functions run only as triggers.
revoke execute on function public.equipment_order_actor() from public, anon;
revoke execute on function public.equipment_orders_before() from public, anon, authenticated;
revoke execute on function public.equipment_orders_log() from public, anon, authenticated;
revoke execute on function public.equipment_order_child_before() from public, anon, authenticated;
revoke execute on function public.equipment_order_child_log() from public, anon, authenticated;
revoke execute on function public.equipment_order_events_before() from public, anon, authenticated;
revoke execute on function public.order_tracker_settings_before() from public, anon, authenticated;

-- ------------------------------------------------------------------ RLS
alter table public.equipment_orders enable row level security;
alter table public.equipment_order_payments enable row level security;
alter table public.equipment_order_files enable row level security;
alter table public.equipment_order_events enable row level security;
alter table public.order_tracker_settings enable row level security;
alter table public.equipment_order_reminders enable row level security;

create policy equipment_orders_rw on public.equipment_orders for all to authenticated
  using (account_id = (select public.auth_account_id()) and (select public.order_tracker_reader()))
  with check (account_id = (select public.auth_account_id()) and (select public.order_tracker_reader()));
create policy equipment_order_payments_rw on public.equipment_order_payments for all to authenticated
  using (account_id = (select public.auth_account_id()) and (select public.order_tracker_reader()))
  with check (account_id = (select public.auth_account_id()) and (select public.order_tracker_reader()));
create policy equipment_order_files_rw on public.equipment_order_files for all to authenticated
  using (account_id = (select public.auth_account_id()) and (select public.order_tracker_reader()))
  with check (account_id = (select public.auth_account_id()) and (select public.order_tracker_reader()));
create policy equipment_order_events_read on public.equipment_order_events for select to authenticated
  using (account_id = (select public.auth_account_id()) and (select public.order_tracker_reader()));
create policy equipment_order_events_note on public.equipment_order_events for insert to authenticated
  with check (
    account_id = (select public.auth_account_id()) and (select public.order_tracker_reader())
    and kind = 'note' and actor_id = auth.uid() and length(btrim(coalesce(text, ''))) between 1 and 4000);
create policy order_tracker_settings_rw on public.order_tracker_settings for all to authenticated
  using (account_id = (select public.auth_account_id()) and (select public.order_tracker_reader()))
  with check (account_id = (select public.auth_account_id()) and (select public.order_tracker_reader()));
create policy equipment_order_reminders_read on public.equipment_order_reminders for select to authenticated
  using (account_id = (select public.auth_account_id()) and (select public.order_tracker_reader()));

-- ------------------------------------------------------------------ storage
-- <account_id>/<order_id>/<file>
insert into storage.buckets (id, name, public, file_size_limit)
values ('equipment-orders', 'equipment-orders', false, 26214400)
on conflict (id) do nothing;

create policy equipment_orders_files_read on storage.objects for select to authenticated using (
  bucket_id = 'equipment-orders'
  and (storage.foldername(name))[1] = (select public.auth_account_id())::text
  and (select public.order_tracker_reader()));
create policy equipment_orders_files_insert on storage.objects for insert to authenticated with check (
  bucket_id = 'equipment-orders'
  and (storage.foldername(name))[1] = (select public.auth_account_id())::text
  and (select public.order_tracker_reader()));
create policy equipment_orders_files_delete on storage.objects for delete to authenticated using (
  bucket_id = 'equipment-orders'
  and (storage.foldername(name))[1] = (select public.auth_account_id())::text
  and (select public.order_tracker_reader()));

-- ------------------------------------------------------------------ Mighty Wash
-- CFO: Al Rodriguez. AP: the Invoice Approval full-access people (Kevan, 2026-12-03).
insert into public.order_tracker_settings (account_id, cfo_ids, ap_ids)
select '54f3e299-1f61-4ed2-9921-3d02160b72e6',
  coalesce((select array_agg(id) from public.users
    where account_id = '54f3e299-1f61-4ed2-9921-3d02160b72e6' and lower(email) = 'arodriguez@mighty-wash.com'), '{}'),
  coalesce((select array_agg(id order by name) from public.users
    where account_id = '54f3e299-1f61-4ed2-9921-3d02160b72e6' and lower(email) in (
      'hmurry@mighty-wash.com', 'epineda@mighty-wash.com', 'becca.jowers@mighty-wash.com',
      'rhipp@mighty-wash.com', 'mikala@mighty-wash.com')), '{}')
where exists (select 1 from public.accounts where id = '54f3e299-1f61-4ed2-9921-3d02160b72e6')
on conflict (account_id) do nothing;
