-- MSA Transcripts, W.A.S.H. grades (0273): who can read msa_pitch_grades and the
-- W.A.S.H. dashboard (the same people as msa_recordings), that only the service role
-- runs the grading queue and save, and that the queue skips graded recordings.
--
-- One transaction that always rolls back. A failure raises "FAIL n: ...", a clean run
-- ends by raising "ALL PASS". Needs msa_recordings filled (msa-transcripts-sync).
-- Impersonates users the way PostgREST does.
--
--   sql.sh supabase/tests/msa_pitch_grades_rls.sql

begin;
set local statement_timeout = '60s';

select set_config('t.acct', '54f3e299-1f61-4ed2-9921-3d02160b72e6', true);
select set_config('t.mgr', (select id::text from public.users where account_id = current_setting('t.acct')::uuid and role = 'manager' and lower(email) <> 'kevan@washlyfe.com' order by id limit 1), true);
select set_config('t.owner', (select id::text from public.users where account_id = current_setting('t.acct')::uuid and role = 'owner' and lower(email) <> 'kevan@washlyfe.com' order by id limit 1), true);

-- Three graded conversations from the last week, written as the service role would.
insert into public.msa_pitch_grades (recording_id, account_id, status, script, model, words, gradeable, customer, welcome, answer, support, hook, hook_points, quotes, note)
select r.id, r.account_id, 'graded', 'test', 'test', r.word_count, true, 'new', 'done', 'partial', 'missed', 'done', '{promo_price}', '{}'::jsonb, 'test'
from public.msa_recordings r
where r.account_id = current_setting('t.acct')::uuid and r.kind in ('retail', 'membership_sale') and r.transcribed and r.local_date >= current_date - 6
  and not exists (select 1 from public.msa_pitch_grades g where g.recording_id = r.id)
order by r.local_at desc
limit 3;
select set_config('t.n', (select count(*)::text from public.msa_pitch_grades where account_id = current_setting('t.acct')::uuid), true);
select set_config('t.test_ids', (select string_agg(recording_id, ',') from public.msa_pitch_grades where script = 'test'), true);

do $$ begin
  if coalesce(array_length(string_to_array(current_setting('t.test_ids'), ','), 1), 0) <> 3 then raise exception 'FAIL 0: could not set up three test grades'; end if;
  -- The queue leaves graded recordings alone.
  if exists (select 1 from public.msa_pitch_queue(current_date - 6, 100000) q where q.id = any (string_to_array(current_setting('t.test_ids'), ','))) then
    raise exception 'FAIL 1: the queue sends a recording that is already graded';
  end if;
end $$;

-- 2. An Admin reads every grade, and the dashboard counts them, quickly.
select set_config('request.jwt.claims', json_build_object('sub', current_setting('t.owner'), 'role', 'authenticated', 'email', 'not-kevan@example.com')::text, true);
set local role authenticated;
do $$
declare t0 timestamptz := clock_timestamp(); d jsonb; ms numeric;
begin
  if (select count(*) from public.msa_pitch_grades) <> current_setting('t.n')::int then raise exception 'FAIL 2: an Admin does not see every grade'; end if;
  d := public.msa_pitch_dashboard(current_date - 30, current_date);
  ms := extract(epoch from clock_timestamp() - t0) * 1000;
  if (d->'totals'->>'graded')::int < 3 then raise exception 'FAIL 3: the dashboard misses the test grades'; end if;
  if (d->'steps'->'support'->>'missed')::int < 3 then raise exception 'FAIL 4: step counts are off'; end if;
  if ms > 5000 then raise exception 'FAIL 5: 30-day W.A.S.H. dashboard took % ms', round(ms); end if;
end $$;
-- Only the service role grades.
do $$ begin
  begin
    perform public.msa_pitch_queue(current_date, 1);
    raise exception 'FAIL 6: a signed-in user can run the grading queue';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.msa_pitch_save('[]'::jsonb);
    raise exception 'FAIL 7: a signed-in user can save grades';
  exception when insufficient_privilege then null;
  end;
  begin
    perform 1 from public.msa_pitch_batches limit 1;
    raise exception 'FAIL 8: a signed-in user can read the batch log';
  exception when insufficient_privilege then null;
  end;
end $$;
reset role;

-- 3. A manager sees no grades until the super admin grants the page.
select set_config('request.jwt.claims', json_build_object('sub', current_setting('t.mgr'), 'role', 'authenticated', 'email', 'not-kevan@example.com')::text, true);
set local role authenticated;
do $$ begin
  if (select count(*) from public.msa_pitch_grades) <> 0 then raise exception 'FAIL 9: a manager can read grades'; end if;
  if (public.msa_pitch_dashboard(current_date - 30, current_date)->'totals'->>'graded')::int <> 0 then raise exception 'FAIL 10: the dashboard leaks to a manager'; end if;
end $$;
reset role;
insert into public.page_access (account_id, user_id, page, allowed)
values (current_setting('t.acct')::uuid, current_setting('t.mgr')::uuid, '/app/msa-transcripts', true);
set local role authenticated;
do $$ begin
  if (select count(*) from public.msa_pitch_grades) <> current_setting('t.n')::int then raise exception 'FAIL 11: a page grant does not open the grades'; end if;
end $$;
reset role;

-- 4. Anonymous callers can't touch the grades.
set local role anon;
do $$ begin
  begin
    perform 1 from public.msa_pitch_grades limit 1;
    raise exception 'FAIL 12: anon can read msa_pitch_grades';
  exception when insufficient_privilege then null;
  end;
end $$;
reset role;

do $$ begin raise exception 'ALL PASS'; end $$;
rollback;
