-- Bonus NEW's minimum requirements (migration 0305): who can open, mark and sign off, nothing
-- counts before a sign-off, signed months are locked, and earlier months keep their wording.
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
  sup uuid; al uuid; deb uuid; other uuid;
  fin uuid; safe uuid; r1 uuid; r2 uuid; parked uuid; loc uuid; foreign_loc uuid;
  j jsonb; n int;
  p date := '2026-12-01'; prev date;
begin
  select id into sup from users where lower(email) = 'kevan@washlyfe.com';
  select id into al from users where lower(email) = 'arodriguez@mighty-wash.com';
  select id into deb from users where lower(email) = 'debra@mighty-wash.com';
  select id into other from users where account_id <> acct limit 1;
  select id into fin from bonus_departments where account_id = acct and key = 'finance';
  select id into safe from bonus_departments where account_id = acct and key = 'safety';
  select id into r1 from bonus_requirements where department_id = fin and sort = 1;
  select id into r2 from bonus_requirements where department_id = safe and sort = 1;
  select id into parked from bonus_requirements where account_id = acct and starts is null limit 1;
  select id into loc from locations where account_id = acct and name = 'MW01';
  select id into foreign_loc from locations where account_id <> acct limit 1;
  delete from page_access where page = '/app/bonus-new';

  -- 1: the list as seeded
  select count(*) into n from bonus_departments where account_id = acct;
  if n <> 9 then raise exception 'FAIL 1: % departments', n; end if;
  select count(*) into n from bonus_requirements where account_id = acct and starts is not null;
  if n <> 35 then raise exception 'FAIL 1b: % requirements', n; end if;

  -- 2: the super admin reads it; an Admin without the page doesn't, nor another company
  perform pg_temp.be(sup);
  j := bonus_month(p);
  if jsonb_array_length(j->'departments') <> 9 or not (j->>'can_edit')::boolean then raise exception 'FAIL 2'; end if;
  perform pg_temp.be(al);
  perform pg_temp.fails(format('select bonus_month(%L)', p), '%access%', '2b');
  perform pg_temp.fails(format('select bonus_mark(%L,%L,%L,%L,%L)', r1, loc, p, 'not_met', 'x'), '%sign off%', '2c');
  if other is not null then
    perform pg_temp.be(other);
    perform pg_temp.fails(format('select bonus_month(%L)', p), '%access%', '2d');
  end if;

  -- 3: granted the page, he marks his own department and no other
  insert into page_access (account_id, user_id, page, allowed) values (acct, al, '/app/bonus-new', true), (acct, deb, '/app/bonus-new', true);
  perform pg_temp.be(al);
  j := bonus_month(p);
  if (j->>'can_edit')::boolean then raise exception 'FAIL 3'; end if;
  perform bonus_mark(r1, loc, p, 'not_met', ' Two receipts missing ');
  if not exists (select 1 from bonus_marks where requirement_id = r1 and location_id = loc and note = 'Two receipts missing' and marked_by = al) then raise exception 'FAIL 3b'; end if;
  perform pg_temp.fails(format('select bonus_mark(%L,%L,%L,%L,%L)', r2, loc, p, 'not_met', 'x'), '%sign off%', '3c');
  perform pg_temp.fails(format('select bonus_mark(%L,%L,%L,%L,%L)', r1, loc, p, 'not_met', ' '), '%reason%', '3d');
  perform pg_temp.fails(format('select bonus_mark(%L,%L,%L,%L,%L)', r1, loc, p, 'met', 'x'), '%Unknown%', '3e');
  if foreign_loc is not null then
    perform pg_temp.fails(format('select bonus_mark(%L,%L,%L,%L,%L)', r1, foreign_loc, p, 'not_met', 'x'), '%site%', '3f');
  end if;
  perform pg_temp.fails(format('select bonus_mark(%L,%L,%L,%L,%L)', r1, loc, '2026-11-01', 'not_met', 'x'), '%not on the list%', '3g');
  perform pg_temp.fails(format('select bonus_requirement_save(null,%L,%L,%L,%L,%L,true)', fin, p, 'x', '', ''), '%owner%', '3h');
  perform pg_temp.fails(format('select bonus_department_save(%L,%L,%L,%L)', fin, '{}', '', ''), '%owner%', '3i');

  -- 4: no direct writes, whatever the login
  execute 'set local role authenticated';
  perform pg_temp.fails(format('insert into bonus_signoffs (department_id, period, account_id) values (%L,%L,%L)', fin, p, acct), '%row-level security%', '4');
  delete from bonus_marks where requirement_id = r1;
  if not exists (select 1 from bonus_marks where requirement_id = r1) then raise exception 'FAIL 4b: deleted directly'; end if;
  if exists (select 1 from bonus_log) then raise exception 'FAIL 4c: read the log'; end if;
  perform pg_temp.fails('select bonus__log(''x'', ''{}'')', '%permission denied%', '4d');
  execute 'reset role';

  -- 5: a month can't be signed off before it's over
  perform pg_temp.fails(format('select bonus_signoff(%L,%L,true)', fin, (date_trunc('month', now() at time zone 'America/Chicago'))::date), '%over%', '5');

  -- 6: a past month: sign off, locked, reopen (the list is moved back so the month is over)
  prev := '2026-10-01';
  update bonus_requirements set starts = prev where account_id = acct and starts = p;
  perform bonus_mark(r1, loc, prev, 'excused', 'RM approved');
  perform pg_temp.fails(format('select bonus_signoff(%L,%L,true)', safe, prev), '%own department%', '6');
  perform bonus_signoff(fin, prev, true);
  perform bonus_signoff(fin, prev, true);
  select count(*) into n from bonus_log where action = 'signoff';
  if n <> 1 then raise exception 'FAIL 6b: % sign-offs logged', n; end if;
  j := bonus_month(prev);
  if (select x->>'signed_at' from jsonb_array_elements(j->'departments') x where x->>'key' = 'finance') is null then raise exception 'FAIL 6c'; end if;
  if (select x->>'signed_at' from jsonb_array_elements(j->'departments') x where x->>'key' = 'safety') is not null then raise exception 'FAIL 6d'; end if;
  if not (j->>'month_over')::boolean then raise exception 'FAIL 6e'; end if;
  perform pg_temp.fails(format('select bonus_mark(%L,%L,%L,null,null)', r1, loc, prev), '%Reopen%', '6f');

  -- 7: changing the list. Signed months are safe, and earlier months keep their wording.
  perform pg_temp.be(sup);
  perform pg_temp.fails(format('select bonus_requirement_save(%L,%L,%L,%L,%L,%L,true)', r1, fin, prev, 'New words', '', ''), '%signed off%', '7');
  perform pg_temp.be(al);
  perform bonus_mark(r1, loc, p, 'not_met', 'Kept');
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
  if (select count(*) from jsonb_array_elements(j->'requirements') x where x->>'text' like 'Required safety checklists%' and (x->>'parked')::boolean) <> 1
    or exists (select 1 from jsonb_array_elements(j->'requirements') x where x->>'text' like 'Required safety checklists%' and not (x->>'parked')::boolean) then raise exception 'FAIL 8b'; end if;
  j := bonus_month(prev);
  if (select count(*) from jsonb_array_elements(j->'requirements') x where x->>'text' like 'Required safety checklists%' and not (x->>'parked')::boolean) <> 1 then raise exception 'FAIL 8c'; end if;

  -- 9: reopen, clear, and who signs off
  perform pg_temp.be(al);
  perform bonus_signoff(fin, prev, false);
  perform bonus_mark(r1, loc, prev, null, null);
  if exists (select 1 from bonus_marks where requirement_id = r1 and period = prev) then raise exception 'FAIL 9'; end if;
  perform pg_temp.be(sup);
  perform bonus_department_save(fin, array[deb], '', '');
  perform pg_temp.be(al);
  perform pg_temp.fails(format('select bonus_signoff(%L,%L,true)', fin, prev), '%own department%', '9b');
  perform pg_temp.be(sup);
  if other is not null then
    perform pg_temp.fails(format('select bonus_department_save(%L,%L,%L,%L)', fin, array[other], '', ''), '%not found%', '9c');
  end if;

  -- 10: nobody signed out can call any of it
  if has_function_privilege('anon', 'public.bonus_month(date)', 'execute')
    or has_function_privilege('authenticated', 'public.bonus__can_review(uuid)', 'execute') then raise exception 'FAIL 10'; end if;

  raise exception 'ALL PASS';
end $$;
rollback;
