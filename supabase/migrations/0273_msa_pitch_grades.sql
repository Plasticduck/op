-- MSA Transcripts: each opportunity conversation graded against the W.A.S.H. sales
-- pitch (Welcome, Answer, Support, Hook), the standard in "New sales pitch
-- standardization (4 step sales pitch)", Dec 2026. msa-pitch-grade sends the
-- transcripts to Claude (Sonnet 5.5) as Message Batches and writes one row per
-- recording here. Graded: paying wash customers and membership sales recorded from
-- 2026-11-01 on (GRADE_FROM in msa-pitch-grade/rubric.ts). The cron is 0274.
--
-- A step is done / partial / missed, or unclear when that part of the conversation
-- isn't on the recording. gradeable is false when too little was recorded or the
-- customer is already a member (the pitch doesn't apply); those stay out of the rates.
-- status: queued (sent, waiting on the batch), graded, failed (the model refused or
-- answered with something that isn't a grade; not retried).
--
-- Readable by the same people as msa_recordings (msa_transcripts_reader, 0272). Only
-- the service role writes.

create table if not exists public.msa_pitch_grades (
  recording_id  text primary key references public.msa_recordings(id) on delete cascade,
  account_id    uuid not null references public.accounts(id) on delete cascade,
  status        text not null check (status in ('queued', 'graded', 'failed')),
  batch_id      text,
  script        text not null,                   -- rubric version (SCRIPT in rubric.ts)
  model         text,                            -- null when too short to send
  words         int not null default 0,          -- msa_recordings.word_count when sent; a change regrades
  gradeable     boolean,
  not_gradeable text check (not_gradeable in ('too_little', 'member')),
  customer      text check (customer in ('new', 'returning', 'member', 'unknown')),
  welcome       text check (welcome in ('done', 'partial', 'missed', 'unclear')),
  answer        text check (answer in ('done', 'partial', 'missed', 'unclear')),
  support       text check (support in ('done', 'partial', 'missed', 'unclear')),
  hook          text check (hook in ('done', 'partial', 'missed', 'unclear')),
  hook_points   text[] not null default '{}',
  quotes        jsonb not null default '{}'::jsonb,   -- {welcome, answer, support, hook}: the line that shows it
  note          text,                                 -- one line of coaching
  error         text,
  graded_at     timestamptz not null default now()
);

create index if not exists msa_pitch_grades_queued_idx on public.msa_pitch_grades (batch_id) where status = 'queued';

alter table public.msa_pitch_grades enable row level security;
revoke all on public.msa_pitch_grades from anon;

drop policy if exists msa_pitch_grades_read on public.msa_pitch_grades;
create policy msa_pitch_grades_read on public.msa_pitch_grades
  for select to authenticated
  using (account_id = (select public.auth_account_id()) and (select public.msa_transcripts_reader()));

-- One row per Message Batch sent, with what it cost. Service role only.
create table if not exists public.msa_pitch_batches (
  id          text primary key,                  -- Anthropic message batch id
  status      text not null default 'in_progress' check (status in ('in_progress', 'ended', 'lost')),
  model       text not null,
  script      text not null,
  requested   int not null,
  graded      int,
  failed      int,
  retried     int,
  usage       jsonb,                             -- summed tokens: input, output, cache_read, cache_write
  usd         numeric(10, 2),
  error       text,
  created_at  timestamptz not null default now(),
  ended_at    timestamptz
);
alter table public.msa_pitch_batches enable row level security;
revoke all on public.msa_pitch_batches from anon, authenticated;

-- The next transcripts to grade: opportunities with a transcript since p_since that
-- have no grade, or whose transcript grew or shrank since it was graded. Newest first.
create or replace function public.msa_pitch_queue(p_since date, p_limit int)
returns table (id text, account_id uuid, word_count int, transcript text, segments jsonb)
language sql stable set search_path = public as $$
  select r.id, r.account_id, r.word_count, r.transcript, r.segments
  from public.msa_recordings r
  left join public.msa_pitch_grades g on g.recording_id = r.id
  where r.local_date >= p_since
    and r.kind in ('retail', 'membership_sale')
    and r.transcribed
    and (g.recording_id is null or (g.status <> 'queued' and g.words <> r.word_count))
  order by r.local_at desc, r.id
  limit p_limit
$$;

-- A batch's grades, written over their queued rows. p_rows: [{recording_id, status,
-- model, gradeable, not_gradeable, customer, welcome, answer, support, hook,
-- hook_points, quotes, note, error}]. Returns the rows written.
create or replace function public.msa_pitch_save(p_rows jsonb)
returns int
language plpgsql set search_path = public as $$
declare n int;
begin
  update public.msa_pitch_grades g set
    status = x.status, model = x.model, gradeable = x.gradeable, not_gradeable = x.not_gradeable,
    customer = x.customer, welcome = x.welcome, answer = x.answer, support = x.support, hook = x.hook,
    hook_points = coalesce(x.hook_points, '{}'), quotes = coalesce(x.quotes, '{}'::jsonb),
    note = x.note, error = x.error, graded_at = now()
  from jsonb_to_recordset(p_rows) as x(
    recording_id text, status text, model text, gradeable boolean, not_gradeable text, customer text,
    welcome text, answer text, support text, hook text, hook_points text[], quotes jsonb, note text, error text
  )
  where g.recording_id = x.recording_id;
  get diagnostics n = row_count;
  return n;
end $$;

revoke all on function public.msa_pitch_queue(date, int) from public, anon, authenticated;
revoke all on function public.msa_pitch_save(jsonb) from public, anon, authenticated;
grant execute on function public.msa_pitch_queue(date, int) to service_role;
grant execute on function public.msa_pitch_save(jsonb) to service_role;

