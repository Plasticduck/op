-- Official / Unofficial on Site Audit NEW (0315): asked before submit, locked after, and only
-- official audits reach bonus_month. Rolled back; success ends with ALL PASS.
begin;
alter table public.site_audits_v2 disable trigger site_audits_v2_no_old_form; -- these cover the old form, which nobody can start now (0317)
do $t$
declare k uuid; acct uuid:='54f3e299-1f61-4ed2-9921-3d02160b72e6'; l uuid; a uuid; b uuid; n0 int; n int; j jsonb;
begin
 select id into k from public.users where lower(email)='kevan@washlyfe.com'; select id into l from public.locations where account_id=acct and name='MW07';
 perform set_config('request.jwt.claims', json_build_object('sub',k,'role','authenticated','email','kevan@washlyfe.com')::text,true); set local role authenticated;
 n0 := jsonb_array_length(coalesce(to_jsonb(public.bonus_month(date_trunc('month',now() at time zone 'America/Chicago')::date))->'audits','[]'::jsonb));
 insert into public.site_audits_v2(form_version,account_id,location_id,auditor_id,auditor_name,official) values (2,acct,l,k,'T',true) returning id into a;
 insert into public.site_audits_v2(form_version,account_id,location_id,auditor_id,auditor_name) values (2,acct,l,k,'T') returning id into b;
 begin update public.site_audits_v2 set status='submitted',score=100,grade='A',safety_failed=false where id=b; raise exception 'FAIL: submitted without a type'; exception when check_violation then null; end;
 update public.site_audits_v2 set official=false where id=b; get diagnostics n=row_count; if n<>1 then raise exception 'FAIL: draft type not changeable'; end if;
 update public.site_audits_v2 set status='submitted',score=100,grade='A',safety_failed=false where id in (a,b); get diagnostics n=row_count; if n<>2 then raise exception 'FAIL: submit %',n; end if;
 j := to_jsonb(public.bonus_month(date_trunc('month',now() at time zone 'America/Chicago')::date))->'audits';
 if jsonb_array_length(j)<>n0+1 or not j::text like '%'||a||'%' or j::text like '%'||b||'%' then raise exception 'FAIL: bonus sees % (was %)',jsonb_array_length(j),n0; end if;
 begin update public.site_audits_v2 set official=true where id=b; get diagnostics n=row_count; exception when others then n:=0; end; if n<>0 then raise exception 'FAIL: changed after submit'; end if;
 insert into public.site_audits_v2(form_version,account_id,location_id,auditor_id,auditor_name) values (1,acct,l,k,'T') returning id into a;
 update public.site_audits_v2 set status='submitted',score=100,grade='A',safety_failed=false where id=a; get diagnostics n=row_count; if n<>1 then raise exception 'FAIL: live form'; end if;
 j := to_jsonb(public.bonus_month(date_trunc('month',now() at time zone 'America/Chicago')::date))->'audits';
 if j::text like '%'||a||'%' then raise exception 'FAIL: bonus sees a live audit'; end if;
 reset role;
end $t$; select 'ALL PASS' r;
rollback;
