-- Work orders that move machines (docs/maintenance-inventory/WORK_ORDERS.md).
--
-- A work order can say what it means for its machine: still running, broken, or down for
-- maintenance. While such a work order is open the machine carries that status (so the
-- Equipment list, the tunnel and the Overview all show it), and closing it brings the
-- machine back. Every stretch of downtime is written to downtime_events on its own.
--
-- Also here:
--   * Work orders made in Operator get numbers from 20001 up. MaintainX numbers its own
--     (6,542 in Dec 2026) and Operator's counter was still at 84, so a new one collided
--     with an imported one and failed.
--   * The hourly MaintainX sync no longer undoes a machine or site picked in Operator, and
--     has one switch (mi_settings.maintainx_sync) for the day MaintainX is turned off.
--   * Install dates for many machines at once, and a per-site setup progress report.

select setval('public.work_orders_number_seq', greatest((select last_value from public.work_orders_number_seq), 20000), true);

alter table public.work_orders
  add column if not exists machine_state text,
  add column if not exists machine_by_hand boolean not null default false;
alter table public.work_orders drop constraint if exists work_orders_machine_state_check;
alter table public.work_orders add constraint work_orders_machine_state_check
  check (machine_state in ('running', 'broken', 'maintenance', 'no_machine'));
comment on column public.work_orders.machine_state is
  'What this work order means for its machine: running, broken or maintenance (down on purpose). no_machine: a person said it isn''t about a machine. Null: nobody has said.';
comment on column public.work_orders.machine_by_hand is 'The machine (or "no machine") was picked in Operator: the MaintainX sync leaves it alone.';
create index if not exists work_orders_equipment_open_idx on public.work_orders (equipment_id)
  where equipment_id is not null and status in ('open', 'in_progress', 'on_hold');

alter table public.downtime_events
  add column if not exists work_order_id uuid references public.work_orders (id) on delete set null;
create index if not exists downtime_events_equipment_open_idx on public.downtime_events (equipment_id) where ended_at is null;
create index if not exists downtime_events_work_order_idx on public.downtime_events (work_order_id) where work_order_id is not null;

alter table public.mi_settings add column if not exists maintainx_sync boolean not null default true;
comment on column public.mi_settings.maintainx_sync is
  'On: MaintainX work orders come in hourly and keep their status from MaintainX. Off: nothing comes in, and every work order is run in Operator.';

-- ===== A machine's status writes its own downtime =====
create or replace function public.mi__equipment_downtime()
returns trigger language plpgsql security definer set search_path to 'public' as $function$
declare
  was_down boolean := old.status in ('offline_planned', 'offline_unplanned');
  is_down boolean := new.status in ('offline_planned', 'offline_unplanned');
  wo uuid := nullif(current_setting('mi.downtime_wo', true), '')::uuid;
  cat text := case when new.status = 'offline_planned' then 'planned' end;
begin
  if was_down = is_down and (not is_down or new.status = old.status) then return null; end if;
  if not exists (select 1 from public.mi_settings s where s.account_id = new.account_id) then return null; end if;
  if is_down and not was_down then
    -- The Downtime page writes its own event first, then the status.
    if not exists (select 1 from public.downtime_events d where d.equipment_id = new.id and d.ended_at is null) then
      insert into public.downtime_events (location_id, equipment_id, reason, reason_category, reported_by, work_order_id)
      values (new.location_id, new.id, coalesce((select w.title from public.work_orders w where w.id = wo), nullif(current_setting('mi.note', true), '')), cat, auth.uid(), wo);
    end if;
  elsif is_down then
    -- Broken became planned, or the other way: a new stretch, so repair times stay honest.
    update public.downtime_events set ended_at = now() where equipment_id = new.id and ended_at is null;
    insert into public.downtime_events (location_id, equipment_id, reason, reason_category, reported_by, work_order_id)
    values (new.location_id, new.id, coalesce((select w.title from public.work_orders w where w.id = wo), nullif(current_setting('mi.note', true), '')), cat, auth.uid(), wo);
  else
    update public.downtime_events set ended_at = now() where equipment_id = new.id and ended_at is null;
  end if;
  return null;
end;
$function$;
drop trigger if exists equipment_mi_downtime on public.equipment;
create trigger equipment_mi_downtime after update of status on public.equipment
  for each row execute function public.mi__equipment_downtime();

-- ===== A work order's word on its machine becomes the machine's status =====
-- Sets one machine by its open work orders: broken beats maintenance; none says down, it runs.
create or replace function public.mi__machine_from_work_orders(p_account uuid, p_asset uuid, p_wo uuid, p_note text)
returns void language plpgsql security definer set search_path to 'public' as $function$
declare
  want text;
  because uuid;
  old_note text := current_setting('mi.note', true);
begin
  select case w.machine_state when 'broken' then 'offline_unplanned' else 'offline_planned' end, w.id into want, because
  from public.work_orders w
  where w.account_id = p_account and w.equipment_id = p_asset and w.machine_state in ('broken', 'maintenance') and w.status in ('open', 'in_progress', 'on_hold')
  order by (w.machine_state = 'broken') desc, (w.id = p_wo) desc, w.created_at limit 1;
  if want is null then
    if current_setting('mi.keep_down', true) = 'on' then return; end if;
    want := 'online';
  end if;
  perform set_config('mi.note', p_note, true);
  perform set_config('mi.downtime_wo', coalesce(because::text, ''), true);
  update public.equipment set status = want where id = p_asset and account_id = p_account and status not in ('retired', want);
  perform set_config('mi.note', coalesce(old_note, ''), true);
  perform set_config('mi.downtime_wo', '', true);
end;
$function$;

-- Only what changed on the work order moves the machine. A status somebody set by hand
-- stays until a work order that took the machine down is closed or changed.
create or replace function public.mi__wo_machine_state()
returns trigger language plpgsql security definer set search_path to 'public' as $function$
declare
  was_down boolean := false;
  is_down boolean := new.equipment_id is not null and coalesce(new.machine_state in ('broken', 'maintenance'), false) and new.status in ('open', 'in_progress', 'on_hold');
