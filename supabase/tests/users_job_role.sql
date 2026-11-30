-- Employee role on the Team page (migration 0266): Admins set anyone's, only the
-- listed roles are accepted, and a non-Admin can't set someone else's. Throwaway
-- logins; the final exception carries the results, so nothing is kept.
do $$
declare
  acct uuid := '54f3e299-1f61-4ed2-9921-3d02160b72e6';
  admin_id uuid := gen_random_uuid();
  mgr_id uuid := gen_random_uuid();
  emp_id uuid := gen_random_uuid();
  fails text[] := '{}';
  passed int := 0;
  n int;
  got text;
  r text;
begin
  insert into auth.users (id, email, instance_id, aud, role) values
    (admin_id, 'rollback-jr-admin@example.invalid', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated'),
    (mgr_id, 'rollback-jr-mgr@example.invalid', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated'),
    (emp_id, 'rollback-jr-emp@example.invalid', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated');
  insert into public.users (id, account_id, location_ids, role, name, email) values
    (admin_id, acct, '{}', 'owner', 'Rollback Admin', 'rollback-jr-admin@example.invalid'),
    (mgr_id, acct, '{}', 'manager', 'Rollback Manager', 'rollback-jr-mgr@example.invalid'),
    (emp_id, acct, '{}', 'employee', 'Rollback Employee', 'rollback-jr-emp@example.invalid');

  execute 'set local role authenticated';

  -- An Admin sets every listed role on someone else, and clears it.
  perform set_config('request.jwt.claims', json_build_object('sub', admin_id, 'role', 'authenticated')::text, true);
  foreach r in array array['GM', 'AGM', 'Supervisor', 'Tunnel Captain', 'MSA', 'Prep', 'QC'] loop
    update public.users set job_role = r where id = emp_id;
    select job_role into got from public.users where id = emp_id;
    if got = r then passed := passed + 1; else fails := fails || ('admin could not set ' || r); end if;
  end loop;
  update public.users set job_role = null where id = emp_id;
  select job_role into got from public.users where id = emp_id;
  if got is null then passed := passed + 1; else fails := fails || 'admin could not clear it'::text; end if;

  -- Anything else is refused.
  begin
    update public.users set job_role = 'Manager' where id = emp_id;
    fails := fails || 'unlisted role accepted'::text;
  exception when others then passed := passed + 1;
  end;

  -- A manager can't set someone else's.
  perform set_config('request.jwt.claims', json_build_object('sub', mgr_id, 'role', 'authenticated')::text, true);
  update public.users set job_role = 'GM' where id = emp_id;
  get diagnostics n = row_count;
  if n = 0 then passed := passed + 1; else fails := fails || 'manager set another person''s role'::text; end if;

  execute 'reset role';
  raise exception 'RESULT passed=% of 10 FAILS=%', passed, fails;
end $$;
