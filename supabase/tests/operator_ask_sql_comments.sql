-- Operator AI's SQL tool takes queries that open with comments or end on one
-- (migration 0268), including the exact queries refused on 2026-12-01, and still
-- refuses everything it refused before. Throwaway logins, rolled back: the final
-- exception carries the results.
do $$
declare
  acct uuid := '54f3e299-1f61-4ed2-9921-3d02160b72e6';
  all_sites uuid[];
  mgr uuid := gen_random_uuid();
  disp uuid := gen_random_uuid();
  fails text[] := '{}';
  passed int := 0;
  r jsonb;
  q text;
begin
  select array_agg(id) into all_sites from public.locations where account_id = acct and not archived;
  insert into auth.users (id, email, instance_id, aud, role) values
    (mgr, 'rollback-cmt-mgr@example.invalid', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated'),
    (disp, 'rollback-cmt-disp@example.invalid', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated');
  insert into public.users (id, account_id, location_ids, role, role_category, name, email) values
    (mgr, acct, all_sites, 'manager', null, 'Rollback Manager', 'rollback-cmt-mgr@example.invalid'),
    (disp, acct, all_sites, 'manager', 'corporate_display', 'Rollback Display', 'rollback-cmt-disp@example.invalid');

  execute 'set local role authenticated';
  perform set_config('request.jwt.claims', json_build_object('sub', mgr, 'role', 'authenticated')::text, true);

  -- 1-9. Answers (one row each), comments or not.
  foreach q in array array[
    E'-- Check what house accounts exist at MW19 at all\nSELECT name FROM locations LIMIT 1',
    E'-- Check all categories in fleet_people to understand structure\nselect name from locations order by name limit 1',
    E'\n  -- first note\n  -- second note\nselect name from locations limit 1',
    E'/* a block note */ select name from locations limit 1',
    E'/* multi\n line */\n-- and a line\nWITH a AS (select name from locations limit 1) select * from a',
    E'-- step 1; then step 2\nselect name from locations limit 1',
    E'select name from locations limit 1 -- one row',
    E'select name -- the site\nfrom locations limit 1',
    E'-- note\nselect name from locations limit 1;\n'
  ] loop
    begin
      r := public.operator_ask_sql(q);
      if jsonb_array_length(r) = 1 then passed := passed + 1;
      else fails := fails || ('WRONG ROWS: ' || replace(q, E'\n', '\n')); end if;
    exception when others then
      fails := fails || ('REFUSED: ' || replace(q, E'\n', '\n') || ' -> ' || sqlerrm);
    end;
  end loop;

  -- 10-19. Still refused.
  foreach q in array array[
    E'-- just a note',
    E'-- note\n',
    E'-- note\nupdate locations set name = name',
    E'/* select */ delete from locations',
    E'/* unclosed select name from locations',
    E'/* outer /* inner */ */ select 1 as x',
    E'-- note\nselect 1 as x; drop table locations',
    E'-- note\nwith x as (delete from locations returning *) select * from x',
    E'select 1 as x\n-- ; \n; select 2',
    E'--\nselect 1 as x /* ) sub limit 1000) t; drop table locations; -- */'
  ] loop
    begin
      r := public.operator_ask_sql(q);
      fails := fails || ('NOT REFUSED: ' || replace(q, E'\n', '\n'));
    exception when others then
      passed := passed + 1;
    end;
  end loop;

  -- 20-22. The shared office login: a leading note is fine, but pay stays out and a
  -- comment inside the query is still refused.
  perform set_config('request.jwt.claims', json_build_object('sub', disp, 'role', 'authenticated')::text, true);
  begin
    r := public.operator_ask_sql(E'-- site names\nselect name from locations limit 1');
    if jsonb_array_length(r) = 1 then passed := passed + 1; else fails := fails || 'display: wrong rows'::text; end if;
  exception when others then
    fails := fails || ('display refused a leading note -> ' || sqlerrm);
  end;
  foreach q in array array[
    E'-- rates\nselect hourly_rate from employees',
    E'select hourly/**/_rate from employees'
  ] loop
    begin
      r := public.operator_ask_sql(q);
      fails := fails || ('DISPLAY NOT REFUSED: ' || replace(q, E'\n', '\n'));
    exception when others then
      if sqlerrm ~ 'cannot read' then passed := passed + 1;
      else fails := fails || ('DISPLAY WRONG ERROR: ' || replace(q, E'\n', '\n') || ' -> ' || sqlerrm); end if;
    end;
  end loop;

  execute 'reset role';
  raise exception 'RESULT passed=% of 22 FAILS=%', passed, fails;
end $$;