begin
  if tg_op = 'UPDATE' then
    was_down := old.equipment_id is not null and coalesce(old.machine_state in ('broken', 'maintenance'), false) and old.status in ('open', 'in_progress', 'on_hold');
  end if;
  if was_down and (not is_down or old.equipment_id <> new.equipment_id) then
    perform public.mi__machine_from_work_orders(new.account_id, old.equipment_id, new.id,
      case when new.status in ('done', 'skipped') then 'Work order #' || new.number || ' closed' else 'Work order #' || new.number || ' changed' end);
  end if;
  if is_down and (not was_down or old.equipment_id <> new.equipment_id or old.machine_state <> new.machine_state) then
    perform public.mi__machine_from_work_orders(new.account_id, new.equipment_id, new.id, 'Work order #' || new.number || ': ' || new.title);
  end if;
  return null;
end;
$function$;
drop trigger if exists work_orders_mi_machine on public.work_orders;
create trigger work_orders_mi_machine after insert or update of status, equipment_id, machine_state on public.work_orders
  for each row execute function public.mi__wo_machine_state();

-- Sites whose work orders a person sees here: theirs, and for the director and admins the
-- holding place for MaintainX work orders that came in without a site.
create or replace function public.mi__wo_site_ids()
returns uuid[] language sql stable security definer set search_path to 'public' as $function$
  select coalesce(public.auth_site_ids(), '{}') || case when public.mi_rank() >= 4 then
    (select coalesce(array_agg(l.id), '{}') from public.locations l where l.account_id = public.mi__account() and l.archived and l.name like '%(Unassigned)')
    else '{}'::uuid[] end
$function$;

-- ===== Making one =====
drop function if exists public.mi_create_work_order(uuid, text, uuid, text, text, jsonb);
create or replace function public.mi_create_work_order(p_site uuid, p_title text, p_asset uuid default null, p_priority text default 'medium',
  p_description text default null, p_parts jsonb default null, p_machine_state text default null)
returns public.work_orders language plpgsql security definer set search_path to 'public' as $function$
declare
  acct uuid := public.mi__account();
  who text;
  rec public.work_orders;
  line jsonb;
begin
  if not p_site = any (public.auth_site_ids()) then raise exception 'That site isn''t one of yours.' using errcode = '42501'; end if;
  if coalesce(trim(p_title), '') = '' then raise exception 'Give the work order a title.'; end if;
  if p_asset is not null and not exists (select 1 from public.equipment e where e.id = p_asset and e.account_id = acct and e.location_id = p_site) then
    raise exception 'That machine isn''t at this site.';
  end if;
  if p_machine_state is not null and p_machine_state not in ('running', 'broken', 'maintenance') then raise exception 'Say whether the machine is running.'; end if;
  if p_machine_state is not null and p_asset is null then raise exception 'Pick the machine to say whether it''s running.'; end if;
  select name into who from public.users where id = auth.uid();
  insert into public.work_orders (account_id, location_id, title, description, status, priority, work_type, equipment_id, machine_state, created_by, created_by_name, requested_by, requested_by_name)
  values (acct, p_site, trim(p_title), nullif(trim(p_description), ''), 'open', coalesce(p_priority, 'medium'), 'reactive', p_asset, p_machine_state, auth.uid(), who, auth.uid(), who)
  returning * into rec;
  -- Suggested parts go on as planned at zero reserved: someone still picks the location.
  for line in select * from jsonb_array_elements(coalesce(p_parts, '[]'::jsonb)) loop
    insert into public.work_order_parts (work_order_id, catalog_part_id, part_name, quantity, unit_cost, qty_planned)
    select rec.id, p.id, p.name, 0, p.unit_cost, 0 from public.parts p where p.id = (line ->> 'part_id')::uuid and p.account_id = acct;
  end loop;
  return rec;
end;
$function$;

-- ===== Changing one =====
-- p may carry: site_id, asset_id (null clears it), machine_state, status, priority, and
-- still_down (closing it without the machine running again). Only the keys sent change.
create or replace function public.mi_work_order_set(p_wo uuid, p jsonb)
returns jsonb language plpgsql security definer set search_path to 'public' as $function$
declare
  acct uuid := public.mi__account();
  w public.work_orders;
  site uuid;
  asset uuid;
  mstate text;
  st text;
  prio text;
  by_hand boolean;
  asset_name text;
  mx_runs boolean;
  said text[] := '{}';
