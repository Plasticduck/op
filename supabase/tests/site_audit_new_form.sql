-- Site Audits on form 2 (0308, open to everyone with Site Audits since 0317): who sees, starts
-- and answers them, and nobody starts one on the old form.
-- Rolled back; success ends with ALL PASS.   q.sh supabase/tests/site_audit_new_form.sql

begin;

select set_config('t.kevan', (select id::text from public.users where lower(email) = 'kevan@washlyfe.com'), true);
select set_config('t.acct', (select account_id::text from public.users where id = current_setting('t.kevan')::uuid), true);
-- A site with a Regional Manager login, that RM, and another Admin.
select set_config('t.loc', (select location_id::text from public.site_audit_v2_rm_map(current_setting('t.acct')::uuid) where user_id is not null limit 1), true);
select set_config('t.rm', (select user_id::text from public.site_audit_v2_rm_map(current_setting('t.acct')::uuid) where location_id = current_setting('t.loc')::uuid), true);
select set_config('t.admin', (select id::text from public.users where account_id = current_setting('t.acct')::uuid and role = 'owner' and id <> current_setting('t.kevan')::uuid limit 1), true);

do $$ begin
  if coalesce(current_setting('t.rm', true), '') = '' or coalesce(current_setting('t.admin', true), '') = '' then raise exception 'FAIL 0: fixtures missing'; end if;
end $$;

create temp table t_ids (k text primary key, id uuid) on commit drop;
grant all on t_ids to authenticated;

-- ---- Kevan: start, save, submit ----
select set_config('request.jwt.claims', json_build_object('sub', current_setting('t.kevan'), 'role', 'authenticated')::text, true);
set local role authenticated;
do $$
declare r record; b jsonb;
begin
  insert into public.site_audits_v2 (account_id, location_id, form_version, answers)
  values (current_setting('t.acct')::uuid, current_setting('t.loc')::uuid, 2, '{"site.signage":{"value":"fail","comments":"faded","photos":[]}}') returning * into r;
  insert into t_ids values ('new', r.id);
  update public.site_audits_v2 set form_version = 1 where id = r.id returning * into r;
  if r.form_version <> 2 then raise exception 'FAIL 1: a draft changed forms'; end if;
  update public.site_audits_v2 set status = 'submitted', official = true, score = 96.875, grade = 'A', safety_failed = false where id = r.id returning * into r;
  if r.score <> 96.88 or r.review_status <> 'needs_attention' then raise exception 'FAIL 2: submit gave % %', r.score, r.review_status; end if;
  b := public.bonus_month(current_date);
  if not exists (select 1 from jsonb_array_elements(b->'audits') a where a->>'id' = r.id::text and a->>'form' = '2' and a->'ratings'->>'site.signage' = 'fail')
    then raise exception 'FAIL 3: Bonus NEW does not have it'; end if;
end $$;
reset role;

-- ---- Another Admin, then the site's Regional Manager: the same access as the old form (0317) ----
do $$
declare who text; n int; old int;
begin
  foreach who in array array['t.admin', 't.rm'] loop
    perform set_config('request.jwt.claims', json_build_object('sub', current_setting(who), 'role', 'authenticated')::text, true);
    set local role authenticated;
    select count(*) filter (where id = (select id from t_ids where k = 'new')), count(*) filter (where form_version = 1) into n, old from public.site_audits_v2;
    if n <> 1 then raise exception 'FAIL 4: % does not see the new audit', who; end if;
    if old = 0 then raise exception 'FAIL 5: % lost the old audits', who; end if;
    insert into public.site_audits_v2 (account_id, location_id, form_version, official) values (current_setting('t.acct')::uuid, current_setting('t.loc')::uuid, 2, true);
    begin
      insert into public.site_audits_v2 (account_id, location_id, form_version) values (current_setting('t.acct')::uuid, current_setting('t.loc')::uuid, 1);
      raise exception 'FAIL 7: % started one on the old form', who;
    exception when raise_exception then if sqlerrm not like 'Site Audits has a new form%' then raise; end if; end;
    reset role;
  end loop;
  -- The Regional Manager (still impersonated) can't delete it, and can save an answer.
  set local role authenticated;
  delete from public.site_audits_v2 where id = (select id from t_ids where k = 'new');
  get diagnostics n = row_count;
  if n <> 0 then raise exception 'FAIL 6: the RM deleted it'; end if;
  perform public.site_audit_v2_respond((select id from t_ids where k = 'new'), '{"site.signage":"x"}', '', false);
  reset role;
  -- A manager without that site sees nothing of it.
  for who in select id::text from public.users u where u.account_id = current_setting('t.acct')::uuid and u.role = 'manager' and not (current_setting('t.loc')::uuid = any(coalesce(u.location_ids, '{}'))) limit 3 loop
    perform set_config('request.jwt.claims', json_build_object('sub', who, 'role', 'authenticated')::text, true);
    set local role authenticated;
    select count(*) into n from public.site_audits_v2 where id = (select id from t_ids where k = 'new');
    if n <> 0 then raise exception 'FAIL 8: a manager of another site sees it'; end if;
    reset role;
  end loop;
end $$;

-- ---- Kevan: answers it as an Admin ----
select set_config('request.jwt.claims', json_build_object('sub', current_setting('t.kevan'), 'role', 'authenticated')::text, true);
set local role authenticated;
do $$
declare r record;
begin
  begin
    perform public.site_audit_v2_respond((select id from t_ids where k = 'new'), '{}', '', true);
    raise exception 'FAIL 10: completed with a red item unanswered';
  exception when raise_exception then if sqlerrm <> 'missing_responses' then raise; end if; end;
  perform public.site_audit_v2_respond((select id from t_ids where k = 'new'), '{"site.signage":"new sign ordered"}', '', true);
  select * into r from public.site_audits_v2 where id = (select id from t_ids where k = 'new');
  if r.review_status <> 'complete' or r.completed_role <> 'admin' or r.rm_responses->>'site.signage' is null then raise exception 'FAIL 11: not completed'; end if;
end $$;
reset role;

do $$ begin raise exception 'ALL PASS'; end $$;
rollback;
