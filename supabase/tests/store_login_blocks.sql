-- New Mighty Wash store logins start without Violations and Uniforms (0314, 0318): accepts an
-- invitation for a store, a manager of two sites and a Regional Manager. Changes nothing.
begin;
do $$
declare inv public.invitations; uid uuid; n int; k int := 0;
  acct uuid := '54f3e299-1f61-4ed2-9921-3d02160b72e6'; owner_id uuid; sites uuid[];
begin
  select id into owner_id from public.users where account_id = acct and role = 'owner' limit 1;
  select array_agg(id) into sites from (select id from public.locations where account_id = acct limit 2) l;
  insert into public.invitations (account_id, invited_by, email, role, role_category, location_ids, name) values
    (acct, owner_id, 'zz-store@example.com', 'manager', null, sites[1:1], 'ZZ Store'),
    (acct, owner_id, 'zz-two@example.com', 'manager', null, sites, 'ZZ Two'),
    (acct, owner_id, 'zz-rm@example.com', 'manager', 'regional_manager', sites[1:1], 'ZZ RM');
  for inv in select * from public.invitations where account_id = acct and status = 'pending' and expires_at > now()
      and (email like 'zz-%@example.com' or email ~* '^mw[0-9]+@mighty-wash\.com$') loop
    select id into uid from auth.users where lower(email) = lower(inv.email);
    if uid is null then
      uid := gen_random_uuid();
      insert into auth.users (id, email) values (uid, inv.email);
    end if;
    perform public.admin_accept_invitation(inv.token, uid, null);
    select count(*) into n from public.page_access where user_id = uid and not allowed and page in ('/app/violations', '/app/uniforms');
    if inv.email in ('zz-two@example.com', 'zz-rm@example.com') then
      if n <> 0 then raise exception 'FAIL: % was blocked', inv.email; end if;
    elsif n <> 2 then raise exception 'FAIL: % has % of 2 blocks', inv.email, n;
    else k := k + 1; end if;
  end loop;
  select count(*) into n from public.users u where u.account_id = acct and u.role = 'manager' and u.role_category is null
    and cardinality(u.location_ids) = 1 and not exists (select 1 from public.page_access p where p.user_id = u.id and p.page = '/app/uniforms');
  if n <> 0 then raise exception 'FAIL: % store logins without a Uniforms setting', n; end if;
  raise exception 'ALL PASS (% store sign-ups)', k;
end $$;
rollback;
