-- Site Audits by level (0319): Managers and store logins see nothing of it, Regional Managers,
-- Executives and Admins do, and a page grant opens it for one person. Changes nothing.
begin;
do $$
declare acct uuid := '54f3e299-1f61-4ed2-9921-3d02160b72e6'; r record; v2 int; old int; att int; ph int; oth int; can boolean; loc uuid;
  ex uuid; gr uuid; tot_old int; tot_att int; seen int := 0;
begin
  select count(*) into tot_old from public.site_audits where account_id = acct;
  select count(*) into tot_att from public.ops_attachments where account_id = acct and entity_type = 'audit';
  -- One plain Manager becomes an Executive and another gets the page.
  select id into ex from public.users where account_id = acct and role = 'manager' and role_category is null and cardinality(location_ids) > 1 order by email limit 1;
  select id into gr from public.users where account_id = acct and role = 'manager' and role_category is null and cardinality(location_ids) > 1 and id <> ex order by email limit 1;
  update public.users set role_category = 'executive' where id = ex;
  delete from public.page_access where user_id = gr and page = '/app/site-audits';
  insert into public.page_access (account_id, user_id, page, allowed) values (acct, gr, '/app/site-audits', true);
  for r in select id, email, coalesce(role_category, role) lvl, location_ids[1] as site, coalesce(role_category, role) in ('owner', 'regional_manager', 'executive') or id = gr as want
           from public.users where account_id = acct loop
    perform set_config('request.jwt.claims', json_build_object('sub', r.id, 'role', 'authenticated')::text, true);
    set local role authenticated;
    can := public.site_audit_v2_can_use();
    select count(*) into v2 from public.site_audits_v2;
    select count(*) into old from public.site_audits;
    select count(*) into att from public.ops_attachments where entity_type = 'audit';
    select count(*) into oth from public.ops_attachments where entity_type <> 'audit';
    select count(*) into ph from storage.objects where bucket_id = 'site-audit-photos';
    if can is distinct from r.want then raise exception 'FAIL 1: % (%) can use = %', r.email, r.lvl, can; end if;
    if r.want and (v2 = 0 or old <> tot_old or att <> tot_att or ph = 0) then
      raise exception 'FAIL 2: % (%) lost audits: %, %, %, %', r.email, r.lvl, v2, old, att, ph; end if;
    if not r.want and v2 + old + att + ph > 0 then
      raise exception 'FAIL 3: % (%) still sees %, %, %, %', r.email, r.lvl, v2, old, att, ph; end if;
    if not r.want and r.site is not null then
      begin
        insert into public.site_audits_v2 (account_id, location_id, form_version, official) values (acct, r.site, 2, true);
        raise exception 'FAIL 4: % started an audit', r.email;
      exception when insufficient_privilege then null; end;
    end if;
    reset role;
    seen := seen + 1;
  end loop;
  raise exception 'ALL PASS (% logins)', seen;
end $$;
rollback;