-- The W.A.S.H. view in one call. Runs as the caller, so RLS decides what it sees.
-- Counts are over opportunity conversations with a transcript. A step's rate is done
-- over the conversations where that part was heard (not unclear); "complete" ones had
-- all four parts on the recording, and full W.A.S.H. (all four done) is over those.
create or replace function public.msa_pitch_dashboard(
  p_start date, p_end date, p_sites int[] default null, p_employee text default null
) returns jsonb
language sql stable security invoker set search_path = public as $$
  with r as materialized (
    select r.id, r.local_date, r.site_number, coalesce(r.employee_name, '(No employee)') as employee_name,
           r.kind = 'membership_sale' as sold, g.status, g.gradeable, g.not_gradeable,
           g.welcome, g.answer, g.support, g.hook, g.hook_points
    from public.msa_recordings r
    left join public.msa_pitch_grades g on g.recording_id = r.id
    where r.local_date between p_start and p_end
      and r.kind in ('retail', 'membership_sale')
      and r.transcribed
      and (p_sites is null or r.site_number = any (p_sites))
      and (p_employee is null or r.employee_name = p_employee)
  ),
  g as materialized (
    select r.*,
           (welcome = 'done')::int + (answer = 'done')::int + (support = 'done')::int + (hook = 'done')::int as steps,
           'unclear' not in (welcome, answer, support, hook) as complete
    from r where status = 'graded' and gradeable
  )
  select jsonb_build_object(
    'totals', jsonb_build_object(
      'opps_t', (select count(*) from r),
      'graded', (select count(*) from r where status = 'graded'),
      'waiting', (select count(*) from r where status is null or status = 'queued'),
      'failed', (select count(*) from r where status = 'failed'),
      'members', (select count(*) from r where status = 'graded' and not_gradeable = 'member'),
      'too_little', (select count(*) from r where status = 'graded' and not_gradeable = 'too_little'),
      'gradeable', (select count(*) from g),
      'complete', (select count(*) from g where complete),
      'full', (select count(*) from g where complete and steps = 4),
      'sold', (select count(*) from g where sold),
      'complete_sold', (select count(*) from g where complete and sold),
      'full_sold', (select count(*) from g where complete and steps = 4 and sold),
      'hook_tried', (select count(*) from g where hook in ('done', 'partial'))
    ),
    'steps', (
      select jsonb_object_agg(step, c) from (
        select s.step, jsonb_build_object(
          'done', count(*) filter (where s.v = 'done'), 'partial', count(*) filter (where s.v = 'partial'),
          'missed', count(*) filter (where s.v = 'missed'), 'unclear', count(*) filter (where s.v = 'unclear')) as c
        from g, lateral (values ('welcome', g.welcome), ('answer', g.answer), ('support', g.support), ('hook', g.hook)) s(step, v)
        group by s.step
      ) x
    ),
    'by_steps', coalesce((
      select jsonb_agg(x order by x.steps) from (
        select steps, count(*) as n, count(*) filter (where sold) as sold from g where complete group by steps
      ) x
    ), '[]'::jsonb),
    'hook_points', coalesce((select jsonb_object_agg(p, n) from (select p, count(*) as n from g, unnest(hook_points) p group by p) x), '{}'::jsonb),
    'by_day', coalesce((
      select jsonb_agg(d order by d.date) from (
        select local_date as date, count(*) as n,
               count(*) filter (where complete) as complete, count(*) filter (where complete and steps = 4) as full,
               count(*) filter (where hook = 'done') as h, count(*) filter (where hook <> 'unclear') as hc
        from g group by local_date
      ) d
    ), '[]'::jsonb),
    'by_employee', coalesce((
      select jsonb_agg(e order by e.n desc) from (
        select employee_name as name, array_agg(distinct site_number order by site_number) as sites,
               count(*) as n,
               count(*) filter (where welcome = 'done') as w, count(*) filter (where welcome <> 'unclear') as wc,
               count(*) filter (where answer = 'done') as a, count(*) filter (where answer <> 'unclear') as ac,
               count(*) filter (where support = 'done') as s, count(*) filter (where support <> 'unclear') as sc,
               count(*) filter (where hook = 'done') as h, count(*) filter (where hook <> 'unclear') as hc,
               count(*) filter (where complete) as complete, count(*) filter (where complete and steps = 4) as full,
               count(*) filter (where sold) as sold
        from g group by employee_name
      ) e
    ), '[]'::jsonb),
    'by_site', coalesce((
      select jsonb_agg(x order by x.site_number) from (
        select site_number, count(distinct employee_name) as employees, count(*) as n,
               count(*) filter (where welcome = 'done') as w, count(*) filter (where welcome <> 'unclear') as wc,
               count(*) filter (where answer = 'done') as a, count(*) filter (where answer <> 'unclear') as ac,
               count(*) filter (where support = 'done') as s, count(*) filter (where support <> 'unclear') as sc,
               count(*) filter (where hook = 'done') as h, count(*) filter (where hook <> 'unclear') as hc,
               count(*) filter (where complete) as complete, count(*) filter (where complete and steps = 4) as full,
               count(*) filter (where sold) as sold
        from g group by site_number
      ) x
    ), '[]'::jsonb),
    -- The first day with a grade anywhere, so the page can say where grading starts.
    'graded_from', (
      select min(r2.local_date) from public.msa_pitch_grades g2 join public.msa_recordings r2 on r2.id = g2.recording_id
      where g2.status = 'graded'
    )
  )
$$;
