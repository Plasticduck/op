-- Bonus NEW (migrations 0305, 0307 and 0311): who can open it, that only the site's Regional Manager verifies, what a mark needs, that earlier
-- months keep their wording, that hours stay with people who have labor access, and the rules.
-- Runs in a transaction that is rolled back. Any failure raises "FAIL n"; success ends ALL PASS.
begin;

create or replace function pg_temp.be(p uuid) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', p, 'role', 'authenticated')::text, true)
$$;
create or replace function pg_temp.fails(p_sql text, p_like text, p_label text) returns void language plpgsql as $$
begin
  begin execute p_sql; exception when others then
    if sqlerrm ilike p_like then return; end if;
    raise exception 'FAIL %: got "%"', p_label, sqlerrm;
  end;
  raise exception 'FAIL %: it was allowed', p_label;
end $$;

do $$
declare
  acct uuid := '54f3e299-1f61-4ed2-9921-3d02160b72e6';
  sup uuid; al uuid; rm uuid; rm2 uuid; other uuid;
  fin uuid; safe uuid; r1 uuid; r2 uuid; parked uuid; loc uuid; loc2 uuid; vacant uuid; foreign_loc uuid;
  j jsonb; n int; t timestamptz;
  p date := '2026-12-01'; prev date;
begin
  select id into sup from users where lower(email) = 'kevan@washlyfe.com';
  select id into al from users where lower(email) = 'arodriguez@mighty-wash.com';
  select id into other from users where account_id <> acct limit 1;
  select id into fin from bonus_departments where account_id = acct and key = 'finance';
  select id into safe from bonus_departments where account_id = acct and key = 'safety';
  select id into r1 from bonus_requirements where department_id = fin and sort = 1;
  select id into r2 from bonus_requirements where department_id = safe and sort = 1;
  select id into parked from bonus_requirements where account_id = acct and starts is null limit 1;
  select id into loc from locations where account_id = acct and name = 'MW01';
  select user_id into rm from site_audit_v2_rm_map(acct) where location_id = loc;
  select location_id, user_id into loc2, rm2 from site_audit_v2_rm_map(acct) where user_id <> rm limit 1;
  select m.location_id into vacant from site_audit_v2_rm_map(acct) m where m.name is null limit 1;
  if rm is null or rm2 is null then raise exception 'FAIL 0: no Regional Managers found'; end if;
  select id into foreign_loc from locations where account_id <> acct limit 1;
  delete from page_access where page = '/app/bonus-new';

  -- 1: the list as seeded
  select count(*) into n from bonus_departments where account_id = acct;
  if n <> 9 then raise exception 'FAIL 1: % departments', n; end if;
  select count(*) into n from bonus_requirements where account_id = acct and starts is not null;
  if n <> 47 then raise exception 'FAIL 1b: % requirements', n; end if;
  if exists (select 1 from bonus_requirements where account_id = acct and starts is not null group by department_id, sort having count(*) > 1) then raise exception 'FAIL 1c'; end if;

  -- 2: the super admin reads it; an Admin without the page doesn't, nor another company
  perform pg_temp.be(sup);
  j := bonus_month(p);
  if jsonb_array_length(j->'departments') <> 9 or not (j->>'can_edit')::boolean then raise exception 'FAIL 2'; end if;
  if jsonb_array_length(j->'hours') < 20 or jsonb_array_length(j->'recharges') < 25 or exists (select 1 from jsonb_array_elements(j->'audits') x where (x->>'form')::int <> 2) -- Official audits only (0316)
   
    or (j->'rules'->>'recharge_rate')::numeric <> 0.10 or j->'rules'->'routine_cut' <> 'null' then raise exception 'FAIL 2a'; end if;
  -- every site once, with its Regional Manager; the super admin can verify them all
  if jsonb_array_length(j->'verifiers') <> (select count(*) from locations where account_id = acct)
    or exists (select 1 from jsonb_array_elements(j->'verifiers') v where not (v->>'can_verify')::boolean)
    or (select v->>'name' from jsonb_array_elements(j->'verifiers') v where v->>'location_id' = loc::text) is distinct from (select name from users where id = rm)
    or j->'departments'->0 ? 'reviewers' or j->'departments'->0 ? 'can_review' then raise exception 'FAIL 2a2'; end if;
  perform pg_temp.be(al);
  perform pg_temp.fails(format('select bonus_month(%L)', p), '%access%', '2b');
  perform pg_temp.fails(format('select bonus_mark(%L,%L,%L,%L,%L)', r1, loc, p, 'not_met', 'x'), '%Regional Manager%', '2c');
  perform pg_temp.be(rm);
  perform pg_temp.fails(format('select bonus_mark(%L,%L,%L,%L,%L)', r1, loc, p, 'not_met', 'x'), '%Regional Manager%', '2c2: without the page');
  if other is not null then
    perform pg_temp.be(other);
    perform pg_temp.fails(format('select bonus_month(%L)', p), '%access%', '2d');
  end if;

  -- 3: with the page, a Regional Manager verifies every department at their own sites and nowhere
  -- else; a department head verifies nothing
  insert into page_access (account_id, user_id, page, allowed) values (acct, al, '/app/bonus-new', true), (acct, rm, '/app/bonus-new', true), (acct, rm2, '/app/bonus-new', true);
  perform pg_temp.be(al);
  j := bonus_month(p);
  if exists (select 1 from jsonb_array_elements(j->'verifiers') v where (v->>'can_verify')::boolean) then raise exception 'FAIL 3 department head'; end if;
  perform pg_temp.fails(format('select bonus_mark(%L,%L,%L,%L,%L,%L)', r1, loc, p, 'not_met', 'x', 'routine'), '%Regional Manager%', '3 department head marks');
  perform pg_temp.be(rm2);
  perform pg_temp.fails(format('select bonus_mark(%L,%L,%L,%L,%L,%L)', r1, loc, p, 'not_met', 'x', 'routine'), '%Regional Manager%', '3 another region');
  perform pg_temp.be(rm);
  perform pg_temp.fails(format('select bonus_mark(%L,%L,%L,%L,%L,%L)', r1, loc2, p, 'not_met', 'x', 'routine'), '%Regional Manager%', '3 another region 2');
  j := bonus_month(p);
  if (select count(*) from jsonb_array_elements(j->'verifiers') v where (v->>'can_verify')::boolean) <> (select count(*) from site_audit_v2_rm_map(acct) where user_id = rm) then raise exception 'FAIL 3 own sites'; end if;
  perform bonus_mark(r2, loc, p, 'excused', 'Another department');
  if vacant is not null then
    perform pg_temp.fails(format('select bonus_mark(%L,%L,%L,%L,%L,%L)', r1, vacant, p, 'not_met', 'x', 'routine'), '%Regional Manager%', '3 vacant region');
    perform pg_temp.be(sup);
    perform bonus_mark(r1, vacant, p, 'not_met', 'No Regional Manager here', 'routine');
    perform pg_temp.be(rm);
  end if;
  if (j->>'can_edit')::boolean then raise exception 'FAIL 3'; end if;
  if j->'hours' <> 'null' then raise exception 'FAIL 3a: saw labor hours'; end if;
  perform bonus_mark(r1, loc, p, 'not_met', ' Two receipts missing ', 'routine', 'Upload them');
  if not exists (select 1 from bonus_marks where requirement_id = r1 and location_id = loc and note = 'Two receipts missing' and marked_by = rm) then raise exception 'FAIL 3b'; end if;
  perform pg_temp.fails(format('select bonus_mark(%L,%L,%L,%L,%L)', r1, loc, p, 'not_met', ' '), '%reason%', '3d');
  perform pg_temp.fails(format('select bonus_mark(%L,%L,%L,%L,%L)', r1, loc, p, 'met', 'x'), '%Unknown%', '3e');
  perform pg_temp.fails(format('select bonus_mark(%L,%L,%L,%L,%L)', r1, loc, p, 'not_met', 'x'), '%serious%', '3e2');
  perform pg_temp.fails(format('select bonus_mark(%L,%L,%L,%L,%L,%L,null,%L)', r1, loc, p, 'not_met', 'x', 'routine', current_date + 5), '%future%', '3e3');
  perform pg_temp.fails('select bonus_rules_save(''{}'')', '%owner%', '3e4');
  if foreign_loc is not null then
    perform pg_temp.fails(format('select bonus_mark(%L,%L,%L,%L,%L)', r1, foreign_loc, p, 'not_met', 'x'), '%Regional Manager%', '3f');
    perform pg_temp.be(sup);
    perform pg_temp.fails(format('select bonus_mark(%L,%L,%L,%L,%L)', r1, foreign_loc, p, 'not_met', 'x'), '%site%', '3f2');
    perform pg_temp.be(rm);
  end if;
  perform pg_temp.fails(format('select bonus_mark(%L,%L,%L,%L,%L)', r1, loc, '2026-11-01', 'not_met', 'x'), '%not on the list%', '3g');
  perform pg_temp.fails(format('select bonus_requirement_save(null,%L,%L,%L,%L,%L,true)', fin, p, 'x', '', ''), '%owner%', '3h');
  perform pg_temp.fails(format('select bonus_department_save(%L,%L,%L)', fin, '', ''), '%owner%', '3i');

  -- 4: no direct writes, whatever the login
  execute 'set local role authenticated';
  perform pg_temp.fails(format('insert into bonus_signoffs (department_id, period, account_id) values (%L,%L,%L)', fin, p, acct), '%row-level security%', '4');
  delete from bonus_marks where requirement_id = r1;
  if not exists (select 1 from bonus_marks where requirement_id = r1) then raise exception 'FAIL 4b: deleted directly'; end if;
  if exists (select 1 from bonus_log) then raise exception 'FAIL 4c: read the log'; end if;
  perform pg_temp.fails('select bonus__log(''x'', ''{}'')', '%permission denied%', '4d');
  execute 'reset role';

  -- 5: fixing a miss keeps the day it was found; "ok" needs no reason and drops the rest
  update bonus_marks set marked_at = '2026-12-10' where requirement_id = r1 and location_id = loc;
  perform bonus_mark(r1, loc, p, 'not_met', 'Two receipts missing', 'routine', 'Upload them', '2026-12-12');
  select marked_at into t from bonus_marks where requirement_id = r1 and location_id = loc and fixed_on = '2026-12-12' and fix = 'Upload them';
  if t is distinct from '2026-12-10'::timestamptz then raise exception 'FAIL 5: %', t; end if;
  perform bonus_mark(r1, loc, p, 'ok', '');
  if not exists (select 1 from bonus_marks where requirement_id = r1 and location_id = loc and severity is null and fixed_on is null and fix = '' and marked_at > '2026-12-11') then raise exception 'FAIL 5b'; end if;

  -- 6: a past month (the list is moved back so there is one)
  prev := '2026-10-01';
  update bonus_requirements set starts = prev where account_id = acct and starts = p;
  perform bonus_mark(r1, loc, prev, 'excused', 'RM approved');
  if not (bonus_month(prev)->>'month_over')::boolean then raise exception 'FAIL 6'; end if;

  -- 7: changing the list. Earlier months keep their wording.
  perform pg_temp.be(rm);
  perform bonus_mark(r1, loc, p, 'not_met', 'Kept', 'serious');
  perform pg_temp.be(sup);
  perform bonus_requirement_save(r1, fin, p, 'New words', '', '', true);
  j := bonus_month(prev);
  if exists (select 1 from jsonb_array_elements(j->'requirements') x where x->>'text' = 'New words') then raise exception 'FAIL 7b'; end if;
  j := bonus_month(p);
  if (select count(*) from jsonb_array_elements(j->'requirements') x where x->>'text' = 'New words' and x->'checks' <> '[]') <> 1
    or exists (select 1 from jsonb_array_elements(j->'requirements') x where x->>'id' = r1::text) then raise exception 'FAIL 7c'; end if;
  if not exists (select 1 from jsonb_array_elements(j->'marks') m join jsonb_array_elements(j->'requirements') x on x->>'id' = m->>'requirement_id'
    where m->>'note' = 'Kept' and x->>'text' = 'New words') then raise exception 'FAIL 7d: the mark was left behind'; end if;

  -- 8: put a parked one on the list, take one off
  perform bonus_requirement_save(parked, null, p, 'Parked no more', '', '', true);
  j := bonus_month(p);
  if not exists (select 1 from jsonb_array_elements(j->'requirements') x where x->>'text' = 'Parked no more' and not (x->>'parked')::boolean) then raise exception 'FAIL 8'; end if;
  perform bonus_requirement_save(r2, null, p, 'x', '', '', false);
  j := bonus_month(p);
  if (select count(*) from jsonb_array_elements(j->'requirements') x where x->>'text' like 'Required safety inspections%' and (x->>'parked')::boolean) <> 1
    or exists (select 1 from jsonb_array_elements(j->'requirements') x where x->>'text' like 'Required safety inspections%' and not (x->>'parked')::boolean) then raise exception 'FAIL 8b'; end if;
  j := bonus_month(prev);
  if (select count(*) from jsonb_array_elements(j->'requirements') x where x->>'text' like 'Required safety inspections%' and not (x->>'parked')::boolean) <> 1 then raise exception 'FAIL 8c'; end if;

  -- 9: clear, and a department's guidance
  perform pg_temp.be(rm);
  perform bonus_mark(r1, loc, prev, null, null);
  if exists (select 1 from bonus_marks where requirement_id = r1 and period = prev) then raise exception 'FAIL 9'; end if;
  perform pg_temp.be(sup);
  perform bonus_department_save(safe, '', 'New guidance');
  if (select guidance from bonus_departments where id = safe) <> 'New guidance' then raise exception 'FAIL 9a'; end if;
  perform pg_temp.fails(format('select bonus_department_save(%L,%L,%L)', gen_random_uuid(), '', ''), '%not found%', '9c');

  -- 9d: the rules: sorted, checked, and an undecided one can go back to undecided
  j := bonus_month(p)->'rules';
  perform bonus_rules_save(j || '{"conversion_tiers": [{"from": 18, "pay": 100}, {"from": 16, "pay": 50}], "routine_cut": 10, "audit_pick": "latest"}');
  if (select conversion_tiers->0->>'from' from bonus_rules where account_id = acct) <> '16' or (select routine_cut from bonus_rules where account_id = acct) <> 10 then raise exception 'FAIL 9d'; end if;
  perform bonus_rules_save(j);
  if (select routine_cut from bonus_rules where account_id = acct) is not null then raise exception 'FAIL 9e'; end if;
  perform pg_temp.fails(format('select bonus_rules_save(%L)', j || '{"conversion_tiers": []}'), '%levels%', '9f');
  perform pg_temp.fails(format('select bonus_rules_save(%L)', j || '{"conversion_tiers": [{"from": "a", "pay": 1}]}'), '%levels%', '9g');
  perform pg_temp.fails(format('select bonus_rules_save(%L)', j || '{"audit_max": null}'), '%Dollar%', '9h');
  perform pg_temp.fails(format('select bonus_rules_save(%L)', j || '{"routine_cut": 140}'), '%taken off%', '9i');

  -- 10: nobody signed out can call any of it
  if has_function_privilege('anon', 'public.bonus_month(date)', 'execute')
    or has_function_privilege('authenticated', 'public.bonus__can_verify(uuid)', 'execute') then raise exception 'FAIL 10'; end if;

  raise exception 'ALL PASS';
end $$;
rollback;