begin
  select * into w from public.work_orders where id = p_wo and account_id = acct for update;
  if not found or not w.location_id = any (public.mi__wo_site_ids()) then raise exception 'Work order not found.'; end if;
  site := coalesce(nullif(p ->> 'site_id', '')::uuid, w.location_id);
  asset := case when p ? 'asset_id' then nullif(p ->> 'asset_id', '')::uuid else w.equipment_id end;
  mstate := case when p ? 'machine_state' then nullif(p ->> 'machine_state', '') else w.machine_state end;
  st := coalesce(nullif(p ->> 'status', ''), w.status);
  prio := coalesce(nullif(p ->> 'priority', ''), w.priority);
  by_hand := w.machine_by_hand;

  if site <> w.location_id then
    if not site = any (public.auth_site_ids()) then raise exception 'That site isn''t one of yours.' using errcode = '42501'; end if;
    -- A machine doesn't follow a work order to another site.
    if not p ? 'asset_id' then asset := null; end if;
  end if;
  if st not in ('open', 'in_progress', 'on_hold', 'done', 'skipped') then raise exception 'Pick a status.'; end if;
  if prio not in ('none', 'low', 'medium', 'high') then raise exception 'Pick a priority.'; end if;
  if mstate is not null and mstate not in ('running', 'broken', 'maintenance', 'no_machine') then raise exception 'Say whether the machine is running.'; end if;

  if asset is not null then
    select e.name into asset_name from public.equipment e where e.id = asset and e.account_id = acct and e.location_id = site;
    if asset_name is null then raise exception 'That machine isn''t at this site.'; end if;
    if mstate = 'no_machine' then
      if p ? 'asset_id' and not p ? 'machine_state' then mstate := null; else asset := null; end if;
    end if;
  elsif mstate in ('running', 'broken', 'maintenance') then
    if p ? 'machine_state' then raise exception 'Pick the machine to say whether it''s running.'; end if;
    mstate := null;
  end if;
  if p ? 'asset_id' or mstate = 'no_machine' then by_hand := asset is not null or mstate = 'no_machine'; end if;

  mx_runs := w.maintainx_id is not null and coalesce((select s.maintainx_sync from public.mi_settings s where s.account_id = acct), true);
  if mx_runs and (st <> w.status or prio <> w.priority) then
    raise exception 'Work order #% comes from MaintainX, which keeps its status and priority. Change it there and it changes here within the hour.', w.number;
  end if;

  if asset is distinct from w.equipment_id then
    said := said || case when asset is null then 'Took the machine off' else 'Set the machine to ' || asset_name end;
  end if;
  if mstate is distinct from w.machine_state and mstate is not null then
    said := said || case mstate when 'broken' then 'Marked the machine broken down' when 'maintenance' then 'Marked the machine down for maintenance'
      when 'running' then 'Marked the machine running' else 'Marked as not about a machine' end;
  end if;

  perform set_config('mi.keep_down', case when coalesce((p ->> 'still_down')::boolean, false) then 'on' else '' end, true);
  update public.work_orders set location_id = site, equipment_id = asset, machine_state = mstate, machine_by_hand = by_hand, status = st, priority = prio,
    completed_at = case when st in ('done', 'skipped') then completed_at end
  where id = w.id;
  perform set_config('mi.keep_down', '', true);

  if cardinality(said) > 0 then
    insert into public.work_order_comments (work_order_id, user_id, user_name, kind, body)
    values (w.id, auth.uid(), public.mi__actor_name(auth.uid()), 'system', array_to_string(said, '. '));
  end if;
  return public.mi_work_order_detail(w.id);
end;
$function$;

