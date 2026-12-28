-- Operations - Admin by level (0320): Managers, store logins and below read no violations (nor
-- their files) and no GM bonus records; everyone above reads what they did; a page grant opens
-- one page for one person. Changes nothing.
begin;
do $$
declare acct uuid := '54f3e299-1f61-4ed2-9921-3d02160b72e6'; r record; v int; f int; b int; tv int; tf int; gr uuid; seen int := 0; up boolean;
begin
  select count(*) into tv from public.site_violations where account_id = acct;
  select count(*) into tf from public.ops_attachments where account_id = acct and entity_type = 'violation';
  if tv = 0 or tf = 0 then raise exception 'FAIL 0: nothing to test with'; end if;
  select id into gr from public.users where account_id = acct and role = 'manager' and role_category is null and cardinality(location_ids) > 1 order by email limit 1;
  delete from public.page_access where user_id = gr and page in ('/app/violations', '/app/bonuses');
  insert into public.page_access (account_id, user_id, page, allowed) values (acct, gr, '/app/violations', true);
  for r in select id, email, role, coalesce(role_category, role) lvl, location_ids[1] as site from public.users where account_id = acct loop
    up := r.lvl in ('owner', 'regional_manager', 'executive', 'finance');
    perform set_config('request.jwt.claims', json_build_object('sub', r.id, 'role', 'authenticated')::text, true);
    set local role authenticated;
    select count(*) into v from public.site_violations;
    select count(*) into f from public.ops_attachments where entity_type = 'violation';
    select (select count(*) from public.gm_bonus_months) + (select count(*) from public.gm_bonus_base) into b;
    if (up or r.id = gr) and (v <> tv or f <> tf) then raise exception 'FAIL 1: % (%) reads % of % violations, % of % files', r.email, r.lvl, v, tv, f, tf; end if;
    if not up and r.id <> gr and v + f > 0 then raise exception 'FAIL 2: % (%) still reads % violations, % files', r.email, r.lvl, v, f; end if;
    if up and b = 0 then raise exception 'FAIL 3: % (%) lost the bonus records', r.email, r.lvl; end if;
    if not up and b > 0 then raise exception 'FAIL 4: % (%) still reads bonus records', r.email, r.lvl; end if;
    if not up and r.id <> gr and r.site is not null then
      begin
        insert into public.site_violations (account_id, location_id, violation_type, description) values (acct, r.site, 'x', 'x');
        raise exception 'FAIL 5: % added a violation', r.email;
      exception when insufficient_privilege then null; end;
    end if;
    reset role;
    seen := seen + 1;
  end loop;
  raise exception 'ALL PASS (% logins)', seen;
end $$;
rollback;
