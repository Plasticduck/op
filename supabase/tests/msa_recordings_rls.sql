-- MSA Transcripts: who can read msa_recordings and the dashboard (every Admin, plus
-- page grants, 0272), and that the read rule runs once per query (0271), not per row.
--
-- One transaction that always rolls back. A failure raises "FAIL n: ...", a clean run
-- ends by raising "ALL PASS". Needs msa_recordings filled (msa-transcripts-sync).
-- Impersonates users the way PostgREST does.
--
--   sql.sh supabase/tests/msa_recordings_rls.sql

begin;
set local statement_timeout = '60s';

select set_config('t.acct', '54f3e299-1f61-4ed2-9921-3d02160b72e6', true);
select set_config('t.kevan', (select id::text from public.users where lower(email) = 'kevan@washlyfe.com'), true);
select set_config('t.mgr', (select id::text from public.users where account_id = current_setting('t.acct')::uuid and role = 'manager' and lower(email) <> 'kevan@washlyfe.com' order by id limit 1), true);
select set_config('t.owner', (select id::text from public.users where account_id = current_setting('t.acct')::uuid and role = 'owner' and lower(email) <> 'kevan@washlyfe.com' order by id limit 1), true);
select set_config('t.total', (select count(*)::text from public.msa_recordings where account_id = current_setting('t.acct')::uuid), true);

do $$ begin
  if current_setting('t.total')::int = 0 then raise exception 'FAIL 0: msa_recordings is empty; run msa-transcripts-sync first'; end if;
end $$;

-- 1. kevan@washlyfe.com reads every row, and a month's dashboard is quick.
select set_config('request.jwt.claims', json_build_object('sub', current_setting('t.kevan'), 'role', 'authenticated', 'email', 'kevan@washlyfe.com')::text, true);
set local role authenticated;
do $$
declare t0 timestamptz := clock_timestamp(); d jsonb; ms numeric;
begin
  if (select count(*) from public.msa_recordings) <> current_setting('t.total')::int then raise exception 'FAIL 1: Kevan does not see every recording'; end if;
  d := public.msa_transcript_dashboard(current_date - 30, current_date);
  ms := extract(epoch from clock_timestamp() - t0) * 1000;
  if (d->'totals'->>'recorded')::int = 0 then raise exception 'FAIL 2: dashboard is empty for Kevan'; end if;
  if ms > 5000 then raise exception 'FAIL 3: 30-day dashboard took % ms (read rule running per row?)', round(ms); end if;
end $$;
reset role;

-- 2. Every Admin (owner) reads it too, with no grant (0272).
select set_config('request.jwt.claims', json_build_object('sub', current_setting('t.owner'), 'role', 'authenticated', 'email', 'not-kevan@example.com')::text, true);
set local role authenticated;
do $$ begin
  if current_setting('t.owner', true) = '' then raise exception 'FAIL 4: no second Admin to test with'; end if;
  if (select count(*) from public.msa_recordings) <> current_setting('t.total')::int then raise exception 'FAIL 4: another Admin does not see every recording'; end if;
  if (public.msa_transcript_dashboard(current_date - 30, current_date)->'totals'->>'recorded')::int = 0 then raise exception 'FAIL 5: dashboard is empty for another Admin'; end if;
end $$;
reset role;

-- 3. A manager sees nothing, until the super admin grants the page.
select set_config('request.jwt.claims', json_build_object('sub', current_setting('t.mgr'), 'role', 'authenticated', 'email', 'not-kevan@example.com')::text, true);
set local role authenticated;
do $$ begin
  if (select count(*) from public.msa_recordings) <> 0 then raise exception 'FAIL 6: a manager can read recordings'; end if;
end $$;
reset role;
insert into public.page_access (account_id, user_id, page, allowed)
values (current_setting('t.acct')::uuid, current_setting('t.mgr')::uuid, '/app/msa-transcripts', true);
set local role authenticated;
do $$ begin
  if (select count(*) from public.msa_recordings) <> current_setting('t.total')::int then raise exception 'FAIL 7: a page grant does not open the recordings'; end if;
end $$;
reset role;

-- 4. Anonymous callers can't touch the table.
set local role anon;
do $$ begin
  begin
    perform 1 from public.msa_recordings limit 1;
    raise exception 'FAIL 8: anon can read msa_recordings';
  exception when insufficient_privilege then null;
  end;
end $$;
reset role;

do $$ begin raise exception 'ALL PASS'; end $$;
rollback;
