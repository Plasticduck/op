-- Work orders that move machines (0304): numbering, a work order's word on its machine,
-- the downtime record, the MaintainX sync leaving picks alone, bulk install dates, a
-- component down showing on the tunnel, and setup progress.
--
-- Same harness as mi_equipment.sql: one transaction that always rolls back. Any failure
-- raises "FAIL n: ...", a clean run ends by raising "ALL PASS".
--
--   npx supabase db query --remote -f supabase/tests/mi_work_orders.sql

begin;

select set_config('t.acct', '54f3e299-1f61-4ed2-9921-3d02160b72e6', true);
select set_config('t.mw01', (select id::text from public.locations where account_id = current_setting('t.acct')::uuid and name = 'MW01'), true);
select set_config('t.mw19', (select id::text from public.locations where account_id = current_setting('t.acct')::uuid and name = 'MW19'), true);
select set_config('t.un', (select id::text from public.locations where account_id = current_setting('t.acct')::uuid and name = 'Mighty Wash (Unassigned)'), true);
-- A machine that's on MW01's drawing, running, with nothing down under it and no open work orders that move it.
select set_config('t.m', (select e.id::text from public.equipment e join public.mi_tunnel_items i on i.asset_id = e.id
  where e.location_id = current_setting('t.mw01')::uuid and e.status = 'online' and e.parent_asset_id is null
    and exists (select 1 from public.equipment c where c.parent_asset_id = e.id and c.status = 'online')
    and not exists (select 1 from public.equipment c where c.parent_asset_id = e.id and c.status <> 'online') limit 1), true);
select set_config('t.m2', (select e.id::text from public.equipment e where e.location_id = current_setting('t.mw01')::uuid and e.status = 'online' and e.parent_asset_id is null
  and e.id <> current_setting('t.m')::uuid limit 1), true);
select set_config('t.part', (select c.id::text from public.equipment c where c.parent_asset_id = current_setting('t.m')::uuid limit 1), true);
select set_config('t.eq19', (select e.id::text from public.equipment e where e.location_id = current_setting('t.mw19')::uuid limit 1), true);
select set_config('t.mx19', (select maintainx_id::text from public.locations where id = current_setting('t.mw19')::uuid), true);

do $$
declare
  a uuid := current_setting('t.acct')::uuid;
  u record;
