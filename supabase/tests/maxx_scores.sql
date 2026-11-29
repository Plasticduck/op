-- Super Mighty Maxx's leaderboard (migrations 0260, 0261): the database dates every post itself,
-- the limit of 6 posts in 2 minutes per login holds whatever date a caller sends, a run sent again
-- with its id is a duplicate key, and the name rules take real names and refuse the words.
--
-- Runs entirely inside a transaction that is rolled back, so it leaves nothing behind. It posts as
-- the demo account's owner and manager the way PostgREST does (JWT claims + the authenticated role).
-- Any failure raises "FAIL n: ..." and aborts; success ends with ALL PASS.
--   sql.sh supabase/tests/maxx_scores.sql

begin;

select set_config('t.a', (select id::text from public.accounts where name = 'WashLyfe Demo'), true);
select set_config('t.owner', (select id::text from public.users where account_id = current_setting('t.a')::uuid and role = 'owner' limit 1), true);
select set_config('t.mgr', (select id::text from public.users where account_id = current_setting('t.a')::uuid and role = 'manager' limit 1), true);

do $$ begin
  if coalesce(current_setting('t.owner', true), '') = '' or coalesce(current_setting('t.mgr', true), '') = '' then
    raise exception 'FAIL 0: fixtures missing (need an owner and a manager in the demo account)';
  end if;
end $$;

-- ---- 1. The time is the server's -------------------------------------------------
select set_config('request.jwt.claims', json_build_object('sub', current_setting('t.owner'), 'role', 'authenticated')::text, true);
set local role authenticated;

insert into public.maxx_scores (name, score, level, created_at) values ('TEST INF', 100, 'mw01', 'infinity');
insert into public.maxx_scores (name, score, level, created_at) values ('TEST AHEAD', 100, 'mw01', '9999-12-31');
do $$ begin
  if exists (select 1 from public.maxx_scores
             where name in ('TEST INF', 'TEST AHEAD') and (not isfinite(created_at) or created_at > now() + interval '1 minute')) then
    raise exception 'FAIL 1: a caller chose created_at';
  end if;
end $$;

-- ---- 2. A run sent again with its id is a duplicate, not a second row ----------------
do $$
declare
  dup boolean := false;
begin
  insert into public.maxx_scores (id, name, score, level) values ('3f2b8a52-7c1e-4b8e-9d7a-2a6f1c0e5b11', 'TEST ID', 100, 'mw01');
  begin
    insert into public.maxx_scores (id, name, score, level) values ('3f2b8a52-7c1e-4b8e-9d7a-2a6f1c0e5b11', 'TEST ID', 100, 'mw01');
  exception when unique_violation then
    dup := true;
  end;
  if not dup then raise exception 'FAIL 2: a run sent twice with its id was stored twice'; end if;
end $$;

-- ---- 3. The limit holds with dates in the past ---------------------------------------
select set_config('request.jwt.claims', json_build_object('sub', current_setting('t.mgr'), 'role', 'authenticated')::text, true);
do $$
declare
  refused boolean := false;
begin
  for i in 1 .. 6 loop
    insert into public.maxx_scores (name, score, level, created_at) values ('TEST LIMIT', 100 + i, 'mw01', '-infinity');
  end loop;
  begin
    insert into public.maxx_scores (name, score, level, created_at) values ('TEST LIMIT', 200, 'mw01', '-infinity');
  exception when sqlstate 'P0001' then
    refused := true;
  end;
  if not refused then raise exception 'FAIL 3: a 7th post in 2 minutes went in (dated in the past)'; end if;
end $$;

-- ---- 4. Names (engine/names.ts keeps the same rules; scripts/maxx/tests/names.mjs has the long lists)
do $$
declare
  n text;
begin
  foreach n in array array['JAMES LUTHER', 'HARSHIT', 'YAMASHITA', 'JOSH ITO', 'ROWAN K.', 'RISHI T.', 'VAN DYKE',
                           'LAURA HOWARD', 'AMY DICKSON', 'MARI CONNOR', 'FRED SKINNER', 'PEPE NISHI', 'HANCOCK', 'B.D'] loop
    if not public.maxx_name_ok(n) then raise exception 'FAIL 4: a real name refused: %', n; end if;
  end loop;
  foreach n in array array['SHIIT', 'DUMBASS', 'NI99A', 'HIT1ER', '14 88', 'S1UT', 'WETBACK', 'PUTO', 'HIJO DE PUTA',
                           'WTF', '8---D', 'NI GGER', 'SH IT', 'JACK ASS', 'BIG A.S.S', 'MY A S S', 'SIEG HEIL'] loop
    if public.maxx_name_ok(n) then raise exception 'FAIL 5: an offensive name taken: %', n; end if;
  end loop;
end $$;

reset role;
select 'ALL PASS' as result;
rollback;