CREATE OR REPLACE FUNCTION public.mi_work_orders_list(p_site uuid DEFAULT NULL::uuid, p_q text DEFAULT NULL::text, p_status text DEFAULT 'open'::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  acct uuid := public.mi__account();
  sites uuid[] := public.mi__wo_site_ids();
  q text := nullif(trim(p_q), '');
begin
  return (
    select coalesce(jsonb_agg(x), '[]'::jsonb) from (
      select jsonb_build_object('id', w.id, 'number', w.number, 'title', w.title, 'status', w.status, 'priority', w.priority, 'site_name', l.name, 'asset_name', e.name, 'created_at', w.created_at,
        'location_id', w.location_id, 'equipment_id', w.equipment_id, 'asset_status', e.status, 'machine_state', w.machine_state, 'work_type', w.work_type,
        'maintainx', w.maintainx_id is not null, 'unassigned_site', l.archived, 'description', left(w.description, 300),
        'parts_lines', (select count(*) from public.work_order_parts wp where wp.work_order_id = w.id),
        'parts_cost', (select coalesce(round(sum(wp.quantity * coalesce(wp.unit_cost, 0)), 2), 0) from public.work_order_parts wp where wp.work_order_id = w.id)) as x
      from public.work_orders w join public.locations l on l.id = w.location_id left join public.equipment e on e.id = w.equipment_id
      where w.account_id = acct and w.location_id = any (sites) and (p_site is null or w.location_id = p_site)
        and (case when p_status = 'open' then w.status in ('open', 'in_progress', 'on_hold') when p_status is null then true else w.status = p_status end)
        and (q is null or w.title ilike '%' || q || '%' or w.number::text = q or e.name ilike '%' || q || '%')
      order by w.created_at desc limit case when p_status = 'open' then 1000 else 200 end) r);
end;
$function$;

CREATE OR REPLACE FUNCTION public.mi_work_order_detail(p_wo uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  acct uuid := public.mi__account();
  w public.work_orders;
begin
  select * into w from public.work_orders where id = p_wo and account_id = acct;
  if not found or not w.location_id = any (public.mi__wo_site_ids()) then raise exception 'Work order not found.'; end if;
  return jsonb_build_object(
    'work_order', to_jsonb(w) || jsonb_build_object('site_name', (select name from public.locations where id = w.location_id), 'asset_name', (select name from public.equipment where id = w.equipment_id),
      'asset_status', (select status from public.equipment where id = w.equipment_id),
      'unassigned_site', (select archived from public.locations where id = w.location_id),
      'from_maintainx', w.maintainx_id is not null and coalesce((select s.maintainx_sync from public.mi_settings s where s.account_id = acct), true)),
    'parts', (select coalesce(jsonb_agg(jsonb_build_object('id', wp.id, 'part_id', wp.catalog_part_id, 'part_name', wp.part_name, 'qty_planned', wp.qty_planned, 'qty_issued', wp.qty_issued, 'qty_returned', wp.qty_returned, 'quantity', wp.quantity,
        'unit_cost', wp.unit_cost, 'cost', round(wp.quantity * coalesce(wp.unit_cost, 0), 2), 'location_id', wp.mi_location_id, 'location_name', l.name) order by wp.created_at), '[]'::jsonb)
      from public.work_order_parts wp left join public.mi_stock_locations l on l.id = wp.mi_location_id where wp.work_order_id = w.id),
    'parts_cost', (select coalesce(round(sum(wp.quantity * coalesce(wp.unit_cost, 0)), 2), 0) from public.work_order_parts wp where wp.work_order_id = w.id),
    'bom', (select coalesce(jsonb_agg(jsonb_build_object('part_id', p.id, 'part_name', p.name, 'qty_per', pa.qty_per) order by p.name), '[]'::jsonb)
      from public.part_assets pa join public.parts p on p.id = pa.part_id where pa.asset_id = w.equipment_id),
    'locations', (select coalesce(jsonb_agg(jsonb_build_object('id', l.id, 'name', l.name)), '[]'::jsonb) from public.mi_stock_locations l where l.site_id = w.location_id and l.active and public.mi_can_act_at(l.id)));
end;
$function$;

-- ===== The hourly MaintainX sync leaves Operator's own picks alone =====
CREATE OR REPLACE FUNCTION public.sync_maintainx_work_orders(p_rows jsonb)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_account uuid := '54f3e299-1f61-4ed2-9921-3d02160b72e6';
  v_unassigned uuid;
  n int;
begin
  -- The switch for the day MaintainX is turned off.
  if not coalesce((select s.maintainx_sync from public.mi_settings s where s.account_id = v_account), true) then return 0; end if;
  perform set_config('app.mx_syncing', 'on', true);

  select id into v_unassigned from public.locations
    where account_id = v_account and name = 'Mighty Wash (Unassigned)' limit 1;

  insert into public.work_orders
    (account_id, location_id, equipment_id, number, title, description, status,
     priority, work_type, recurrence, created_at, completed_at, updated_at,
     maintainx_updated_at, requested_by_name, created_by_name, completed_by_name,
     maintainx_id)
  select
    v_account,
    coalesce(l.id, v_unassigned),
    e.id,
    r.number, r.title, r.description, r.status, r.priority, r.work_type, 'none',
    r.created_at, r.completed_at, r.updated_at, r.updated_at,
    r.requested_by_name, r.created_by_name, r.completed_by_name, r.maintainx_id
  from jsonb_to_recordset(p_rows) as r(
    maintainx_id bigint, mx_location_id bigint, mx_asset_id bigint,
    number int, title text, description text, status text, priority text,
    work_type text, created_at timestamptz, completed_at timestamptz,
    updated_at timestamptz, requested_by_name text, created_by_name text,
    completed_by_name text
  )
  left join public.locations l on l.account_id = v_account and l.maintainx_id = r.mx_location_id
  left join public.equipment e on e.account_id = v_account and e.maintainx_id = r.mx_asset_id
  on conflict (account_id, maintainx_id) where maintainx_id is not null
  do update set
    status = excluded.status,
    priority = excluded.priority,
    title = excluded.title,
    description = excluded.description,
    completed_at = excluded.completed_at,
    completed_by_name = excluded.completed_by_name,
    maintainx_updated_at = excluded.maintainx_updated_at,
    -- A machine picked here stays, unless MaintainX moved the work order to another site.
    equipment_id = case when work_orders.machine_by_hand and excluded.location_id in (work_orders.location_id, v_unassigned)
      then work_orders.equipment_id else excluded.equipment_id end,
    machine_by_hand = work_orders.machine_by_hand and excluded.location_id in (work_orders.location_id, v_unassigned),
    location_id = case when excluded.location_id = v_unassigned then work_orders.location_id else excluded.location_id end,
    work_type = excluded.work_type;

  get diagnostics n = row_count;
  return n;
end $function$;

-- ===== Install dates for many machines at once =====
CREATE OR REPLACE FUNCTION public.mi_equipment_bulk(p_ids uuid[], p_op text, p_value text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  acct uuid := public.mi__account();
  sites uuid[] := public.auth_site_ids();
  ids uuid[];
  all_ids uuid[];
  target uuid;
  n integer := 0;
  m integer;
  r record;
  v_area uuid;
  v_on date;
begin
  perform public.mi__require_rank(case when p_op = 'site' then 4 else 2 end,
    case when p_op = 'site' then 'move equipment between sites' else 'change equipment' end);
  select array_agg(id) into ids from public.equipment where account_id = acct and id = any (p_ids) and location_id = any (sites);
  if ids is null then raise exception 'Nothing to change.'; end if;

  if p_op = 'status' then
    if p_value not in ('online', 'offline_planned', 'offline_unplanned') then raise exception 'Pick a status.'; end if;
    update public.equipment set status = p_value where id = any (ids) and status not in ('retired', p_value);
    get diagnostics n = row_count;
  elsif p_op = 'crit' then
    if nullif(p_value, '') is not null and p_value not in ('A', 'B', 'C') then raise exception 'Criticality is A, B or C.'; end if;
    update public.equipment set crit_class = nullif(p_value, ''),
      criticality = case nullif(p_value, '') when 'A' then 'high' when 'B' then 'medium' when 'C' then 'low' else 'none' end
    where id = any (ids) and crit_class is distinct from nullif(p_value, '');
    get diagnostics n = row_count;
  elsif p_op in ('installed', 'installed_blank') then
    -- installed_blank leaves machines that already have a date alone.
    v_on := nullif(p_value, '')::date;
    if v_on is null and p_op = 'installed_blank' then raise exception 'Pick a date.'; end if;
    if v_on > public.mi__today(acct) then raise exception 'That date is in the future.'; end if;
    if v_on < date '1990-01-01' then raise exception 'Check the year on that date.'; end if;
    update public.equipment set install_date = v_on
    where id = any (ids) and status <> 'retired' and install_date is distinct from v_on and (p_op = 'installed' or install_date is null);
    get diagnostics n = row_count;
  elsif p_op = 'zone' then
    for r in select id, location_id, area_id from public.equipment where id = any (ids) loop
      v_area := public.mi__area_for(acct, r.location_id, p_value);
      if r.area_id is distinct from v_area then
        update public.equipment set area_id = v_area where id = r.id;
        n := n + 1;
      end if;
    end loop;
  elsif p_op = 'site' then
    target := nullif(p_value, '')::uuid;
    if target is null or not target = any (sites) then raise exception 'Pick one of your sites.'; end if;
    with recursive tree as (
      select x.id from public.equipment x where x.id = any (ids)
      union
      select x.id from public.equipment x join tree on x.parent_asset_id = tree.id
    )
    select array_agg(id) into all_ids from tree;
    for r in select id, area_id, parent_asset_id from public.equipment where id = any (all_ids) and location_id <> target loop
      update public.equipment set
        location_id = target,
        -- Same-named zone at the new site, if it has one.
        area_id = (select a2.id from public.mi_areas a1 join public.mi_areas a2 on a2.site_id = target and lower(a2.name) = lower(a1.name) where a1.id = r.area_id limit 1),
        parent_asset_id = case when r.parent_asset_id = any (all_ids) then r.parent_asset_id end
      where id = r.id;
      get diagnostics m = row_count;
      n := n + m;
    end loop;
  else
    raise exception 'Unknown change.';
  end if;
  return jsonb_build_object('changed', n);
end;
$function$;

-- ===== The tunnel: a machine answers for its components =====
CREATE OR REPLACE FUNCTION public.mi_tunnel_get(p_site uuid, p_tunnel integer DEFAULT 1)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  acct uuid := public.mi__account();
  l public.mi_tunnel_layouts;
  linked uuid[];
  today date;
begin
  if not p_site = any (public.auth_site_ids()) then raise exception 'That site isn''t one of yours.' using errcode = '42501'; end if;
  today := public.mi__today(acct);
  select * into l from public.mi_tunnel_layouts where account_id = acct and location_id = p_site and tunnel_no = coalesce(p_tunnel, 1);
  select coalesce(array_agg(distinct i.asset_id), '{}') into linked from public.mi_tunnel_items i where i.layout_id = l.id and i.asset_id is not null;

  return jsonb_build_object(
    'layout', case when l.id is null then null else public.mi__tunnel_layout_json(l) end,
    'items', case when l.id is null then '[]'::jsonb else public.mi__tunnel_items_json(l.id) end,
    'assets', (
      select coalesce(jsonb_object_agg(e.id, jsonb_strip_nulls(jsonb_build_object(
        'id', e.id, 'name', e.name, 'type', e.type, 'status', e.status, 'crit_class', e.crit_class, 'parent_id', e.parent_asset_id,
        'area_name', (select a.name from public.mi_areas a where a.id = e.area_id),
        'tag', (select t.code from public.mi_tags t where t.entity_type = 'asset' and t.entity_id = e.id),
        'tag_printed', (select t.printed_count > 0 from public.mi_tags t where t.entity_type = 'asset' and t.entity_id = e.id),
        'open_wos', (select count(*) from public.work_orders w where w.equipment_id = any (t.ids) and w.status in ('open', 'in_progress', 'on_hold')),
        'parts_down', pd.n, 'part_down', pd.name, 'part_down_status', pd.status,
        'down_since', case when e.status in ('offline_planned', 'offline_unplanned') then
          (select max(d.started_at) from public.downtime_events d where d.equipment_id = e.id and d.ended_at is null) end,
        'children', (select count(*) from public.equipment c where c.parent_asset_id = e.id and c.status <> 'retired'),
        'last_serviced_at', e.last_serviced_at,
        'usage_since', u.since, 'cars_since', u.cars_since, 'usage_state', u.state, 'usage_basis', u.basis))), '{}'::jsonb)
      from public.equipment e
      left join public.mi__usage(acct, linked) u on u.asset_id = e.id
      -- Itself and everything under it.
      cross join lateral (
        with recursive tree as (select e.id as id union select c.id from public.equipment c join tree on c.parent_asset_id = tree.id)
        select array_agg(tree.id) as ids from tree) t
      left join lateral (
        select c.name, c.status, count(*) over () as n from public.equipment c
        where c.id = any (t.ids) and c.id <> e.id and c.status in ('offline_planned', 'offline_unplanned')
        order by (c.status = 'offline_unplanned') desc, c.name limit 1) pd on true
      where e.id = any (linked)),
    'site', (
      select jsonb_build_object('id', s.id, 'name', s.name, 'site_number', public.mi__site_number(s.id),
        'cars_today', c.today_cars, 'cars_30d', c.c30, 'data_through', c.last)
      from public.locations s
      left join lateral (
        select sum(m.cars) filter (where m.date = today) as today_cars, sum(m.cars) as c30, max(m.date) as last
        from (select mm.date, coalesce(mm.drb_cars, 0) - coalesce(mm.drb_test_cars, 0) + coalesce(mm.flex_cars, 0) as cars
              from public.site_daily_metrics mm
              where mm.account_id = acct and mm.site_number = public.mi__site_number(s.id) and mm.date > today - 30) m
      ) c on true
      where s.id = p_site),
    'tunnels', (
      select coalesce(jsonb_agg(jsonb_build_object('tunnel_no', x.tunnel_no, 'name', x.name) order by x.tunnel_no), '[]'::jsonb)
      from public.mi_tunnel_layouts x where x.account_id = acct and x.location_id = p_site),
    -- Machines at the site that aren't on this drawing: what's left to place.
    'unplaced', (
      select coalesce(jsonb_agg(jsonb_build_object('id', e.id, 'name', e.name, 'type', e.type, 'status', e.status,
               'area_name', (select a.name from public.mi_areas a where a.id = e.area_id)) order by e.name), '[]'::jsonb)
      from public.equipment e
      where e.account_id = acct and e.location_id = p_site and e.parent_asset_id is null and e.status <> 'retired' and not e.id = any (linked)),
    'templates', (
      select coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'name', x.name, 'items', (select count(*) from public.mi_tunnel_items i where i.layout_id = x.id))
             order by x.name), '[]'::jsonb)
      from public.mi_tunnel_layouts x where x.account_id = acct and x.is_template),
    'can_edit', public.mi_rank() >= 2,
    'can_edit_templates', public.mi_rank() >= 4
  );