begin
  if current_setting('t.m', true) is null or current_setting('t.part', true) is null then raise exception 'FAIL 0: no test machine at MW01'; end if;
  for u in select * from (values
    ('tech', 'site_tech', array[current_setting('t.mw01')::uuid]),
    ('mgr', 'site_manager', array[current_setting('t.mw01')::uuid]),
    ('director', 'corporate_maintenance_director', '{}'::uuid[])) v(k, r, sites)
  loop
    perform set_config('t.' || u.k, gen_random_uuid()::text, true);
    insert into auth.users (id, email, instance_id, aud, role)
    values (current_setting('t.' || u.k)::uuid, u.k || '@mi-wo-test.invalid', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated');
    insert into public.users (id, account_id, location_ids, role, name, email)
    values (current_setting('t.' || u.k)::uuid, a, u.sites, 'manager', 'Test ' || u.k, u.k || '@mi-wo-test.invalid');
    insert into public.mi_members (user_id, account_id, role, site_ids) values (current_setting('t.' || u.k)::uuid, a, u.r, u.sites);
  end loop;
end $$;

create function pg_temp.st(k text) returns text language sql as $$ select status from public.equipment where id = current_setting('t.' || k)::uuid $$;
create function pg_temp.open_down(k text) returns bigint language sql as $$ select count(*) from public.downtime_events where equipment_id = current_setting('t.' || k)::uuid and ended_at is null $$;

-- ===== A technician reports a breakdown =====
select set_config('request.jwt.claims', json_build_object('sub', current_setting('t.tech'), 'role', 'authenticated')::text, true);
set local role authenticated;
do $$
declare w public.work_orders;
begin
  w := public.mi_create_work_order(current_setting('t.mw01')::uuid, 'TEST broke', current_setting('t.m')::uuid, 'high', null, null, 'broken');
  if w.number <= 20000 then raise exception 'FAIL 1: number % can collide with MaintainX', w.number; end if;
  perform set_config('t.w1', w.id::text, true);
  w := public.mi_create_work_order(current_setting('t.mw01')::uuid, 'TEST second, planned', current_setting('t.m')::uuid, 'medium', null, null, 'maintenance');
  perform set_config('t.w2', w.id::text, true);
  w := public.mi_create_work_order(current_setting('t.mw01')::uuid, 'TEST still running', current_setting('t.m2')::uuid, 'medium', null, null, 'running');
  perform set_config('t.w3', w.id::text, true);
end $$;
do $$ begin
  perform public.mi_create_work_order(current_setting('t.mw01')::uuid, 'TEST wrong site', current_setting('t.eq19')::uuid);
  raise exception 'FAIL 2: another site''s machine went on';
exception when raise_exception then if sqlerrm like 'FAIL%' then raise; end if; end $$;
do $$ begin
  perform public.mi_create_work_order(current_setting('t.mw01')::uuid, 'TEST no machine', null, 'medium', null, null, 'broken');
  raise exception 'FAIL 3: broken with no machine';
exception when raise_exception then if sqlerrm like 'FAIL%' then raise; end if; end $$;
reset role;
do $$ begin
  if pg_temp.st('m') <> 'offline_unplanned' then raise exception 'FAIL 4: machine is %, not broken', pg_temp.st('m'); end if;
  if pg_temp.st('m2') <> 'online' then raise exception 'FAIL 5: a running machine went %', pg_temp.st('m2'); end if;
  if pg_temp.open_down('m') <> 1 then raise exception 'FAIL 6: % open downtime rows', pg_temp.open_down('m'); end if;
  if not exists (select 1 from public.downtime_events where equipment_id = current_setting('t.m')::uuid and work_order_id = current_setting('t.w1')::uuid and reason = 'TEST broke' and ended_at is null) then
    raise exception 'FAIL 7: the downtime doesn''t name its work order'; end if;
  if not exists (select 1 from public.mi_equipment_events where equipment_id = current_setting('t.m')::uuid and action = 'status_changed' and note like 'Work order #%TEST broke') then
    raise exception 'FAIL 8: machine history doesn''t say why'; end if;
end $$;

-- ===== Closing: the planned one still holds it, then it comes back =====
set local role authenticated;
do $$ begin perform public.mi_work_order_set(current_setting('t.w1')::uuid, '{"status":"in_progress"}'); perform public.mi_work_order_set(current_setting('t.w1')::uuid, '{"status":"done"}'); end $$;
reset role;
do $$ begin
  if pg_temp.st('m') <> 'offline_planned' then raise exception 'FAIL 9: % with a maintenance work order still open', pg_temp.st('m'); end if;
  if pg_temp.open_down('m') <> 1 then raise exception 'FAIL 10: % open downtime rows', pg_temp.open_down('m'); end if;
end $$;
set local role authenticated;
do $$ begin perform public.mi_work_order_set(current_setting('t.w2')::uuid, '{"status":"done"}'); end $$;
reset role;
do $$ begin
  if pg_temp.st('m') <> 'online' then raise exception 'FAIL 11: % after everything closed', pg_temp.st('m'); end if;
  if pg_temp.open_down('m') <> 0 then raise exception 'FAIL 12: downtime left running'; end if;
end $$;

-- ===== Closed, but the machine still isn't running =====
set local role authenticated;
do $$ begin
  perform public.mi_work_order_set(current_setting('t.w1')::uuid, '{"status":"open"}');
  perform public.mi_work_order_set(current_setting('t.w1')::uuid, '{"status":"done","still_down":true}');
end $$;
reset role;
do $$ begin
  if pg_temp.st('m') <> 'offline_unplanned' or pg_temp.open_down('m') <> 1 then raise exception 'FAIL 13: % and % open', pg_temp.st('m'), pg_temp.open_down('m'); end if;
end $$;
-- Set by hand, the Downtime record closes too.
select set_config('request.jwt.claims', json_build_object('sub', current_setting('t.mgr'), 'role', 'authenticated')::text, true);
set local role authenticated;
do $$ begin perform public.mi_equipment_bulk(array[current_setting('t.m')::uuid], 'status', 'online'); end $$;
reset role;
do $$ begin if pg_temp.open_down('m') <> 0 then raise exception 'FAIL 14: set running by hand, downtime left open'; end if; end $$;

-- ===== Moving a breakdown to another machine =====
set local role authenticated;
do $$ begin
  perform public.mi_work_order_set(current_setting('t.w3')::uuid, '{"machine_state":"broken"}');
  perform public.mi_work_order_set(current_setting('t.w3')::uuid, jsonb_build_object('asset_id', current_setting('t.m')));
end $$;
reset role;
do $$ begin
  if pg_temp.st('m2') <> 'online' or pg_temp.st('m') <> 'offline_unplanned' then raise exception 'FAIL 15: m2 %, m %', pg_temp.st('m2'), pg_temp.st('m'); end if;
end $$;
set local role authenticated;
do $$ begin perform public.mi_work_order_set(current_setting('t.w3')::uuid, '{"machine_state":"no_machine"}'); end $$;
reset role;
do $$
declare w public.work_orders;
begin
  select * into w from public.work_orders where id = current_setting('t.w3')::uuid;
  if w.equipment_id is not null or not w.machine_by_hand then raise exception 'FAIL 16: not about a machine, but % %', w.equipment_id, w.machine_by_hand; end if;
  if pg_temp.st('m') <> 'online' then raise exception 'FAIL 17: machine left down'; end if;
end $$;

-- ===== MaintainX work orders =====
do $$
declare v_id uuid; n int;
begin
  n := public.sync_maintainx_work_orders('[{"maintainx_id":990000001,"mx_location_id":1,"number":990001,"title":"TEST from mx","status":"open","priority":"low","work_type":"reactive","created_at":"2026-12-22T00:00:00Z","updated_at":"2026-12-22T00:00:00Z"}]');
  select id into v_id from public.work_orders where maintainx_id = 990000001;
  if v_id is null or (select location_id from public.work_orders where id = v_id) <> current_setting('t.un')::uuid then raise exception 'FAIL 18: sync didn''t add it to Unassigned'; end if;
  perform set_config('t.mx', v_id::text, true);
end $$;
set local role authenticated;
do $$ begin
  perform public.mi_work_order_detail(current_setting('t.mx')::uuid);
  raise exception 'FAIL 19: a site manager opened an unassigned work order';
exception when raise_exception then if sqlerrm like 'FAIL%' then raise; end if; end $$;
do $$ begin perform public.mi_setup_progress(); end $$;
reset role;
select set_config('request.jwt.claims', json_build_object('sub', current_setting('t.director'), 'role', 'authenticated')::text, true);
set local role authenticated;
do $$
declare d jsonb;
begin
  if not exists (select 1 from jsonb_array_elements(public.mi_work_orders_list()) x where x ->> 'id' = current_setting('t.mx') and (x ->> 'unassigned_site')::boolean) then
    raise exception 'FAIL 20: director doesn''t see the unassigned one'; end if;
  d := public.mi_work_order_set(current_setting('t.mx')::uuid, jsonb_build_object('site_id', current_setting('t.mw01'), 'asset_id', current_setting('t.m2'), 'machine_state', 'broken'));
  if d -> 'work_order' ->> 'site_name' <> 'MW01' then raise exception 'FAIL 21: %', d -> 'work_order'; end if;
end $$;
do $$ begin
  perform public.mi_work_order_set(current_setting('t.mx')::uuid, '{"status":"done"}');
  raise exception 'FAIL 22: closed a MaintainX work order here';
exception when raise_exception then if sqlerrm like 'FAIL%' then raise; end if; end $$;
reset role;
do $$
declare w public.work_orders;
begin
  if pg_temp.st('m2') <> 'offline_unplanned' then raise exception 'FAIL 23: %', pg_temp.st('m2'); end if;
  -- The next hour: MaintainX still names no site and no machine.
  perform public.sync_maintainx_work_orders('[{"maintainx_id":990000001,"mx_location_id":1,"number":990001,"title":"TEST from mx","status":"in_progress","priority":"low","work_type":"reactive","created_at":"2026-12-22T00:00:00Z","updated_at":"2026-12-22T01:00:00Z"}]');
  select * into w from public.work_orders where id = current_setting('t.mx')::uuid;
  if w.equipment_id is distinct from current_setting('t.m2')::uuid or w.location_id <> current_setting('t.mw01')::uuid or w.status <> 'in_progress' then raise exception 'FAIL 24: sync undid the pick'; end if;
  if exists (select 1 from public.maintainx_wo_outbox where work_order_id = w.id) then raise exception 'FAIL 25: something was queued to go back to MaintainX'; end if;
  -- Closed there: the machine comes back here.
  perform public.sync_maintainx_work_orders('[{"maintainx_id":990000001,"mx_location_id":1,"number":990001,"title":"TEST from mx","status":"done","priority":"low","work_type":"reactive","created_at":"2026-12-22T00:00:00Z","updated_at":"2026-12-22T02:00:00Z"}]');
  if pg_temp.st('m2') <> 'online' then raise exception 'FAIL 26: % after MaintainX closed it', pg_temp.st('m2'); end if;
  -- Moved to another site there: the machine doesn't follow.
  perform public.sync_maintainx_work_orders(jsonb_build_array(jsonb_build_object('maintainx_id', 990000001, 'mx_location_id', current_setting('t.mx19')::bigint, 'number', 990001, 'title', 'TEST from mx', 'status', 'open',
    'priority', 'low', 'work_type', 'reactive', 'created_at', '2026-12-22T00:00:00Z', 'updated_at', '2026-12-22T03:00:00Z')));
  select * into w from public.work_orders where id = current_setting('t.mx')::uuid;
  if w.location_id <> current_setting('t.mw19')::uuid or w.equipment_id is not null then raise exception 'FAIL 27: % %', w.location_id, w.equipment_id; end if;
  -- The switch.
  update public.mi_settings set maintainx_sync = false where account_id = current_setting('t.acct')::uuid;
  if public.sync_maintainx_work_orders('[{"maintainx_id":990000002,"number":990002,"title":"TEST late","status":"open","priority":"low","work_type":"reactive","created_at":"2026-12-22T00:00:00Z","updated_at":"2026-12-22T00:00:00Z"}]') <> 0
     or exists (select 1 from public.work_orders where maintainx_id = 990000002) then raise exception 'FAIL 28: switched off, still coming in'; end if;
end $$;
set local role authenticated;
do $$ begin
  if public.mi_work_order_set(current_setting('t.mx')::uuid, '{"status":"done"}') -> 'work_order' ->> 'status' <> 'done' then raise exception 'FAIL 29: can''t close it after the switch'; end if;
end $$;

-- ===== Install dates in bulk =====
do $$
declare r jsonb;
begin
  perform public.mi_equipment_bulk(array[current_setting('t.m')::uuid], 'installed', '2024-05-01');
  r := public.mi_equipment_bulk(array[current_setting('t.m')::uuid, current_setting('t.m2')::uuid], 'installed_blank', '2025-01-01');
  if (r ->> 'changed')::int <> 1 then raise exception 'FAIL 30: %', r; end if;
  if not exists (select 1 from jsonb_array_elements(public.mi_equipment_list() -> 'rows') x where x ->> 'id' = current_setting('t.m') and x ->> 'install_date' = '2024-05-01' and (x ->> 'cars_since')::numeric > 0) then
    raise exception 'FAIL 31: no car count after an install date'; end if;
end $$;
do $$ begin
  perform public.mi_equipment_bulk(array[current_setting('t.m')::uuid], 'installed', '2099-01-01');
  raise exception 'FAIL 32: a future date went in';
exception when raise_exception then if sqlerrm like 'FAIL%' then raise; end if; end $$;

-- ===== A part down shows on its machine in the tunnel =====
do $$
declare a jsonb; s jsonb;
begin
  perform public.mi_create_work_order(current_setting('t.mw01')::uuid, 'TEST part', current_setting('t.part')::uuid, 'medium', null, null, 'broken');
  a := public.mi_tunnel_get(current_setting('t.mw01')::uuid) -> 'assets' -> current_setting('t.m');
  if a ->> 'status' <> 'online' or (a ->> 'parts_down')::int <> 1 or a ->> 'part_down_status' <> 'offline_unplanned' or (a ->> 'open_wos')::int < 1 then raise exception 'FAIL 33: %', a; end if;
  select x into s from jsonb_array_elements(public.mi_setup_progress() -> 'sites') x where x ->> 'name' = 'MW01';
  if (s ->> 'dated')::int < 2 or (s ->> 'down')::int < 1 or not (s ->> 'drawing')::boolean then raise exception 'FAIL 34: %', s; end if;
end $$;
reset role;

select set_config('request.jwt.claims', json_build_object('sub', gen_random_uuid(), 'role', 'authenticated')::text, true);
set local role authenticated;
do $$ begin
  perform public.mi_work_order_set(current_setting('t.w1')::uuid, '{"status":"open"}');
  raise exception 'FAIL 35: someone outside the module changed a work order';
exception when insufficient_privilege then null; end $$;
reset role;

do $$ begin
  raise exception 'ALL PASS';
end $$;

rollback;
