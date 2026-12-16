-- The Safety track (S1, S2): a learner gets its questions without the answers, S2 can't
-- be signed until S1 is complete, and a leader checks off S1's hands-on skills.
--
-- One transaction that always rolls back. A failure raises "FAIL n: ...", a clean run
-- ends by raising "ALL PASS". Needs supabase/seed/academy_safety.sql loaded.
--
--   sql.sh supabase/tests/academy_safety.sql

begin;

select set_config('t.acct', '54f3e299-1f61-4ed2-9921-3d02160b72e6', true);
select set_config('t.mw01', (select id::text from public.locations where account_id = current_setting('t.acct')::uuid and name = 'MW01'), true);
select set_config('t.kevan', (select id::text from public.users where lower(email) = 'kevan@washlyfe.com'), true);
select set_config('t.ea', (select id::text from public.employees where location_id = current_setting('t.mw01')::uuid and status = 'active' order by id limit 1), true);

do $$
declare
  a uuid := current_setting('t.acct')::uuid;
  s1 uuid; s2 uuid;
begin
  select id into s1 from public.academy_levels where account_id = a and key = 's1';
  select id into s2 from public.academy_levels where account_id = a and key = 's2';
  if s1 is null or s2 is null then raise exception 'FAIL 0: load academy_safety.sql first'; end if;
  perform set_config('t.s1', s1::text, true);
  perform set_config('t.s2', s2::text, true);
  if (select t.key from public.academy_levels l join public.academy_tracks t on t.id = l.track_id where l.id = s1) <> 'safety' then
    raise exception 'FAIL 1: S1 is not in the Safety track';
  end if;
  if not exists (select 1 from public.academy_prereqs where level_id = s2 and requires_id = s1) then raise exception 'FAIL 2: S2 does not require S1'; end if;
  if (select count(*) from public.academy_lessons where level_id in (s1, s2) and active) <> 16 then raise exception 'FAIL 3: expected 16 lessons'; end if;
  if exists (select 1 from public.academy_lessons s where s.level_id in (s1, s2)
               and not exists (select 1 from public.academy_questions q where q.lesson_id = s.id)) then
    raise exception 'FAIL 4: a Safety lesson has no knowledge check';
  end if;
  perform set_config('t.s1_lessons', (
    select jsonb_object_agg(s.id, (select jsonb_object_agg(q.id, q.answer) from public.academy_questions q where q.lesson_id = s.id))::text
      from public.academy_lessons s where s.level_id = s1 and s.active), true);
  perform set_config('t.s1_scen', (select jsonb_object_agg(id, answer)::text from public.academy_questions where level_id = s1 and kind = 'scenario'), true);
  perform set_config('t.s1_assess', (select jsonb_object_agg(id, answer)::text from public.academy_questions where level_id = s1 and kind = 'assessment'), true);
  perform set_config('t.s1_skills', (select to_jsonb(skills)::text from public.academy_levels where id = s1), true);

  perform set_config('t.ldr', gen_random_uuid()::text, true);
  insert into auth.users (id, email, instance_id, aud, role)
  values (current_setting('t.ldr')::uuid, 'ldr@academy-safety-test.invalid', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated');
  insert into public.users (id, account_id, location_ids, role, name, email)
  values (current_setting('t.ldr')::uuid, a, array[current_setting('t.mw01')::uuid], 'manager', 'Test Leader', 'ldr@academy-safety-test.invalid');
end $$;

-- ---- A leader at MW01 trains a team member through S1 ---------------------------------------
select set_config('request.jwt.claims', json_build_object('sub', current_setting('t.ldr'), 'role', 'authenticated')::text, true);
set local role authenticated;
do $$
declare
  tl uuid; r jsonb; k text; v jsonb; n integer; sk text;
begin
  if not exists (select 1 from public.academy_tracks where key = 'safety') then raise exception 'FAIL 5: a manager cannot see the Safety track'; end if;
  select count(*) into n from public.academy_questions where level_id = current_setting('t.s1')::uuid;
  if n <> 0 then raise exception 'FAIL 6: a manager can read S1 answer keys'; end if;
  select count(*) into n from public.academy_level_questions(current_setting('t.s1')::uuid);
  if n < 40 then raise exception 'FAIL 7: S1 questions missing for the learner (%)', n; end if;

  tl := (public.academy_trainee(current_setting('t.ea')::uuid) ->> 'id')::uuid;
  perform set_config('t.tl', tl::text, true);

  begin
    perform public.academy_sign(tl, current_setting('t.s2')::uuid, 'Team Member', current_setting('t.mw01')::uuid, current_date, 'Test Leader', true);
    raise exception 'FAIL 8: S2 signed without S1';
  exception when others then
    if sqlerrm like 'FAIL%' then raise; end if;
    if sqlerrm not like '%S1 Safety%' then raise exception 'FAIL 9: wrong message: %', sqlerrm; end if;
  end;

  for k, v in select * from jsonb_each(current_setting('t.s1_lessons')::jsonb) loop
    r := public.academy_check_quiz(k::uuid, coalesce(v, '{}'::jsonb), tl);
    if not (r ->> 'done')::boolean then raise exception 'FAIL 10: S1 lesson % not done: %', k, r; end if;
  end loop;
  perform public.academy_submit(current_setting('t.s1')::uuid, 'scenarios', current_setting('t.s1_scen')::jsonb, tl);
  r := public.academy_submit(current_setting('t.s1')::uuid, 'assessment', current_setting('t.s1_assess')::jsonb, tl);
  if not (r ->> 'passed')::boolean then raise exception 'FAIL 11: S1 assessment not passed: %', r; end if;
  for sk in select * from jsonb_array_elements_text(current_setting('t.s1_skills')::jsonb) loop
    perform public.academy_check_skill(tl, current_setting('t.s1')::uuid, sk, true);
  end loop;
  perform public.academy_sign(tl, current_setting('t.s1')::uuid, 'Team Member', current_setting('t.mw01')::uuid, current_date, 'Test Leader', true);

  -- With S1 complete, S2 can be signed.
  perform public.academy_sign(tl, current_setting('t.s2')::uuid, 'Team Member', current_setting('t.mw01')::uuid, current_date, 'Test Leader', true);
end $$;
reset role;

-- ---- The Admin's team view: S1 complete, every skill checked --------------------------------
select set_config('request.jwt.claims', json_build_object('sub', current_setting('t.kevan'), 'role', 'authenticated')::text, true);
set local role authenticated;
do $$
declare row record;
begin
  select * into row from public.academy_team() where learner_id = current_setting('t.tl')::uuid;
  if row is null then raise exception 'FAIL 12: trainee missing from the team view'; end if;
  if not (row.levels -> 's1' ->> 'complete')::boolean then raise exception 'FAIL 13: S1 should be complete %', row.levels -> 's1'; end if;
  if (row.levels -> 's1' ->> 'skills_done')::integer <> 4 then raise exception 'FAIL 14: S1 skills %', row.levels -> 's1'; end if;
  if (row.levels -> 's2' ->> 'complete')::boolean then raise exception 'FAIL 15: S2 complete with no lessons done'; end if;
end $$;
reset role;

do $$ begin raise exception 'ALL PASS'; end $$;