end;
$function$;

-- ===== Repair times don't count planned downtime =====
CREATE OR REPLACE FUNCTION public.mi_dashboard(p_from date DEFAULT NULL::date, p_to date DEFAULT NULL::date, p_site uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  acct uuid := public.mi__account();
  d_from date := coalesce(p_from, current_date - 89);
  d_to date := coalesce(p_to, current_date);
  t_from timestamptz := d_from::timestamptz;
  t_to timestamptz := (d_to + 1)::timestamptz;
  locs uuid[];
  st public.mi_settings;
  out jsonb := '{}'::jsonb;
  stock_value numeric;
  avg_value numeric;
  issue_12m numeric;
  cars numeric;
  parts_cost numeric;
  v_sites jsonb;
begin
  perform public.mi__require_rank(2, 'see dashboards');
  select * into st from public.mi_settings where account_id = acct;
  select coalesce(array_agg(l.id), '{}') into locs from public.mi_stock_locations l
  where l.id = any (public.mi_visible_location_ids()) and (p_site is null or l.site_id = p_site);

  select coalesce(sum(s.on_hand * s.avg_cost), 0) into stock_value from public.mi_stock_levels s where s.location_id = any (locs);

  out := out || jsonb_build_object('range', jsonb_build_object('from', d_from, 'to', d_to), 'inventory_value', round(stock_value, 2));

  out := out || jsonb_build_object('value_by_site', (
    select coalesce(jsonb_agg(jsonb_build_object('label', label, 'value', v) order by v desc), '[]'::jsonb) from (
      select coalesce(loc.name, l.name) as label, round(sum(s.on_hand * s.avg_cost), 2) as v
      from public.mi_stock_levels s join public.mi_stock_locations l on l.id = s.location_id left join public.locations loc on loc.id = l.site_id
      where s.location_id = any (locs) group by 1) q));
  out := out || jsonb_build_object('value_by_location', (
    select coalesce(jsonb_agg(jsonb_build_object('label', label, 'type', type, 'value', v) order by v desc), '[]'::jsonb) from (
      select l.name as label, l.type, round(sum(s.on_hand * s.avg_cost), 2) as v
      from public.mi_stock_levels s join public.mi_stock_locations l on l.id = s.location_id
      where s.location_id = any (locs) group by 1, 2) q));
  out := out || jsonb_build_object('value_by_category', (
    select coalesce(jsonb_agg(jsonb_build_object('label', label, 'value', v) order by v desc), '[]'::jsonb) from (
      select coalesce(c.name, 'Uncategorized') as label, round(sum(s.on_hand * s.avg_cost), 2) as v
      from public.mi_stock_levels s join public.parts p on p.id = s.part_id left join public.mi_part_categories c on c.id = p.category_id
      where s.location_id = any (locs) group by 1) q));

  out := out || jsonb_build_object('in_transit_value', (
    select coalesce(round(sum(tl.qty_shipped * tl.unit_cost), 2), 0)
    from public.mi_transfers t join public.mi_transfer_lines tl on tl.transfer_id = t.id
    where t.account_id = acct and t.status = 'in_transit' and (t.from_location_id = any (locs) or t.to_location_id = any (locs))));

  -- Stockouts: anything out that's meant to be stocked, and how long critical spares sat at zero.
  out := out || jsonb_build_object('stockouts', (
    select coalesce(jsonb_agg(jsonb_build_object('part_id', p.id, 'part_name', p.name, 'location_name', l.name, 'is_critical', p.is_critical) order by p.is_critical desc, p.name), '[]'::jsonb)
    from public.mi_stock_levels s join public.parts p on p.id = s.part_id join public.mi_stock_locations l on l.id = s.location_id
    where s.location_id = any (locs) and s.on_hand <= 0 and (coalesce(s.min_qty, 0) > 0 or p.is_critical)));
  out := out || jsonb_build_object('critical_zero_days', (
    select coalesce(round(sum(extract(epoch from (least(coalesce(x.next_at, now()), t_to) - greatest(x.created_at, t_from))) / 86400)::numeric, 1), 0)
    from (
      select m.created_at, m.qty_after, lead(m.created_at) over (partition by m.part_id, m.location_id order by m.created_at) as next_at
      from public.mi_inventory_transactions m join public.parts p on p.id = m.part_id
      where m.location_id = any (locs) and p.is_critical and m.type not in ('reserve', 'unreserve')
    ) x
    where x.qty_after <= 0 and x.created_at < t_to and coalesce(x.next_at, now()) > t_from));

  v_sites := public.mi_site_signals(p_site);
  out := out || jsonb_build_object('site_signals', v_sites, 'critical_compliance_pct', (
    select round(avg((e ->> 'compliance_pct')::numeric), 1) from jsonb_array_elements(v_sites) e));

  -- Fill rate: a work-order issue counts as filled from stock unless that part came in
  -- at that location by transfer or urgent PO in the 7 days before it.
  out := out || jsonb_build_object('fill_rate', (
    select jsonb_build_object('lines', count(*), 'filled', count(*) filter (where not x.brought_in),
      'pct', round(100.0 * count(*) filter (where not x.brought_in) / nullif(count(*), 0), 1))
    from (
      select exists (
        select 1 from public.mi_inventory_transactions i
        left join public.mi_po_lines pl on pl.id = i.po_line_id
        left join public.mi_purchase_orders po on po.id = pl.po_id
        where i.part_id = m.part_id and i.location_id = m.location_id and i.created_at between m.created_at - interval '7 days' and m.created_at
          and (i.type = 'transfer_in' or (i.type = 'receive' and po.urgent))
      ) as brought_in
      from public.mi_inventory_transactions m
      where m.location_id = any (locs) and m.type = 'issue' and m.work_order_id is not null and m.created_at >= t_from and m.created_at < t_to
    ) x));

  -- Turns: 12 months of issue cost over the average of 13 month-end inventory values.
  select coalesce(sum(-m.qty * m.unit_cost), 0) into issue_12m
  from public.mi_inventory_transactions m
  where m.location_id = any (locs) and m.type in ('issue', 'return') and m.created_at >= now() - interval '12 months';
  select avg(month_value) into avg_value from (
    select g.at_date, sum(coalesce(h.qty_after, 0) * s.avg_cost) as month_value
    from generate_series(0, 12) n
    cross join lateral (select (date_trunc('month', now()) - make_interval(months => n)) as at_date) g
    cross join public.mi_stock_levels s
    left join lateral (
      select m.qty_after from public.mi_inventory_transactions m
      where m.part_id = s.part_id and m.location_id = s.location_id and m.created_at < g.at_date and m.type not in ('reserve', 'unreserve')
      order by m.created_at desc limit 1
    ) h on true
    where s.location_id = any (locs)
    group by g.at_date
  ) mv;
  avg_value := greatest(coalesce(avg_value, 0), 0);
  out := out || jsonb_build_object(
    'issue_cost_12m', round(issue_12m, 2),
    'avg_inventory_value', round(avg_value, 2),
    'turns', case when avg_value > 0 then round(issue_12m / avg_value, 2) end,
    'carrying_cost', round(avg_value * st.carrying_rate, 2),
    'carrying_rate', st.carrying_rate);

  out := out || jsonb_build_object('dead_stock', (
    with x as (
      select p.id as part_id, p.name as part_name, l.name as location_name, round(s.on_hand * s.avg_cost, 2) as value, s.last_moved_at
      from public.mi_stock_levels s join public.parts p on p.id = s.part_id join public.mi_stock_locations l on l.id = s.location_id
      where s.location_id = any (locs) and s.on_hand > 0
        and coalesce(s.last_moved_at, '-infinity'::timestamptz) < now() - make_interval(days => coalesce(p.stale_days, st.stale_days))
    )
    select jsonb_build_object('value', (select coalesce(round(sum(value), 2), 0) from x), 'lines', (select count(*) from x),
      'top', (select coalesce(jsonb_agg(to_jsonb(y) order by y.value desc), '[]'::jsonb) from (select * from x order by value desc limit 10) y))));

  -- Parts cost, net of returns, by site and per car washed.
  select coalesce(sum(-m.qty * m.unit_cost), 0) into parts_cost
  from public.mi_inventory_transactions m
  where m.location_id = any (locs) and m.type in ('issue', 'return') and m.created_at >= t_from and m.created_at < t_to;
  select coalesce(sum(t.cars), 0) into cars
  from public.site_daily_totals(d_from, d_to) t
  where t.site_number in (
    select substring(loc.name from '[0-9]+')::int from public.locations loc
    where loc.account_id = acct and loc.name ~ '[0-9]' and loc.id = any (public.auth_site_ids()) and (p_site is null or loc.id = p_site));
  out := out || jsonb_build_object('parts_cost', round(parts_cost, 2), 'cars', cars,
    'parts_cost_per_car', case when cars > 0 then round(parts_cost / cars, 4) end);
  out := out || jsonb_build_object('parts_cost_by_site', (
    select coalesce(jsonb_agg(jsonb_build_object('label', label, 'value', v, 'cars', c, 'per_car', case when c > 0 then round(v / c, 4) end) order by v desc), '[]'::jsonb) from (
      select coalesce(loc.name, l.name) as label, round(sum(-m.qty * m.unit_cost), 2) as v,
        coalesce(max(tot.cars), 0) as c
      from public.mi_inventory_transactions m
      join public.mi_stock_locations l on l.id = m.location_id
      left join public.locations loc on loc.id = l.site_id
      left join public.site_daily_totals(d_from, d_to) tot on tot.site_number = substring(loc.name from '[0-9]+')::int
      where m.location_id = any (locs) and m.type in ('issue', 'return') and m.created_at >= t_from and m.created_at < t_to
      group by 1) q));
  out := out || jsonb_build_object('top_assets', (
    select coalesce(jsonb_agg(jsonb_build_object('asset_id', asset_id, 'label', label, 'value', v) order by v desc), '[]'::jsonb) from (
      select m.asset_id, e.name as label, round(sum(-m.qty * m.unit_cost), 2) as v
      from public.mi_inventory_transactions m join public.equipment e on e.id = m.asset_id
      where m.location_id = any (locs) and m.type in ('issue', 'return') and m.created_at >= t_from and m.created_at < t_to
      group by 1, 2 order by 3 desc limit 10) q));

  -- Count accuracy.
  out := out || jsonb_build_object('count_accuracy', (
    select jsonb_build_object('lines', count(*),
      'within_tolerance', count(*) filter (where abs(cl.variance_qty) <= greatest(cl.expected_qty, 1) * st.count_tolerance_pct / 100),
      'pct', round(100.0 * count(*) filter (where abs(cl.variance_qty) <= greatest(cl.expected_qty, 1) * st.count_tolerance_pct / 100) / nullif(count(*), 0), 1),
      'net_variance', coalesce(round(sum(cl.variance_qty * cl.unit_cost), 2), 0),
      'gross_variance', coalesce(round(sum(abs(cl.variance_qty * cl.unit_cost)), 2), 0))
    from public.mi_cycle_count_lines cl join public.mi_cycle_counts c on c.id = cl.count_id
    where c.location_id = any (locs) and cl.counted_at >= t_from and cl.counted_at < t_to and cl.counted_qty is not null));

  -- Tools.
  out := out || jsonb_build_object('tools', (
    select jsonb_build_object(
      'total', count(*) filter (where t.status <> 'retired'),
      'checked_out', count(*) filter (where t.status = 'checked_out'),
      'overdue', count(*) filter (where t.status = 'checked_out' and t.due_at < now()),
      'utilization_pct', round(100.0 * count(*) filter (where t.status = 'checked_out') / nullif(count(*) filter (where t.status <> 'retired'), 0), 1),
      'overdue_list', coalesce(jsonb_agg(jsonb_build_object('id', t.id, 'name', t.name, 'due_at', t.due_at, 'custodian', u.name)) filter (where t.status = 'checked_out' and t.due_at < now()), '[]'::jsonb),
      'lost_or_damaged_value', (
        select coalesce(round(sum(tt.cost), 2), 0) from public.mi_tool_checkouts ev join public.mi_tools tt on tt.id = ev.tool_id
        where ev.account_id = acct and ev.created_at >= t_from and ev.created_at < t_to
          and (ev.status = 'lost' or ev.condition = 'damaged') and (tt.home_location_id = any (locs)))
    )
    from public.mi_tools t left join public.users u on u.id = t.custodian_user_id
    where t.account_id = acct and t.home_location_id = any (locs)));

  -- Equipment: repair time from downtime records, by the asset's type.
  out := out || jsonb_build_object('equipment_reliability', (
    select coalesce(jsonb_agg(jsonb_build_object('category', cat, 'events', n, 'mttr_hours', mttr, 'mtbf_days', mtbf) order by n desc), '[]'::jsonb) from (
      select coalesce(e.type, 'Other') as cat, count(*) as n,
        round(avg(extract(epoch from (de.ended_at - de.started_at)) / 3600)::numeric, 1) as mttr,
        round(((d_to - d_from + 1)::numeric * count(distinct de.equipment_id) / count(*)), 1) as mtbf
      from public.downtime_events de join public.equipment e on e.id = de.equipment_id
      where e.account_id = acct and de.started_at >= t_from and de.started_at < t_to and de.ended_at is not null and de.reason_category is distinct from 'planned'
        and e.location_id = any (public.auth_site_ids()) and (p_site is null or e.location_id = p_site)
      group by 1 order by 2 desc limit 12) q));

  -- Urgent buys and what the rush cost over the usual price.
  out := out || jsonb_build_object('emergency', (
    select jsonb_build_object('orders', count(distinct o.id),
      'total', coalesce(round(sum(l.qty_ordered * l.unit_cost), 2), 0),
      'premium', coalesce(round(sum(greatest(l.unit_cost - coalesce(l.normal_unit_cost, l.unit_cost), 0) * l.qty_ordered), 2), 0))
    from public.mi_purchase_orders o join public.mi_po_lines l on l.po_id = o.id
    where o.account_id = acct and o.urgent and o.status <> 'cancelled' and o.created_at >= t_from and o.created_at < t_to and o.ship_to_location_id = any (locs)));

  out := out || jsonb_build_object('monthly_issue_cost', (
    select coalesce(jsonb_agg(jsonb_build_object('month', m, 'value', v) order by m), '[]'::jsonb) from (
      select to_char(date_trunc('month', i.created_at), 'YYYY-MM') as m, round(sum(-i.qty * i.unit_cost), 2) as v
      from public.mi_inventory_transactions i
      where i.location_id = any (locs) and i.type in ('issue', 'return') and i.created_at >= now() - interval '12 months'
      group by 1) q));
  return out;
end;
$function$;

-- ===== How far along each site is =====
create or replace function public.mi_setup_progress()
returns jsonb language plpgsql stable security definer set search_path to 'public' as $function$
declare
  acct uuid := public.mi__account();
  sites uuid[] := public.auth_site_ids();
begin
  perform public.mi__require_rank(2, 'see setup progress');
  return jsonb_build_object(
    'maintainx_sync', coalesce((select s.maintainx_sync from public.mi_settings s where s.account_id = acct), true),
    'unassigned_wos', (select count(*) from public.work_orders w join public.locations l on l.id = w.location_id
      where w.account_id = acct and l.archived and w.location_id = any (public.mi__wo_site_ids()) and w.status in ('open', 'in_progress', 'on_hold')),
    'sites', (
      with eq as (
        select e.location_id, count(*) filter (where e.parent_asset_id is null) as machines, count(*) filter (where e.parent_asset_id is not null) as components,
          count(*) filter (where e.parent_asset_id is null and e.usage_basis <> 'none') as counted,
          count(*) filter (where e.parent_asset_id is null and e.usage_basis <> 'none' and (e.install_date is not null
            or exists (select 1 from public.mi_log_entries g where g.asset_id = e.id and g.resets_usage and g.voided_at is null))) as dated,
          count(*) filter (where e.status in ('offline_planned', 'offline_unplanned')) as down
        from public.equipment e where e.account_id = acct and e.location_id = any (sites) and e.status <> 'retired' group by 1
      ),
      wo as (
        select w.location_id, count(*) as open_wos, count(*) filter (where w.equipment_id is null and w.machine_state is distinct from 'no_machine') as unlinked
        from public.work_orders w where w.account_id = acct and w.location_id = any (sites) and w.status in ('open', 'in_progress', 'on_hold') group by 1
      ),
      tun as (
        select t.location_id, count(i.id) filter (where i.match_type is not null or i.asset_id is not null) as shapes, count(i.asset_id) as linked
        from public.mi_tunnel_layouts t left join public.mi_tunnel_items i on i.layout_id = t.id
        where t.account_id = acct and not t.is_template and t.location_id = any (sites) group by 1
      ),
      pos as (
        select m.site_number, min(m.date) as cars_from, max(m.date) as cars_through from public.site_daily_metrics m where m.account_id = acct group by 1
      )
      select coalesce(jsonb_agg(jsonb_build_object('id', l.id, 'name', l.name,
        'machines', coalesce(eq.machines, 0), 'components', coalesce(eq.components, 0), 'counted', coalesce(eq.counted, 0), 'dated', coalesce(eq.dated, 0), 'down', coalesce(eq.down, 0),
        'open_wos', coalesce(wo.open_wos, 0), 'unlinked', coalesce(wo.unlinked, 0),
        'drawing', tun.location_id is not null, 'shapes', coalesce(tun.shapes, 0), 'linked', coalesce(tun.linked, 0),
        'cars_from', pos.cars_from, 'cars_through', pos.cars_through) order by l.name), '[]'::jsonb)
      from public.locations l left join eq on eq.location_id = l.id left join wo on wo.location_id = l.id left join tun on tun.location_id = l.id
      left join pos on pos.site_number = public.mi__site_number(l.id)
      where l.id = any (sites)));
end;
$function$;

revoke all on function public.mi__equipment_downtime() from public, anon, authenticated;
revoke all on function public.mi__machine_from_work_orders(uuid, uuid, uuid, text) from public, anon, authenticated;
revoke all on function public.mi__wo_machine_state() from public, anon, authenticated;
revoke all on function public.mi__wo_site_ids() from public, anon, authenticated;
revoke all on function public.mi_create_work_order(uuid, text, uuid, text, text, jsonb, text) from public, anon;
revoke all on function public.mi_work_order_set(uuid, jsonb) from public, anon;
revoke all on function public.mi_setup_progress() from public, anon;
grant execute on function public.mi_create_work_order(uuid, text, uuid, text, text, jsonb, text) to authenticated, service_role;
grant execute on function public.mi_work_order_set(uuid, jsonb) to authenticated, service_role;
grant execute on function public.mi_setup_progress() to authenticated, service_role;
notify pgrst, 'reload schema';
