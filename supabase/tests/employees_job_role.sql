-- Employee role for roster staff (migration 0267): Admins set it on a roster record,
-- only the listed roles are accepted, people without the site can't, a login takes the
-- roster role when the record is linked (never overwriting one it has, never across
-- companies), and a login's role follows onto its roster record. Throwaway rows; the
-- final exception carries the results, so nothing is kept.
do $$
declare
  acct uuid := '54f3e299-1f61-4ed2-9921-3d02160b72e6';
  loc uuid;
  other_acct uuid;
  admin_id uuid := gen_random_uuid();
  mgr_id uuid := gen_random_uuid();
  emp_user_id uuid := gen_random_uuid();
  new_login uuid := gen_random_uuid();
  has_role_login uuid := gen_random_uuid();
  other_login uuid := gen_random_uuid();
  roster uuid := gen_random_uuid();
  roster2 uuid := gen_random_uuid();
  roster3 uuid := gen_random_uuid();
  fails text[] := '{}';
  passed int := 0;
  n int;
  got text;
  r text;
begin
  select id into loc from public.locations
    where account_id = acct and not archived and it_scope is null order by name limit 1;
  select account_id into other_acct from public.locations where account_id <> acct limit 1;

  insert into auth.users (id, email, instance_id, aud, role) values
    (admin_id, 'rollback-ejr-admin@example.invalid', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated'),
    (mgr_id, 'rollback-ejr-mgr@example.invalid', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated'),
    (emp_user_id, 'rollback-ejr-emp@example.invalid', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated'),
    (new_login, 'rollback-ejr-new@example.invalid', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated'),
    (has_role_login, 'rollback-ejr-has@example.invalid', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated'),
    (other_login, 'rollback-ejr-other@example.invalid', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated');
  insert into public.users (id, account_id, location_ids, role, name, email, job_role) values
    (admin_id, acct, '{}', 'owner', 'Rollback Admin', 'rollback-ejr-admin@example.invalid', null),
    (mgr_id, acct, '{}', 'manager', 'Rollback Manager', 'rollback-ejr-mgr@example.invalid', null),
    (emp_user_id, acct, array[loc], 'employee', 'Rollback Employee', 'rollback-ejr-emp@example.invalid', null),
    (new_login, acct, array[loc], 'employee', 'Rollback New', 'rollback-ejr-new@example.invalid', null),
    (has_role_login, acct, array[loc], 'employee', 'Rollback Has', 'rollback-ejr-has@example.invalid', 'GM'),
    (other_login, other_acct, '{}', 'employee', 'Rollback Other', 'rollback-ejr-other@example.invalid', null);
  insert into public.employees (id, location_id, first_name, last_name, status) values
    (roster, loc, 'Rollback', 'Roster', 'active'),
    (roster2, loc, 'Rollback', 'Roster2', 'active'),
    (roster3, loc, 'Rollback', 'Roster3', 'active');

  execute 'set local role authenticated';

  -- 1-8. An Admin sets every listed role on a roster record, and clears it.
  perform set_config('request.jwt.claims', json_build_object('sub', admin_id, 'role', 'authenticated')::text, true);
  foreach r in array array['GM', 'AGM', 'Supervisor', 'Tunnel Captain', 'MSA', 'Prep', 'QC'] loop
    update public.employees set job_role = r where id = roster;
    select job_role into got from public.employees where id = roster;
    if got = r then passed := passed + 1; else fails := fails || ('admin could not set ' || r); end if;
  end loop;
  update public.employees set job_role = null where id = roster;
  select job_role into got from public.employees where id = roster;
  if got is null then passed := passed + 1; else fails := fails || 'admin could not clear it'::text; end if;

  -- 9. Anything else is refused.
  begin
    update public.employees set job_role = 'Manager' where id = roster;
    fails := fails || 'unlisted role accepted'::text;
  exception when others then passed := passed + 1;
  end;

  -- 10. A manager without the site can't set it.
  perform set_config('request.jwt.claims', json_build_object('sub', mgr_id, 'role', 'authenticated')::text, true);
  update public.employees set job_role = 'GM' where id = roster;
  get diagnostics n = row_count;
  if n = 0 then passed := passed + 1; else fails := fails || 'manager without the site set it'::text; end if;

  -- 11. An employee at the site can't either.
  perform set_config('request.jwt.claims', json_build_object('sub', emp_user_id, 'role', 'authenticated')::text, true);
  update public.employees set job_role = 'GM' where id = roster;
  get diagnostics n = row_count;
  if n = 0 then passed := passed + 1; else fails := fails || 'employee set a roster role'::text; end if;

  -- 12. Linking a roster record (as Convert to user does) gives a login with no role the roster role.
  perform set_config('request.jwt.claims', json_build_object('sub', admin_id, 'role', 'authenticated')::text, true);
  update public.employees set job_role = 'MSA' where id = roster;
  update public.employees set user_id = new_login where id = roster;
  select job_role into got from public.users where id = new_login;
  if got = 'MSA' then passed := passed + 1; else fails := fails || ('link did not carry the role, got ' || coalesce(got, 'null')); end if;

  -- 13. A login that already has a role keeps it.
  update public.employees set job_role = 'Prep' where id = roster2;
  update public.employees set user_id = has_role_login where id = roster2;
  select job_role into got from public.users where id = has_role_login;
  if got = 'GM' then passed := passed + 1; else fails := fails || ('link overwrote a set role, got ' || coalesce(got, 'null')); end if;

  -- 14. A login's role changed on the Team page follows onto its roster record.
  update public.users set job_role = 'QC' where id = new_login;
  select job_role into got from public.employees where id = roster;
  if got = 'QC' then passed := passed + 1; else fails := fails || ('roster record did not follow, got ' || coalesce(got, 'null')); end if;

  execute 'reset role';

  -- 15. Linking never reaches another company's login.
  update public.employees set job_role = 'AGM', user_id = other_login where id = roster3;
  select job_role into got from public.users where id = other_login;
  if got is null then passed := passed + 1; else fails := fails || 'link set another company''s login'::text; end if;

  raise exception 'RESULT passed=% of 15 FAILS=%', passed, fails;
end $$;
