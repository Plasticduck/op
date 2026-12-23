-- Bonus NEW (/app/bonus-new): the minimum requirements every GM has to meet, by department.
--
-- How a month works:
--   Each department has a list of requirements. During the month, and after it, the people who
--   sign off for a department mark only the exceptions: a GM who did not meet one, or one that
--   is excused (or doesn't apply at that site). Both need a reason.
--   Once the month is over they sign the department off. That is what turns every unmarked
--   requirement into "met": until then nothing counts as met, so silence never passes anyone.
--   A signed-off month is locked. Reopening it is logged.
--   A GM with any requirement not met doesn't qualify for the month.
-- What Operator already records (violations, missed punches, GM hours, days with no cars, site
-- audits) is shown next to the requirement it bears on. It never marks anything by itself.
--
-- Read by the super admin and whoever they grant the page to. The list and who signs off are
-- changed by the super admin only. Every change goes through the functions below.

create table public.bonus_departments (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references public.accounts(id) on delete cascade,
  key text not null,
  name text not null,
  sort int not null default 0,
  -- Who signs off. They also need the page itself (Team > page access).
  reviewers uuid[] not null default '{}',
  reviewer_note text not null default '',
  open_question text not null default '',
  -- Violations page department whose reports belong here, and the types (null = all of them).
  violation_department text,
  violation_types text[],
  unique (account_id, key)
);

create table public.bonus_requirements (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references public.accounts(id) on delete cascade,
  department_id uuid not null references public.bonus_departments(id) on delete cascade,
  text text not null check (length(btrim(text)) between 1 and 500),
  detail text not null default '' check (length(detail) <= 1000),
  open_question text not null default '' check (length(open_question) <= 1000),
  -- What Operator shows beside it: 'violation:<type>', 'missed_punches', 'gm_hours', 'no_cars', 'audit:<section>'.
  checks text[] not null default '{}',
  sort int not null default 0,
  -- The months it counts for: from `starts` up to, not including, `ends`. No start = not on the list.
  starts date check (starts = date_trunc('month', starts)::date),
  ends date check (ends = date_trunc('month', ends)::date),
  created_at timestamptz not null default now()
);
create index bonus_requirements_department_idx on public.bonus_requirements (department_id);

create table public.bonus_marks (
  requirement_id uuid not null references public.bonus_requirements(id) on delete cascade,
  location_id uuid not null references public.locations(id) on delete cascade,
  period date not null check (period = date_trunc('month', period)::date),
  account_id uuid not null references public.accounts(id) on delete cascade,
  result text not null check (result in ('not_met', 'excused')),
  note text not null check (length(btrim(note)) between 1 and 1000),
  marked_by uuid references public.users(id) on delete set null,
  marked_by_name text not null default '',
  marked_at timestamptz not null default now(),
  primary key (requirement_id, location_id, period)
);
create index bonus_marks_period_idx on public.bonus_marks (account_id, period);

create table public.bonus_signoffs (
  department_id uuid not null references public.bonus_departments(id) on delete cascade,
  period date not null check (period = date_trunc('month', period)::date),
  account_id uuid not null references public.accounts(id) on delete cascade,
  signed_by uuid references public.users(id) on delete set null,
  signed_by_name text not null default '',
  signed_at timestamptz not null default now(),
  primary key (department_id, period)
);

-- Everything anyone changes, since it decides pay.
create table public.bonus_log (
  id bigint generated always as identity primary key,
  account_id uuid not null references public.accounts(id) on delete cascade,
  at timestamptz not null default now(),
  by_user uuid references public.users(id) on delete set null,
  by_name text not null default '',
  action text not null,
  details jsonb not null default '{}'::jsonb
);

-- ------------------------------------------------------------------ who may do what
create or replace function public.bonus_can_open() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(public.auth_is_super_admin() or public.auth_page_granted('/app/bonus-new'), false)
$$;

create or replace function public.bonus__can_review(p_department uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select public.bonus_can_open() and exists (
    select 1 from public.bonus_departments d
    where d.id = p_department and d.account_id = public.auth_account_id()
      and (public.auth_is_super_admin() or auth.uid() = any(d.reviewers)))
$$;

create or replace function public.bonus__log(p_action text, p_details jsonb) returns void
language sql security definer set search_path = public as $$
  insert into public.bonus_log (account_id, by_user, by_name, action, details)
  select u.account_id, u.id, coalesce(nullif(u.name, ''), u.email), p_action, p_details
  from public.users u where u.id = auth.uid()
$$;

alter table public.bonus_departments enable row level security;
alter table public.bonus_requirements enable row level security;
alter table public.bonus_marks enable row level security;
alter table public.bonus_signoffs enable row level security;
alter table public.bonus_log enable row level security;

create policy bonus_departments_read on public.bonus_departments for select to authenticated
  using (account_id = (select public.auth_account_id()) and (select public.bonus_can_open()));
create policy bonus_requirements_read on public.bonus_requirements for select to authenticated
  using (account_id = (select public.auth_account_id()) and (select public.bonus_can_open()));
create policy bonus_marks_read on public.bonus_marks for select to authenticated
  using (account_id = (select public.auth_account_id()) and (select public.bonus_can_open()));
create policy bonus_signoffs_read on public.bonus_signoffs for select to authenticated
  using (account_id = (select public.auth_account_id()) and (select public.bonus_can_open()));
create policy bonus_log_read on public.bonus_log for select to authenticated
  using (account_id = (select public.auth_account_id()) and (select public.auth_is_super_admin()));

-- ------------------------------------------------------------------ one month
-- The whole page for a month, with what Operator has on record for each site.
create or replace function public.bonus_month(p_period date) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_acct uuid := public.auth_account_id();
  v_from date := date_trunc('month', p_period)::date;
  v_to date := (date_trunc('month', p_period) + interval '1 month')::date;
  v_today date := (now() at time zone 'America/Chicago')::date;
  v_super boolean := public.auth_is_super_admin();
begin
  if v_acct is null or not public.bonus_can_open() then
    raise exception 'You do not have access to this page.';
  end if;
  return jsonb_build_object(
    'can_edit', v_super,
    'month_over', v_to <= v_today,
    'departments', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', d.id, 'key', d.key, 'name', d.name, 'reviewers', d.reviewers,
        'reviewer_names', coalesce((select jsonb_agg(coalesce(nullif(u.name, ''), u.email) order by u.name)
          from users u where u.id = any(d.reviewers) and u.account_id = v_acct), '[]'::jsonb),
        'reviewer_note', d.reviewer_note, 'open_question', d.open_question,
        'violation_department', d.violation_department, 'violation_types', d.violation_types,
        'can_review', v_super or auth.uid() = any(d.reviewers),
        'signed_by_name', s.signed_by_name, 'signed_at', s.signed_at) order by d.sort)
      from bonus_departments d
      left join bonus_signoffs s on s.department_id = d.id and s.period = v_from
      where d.account_id = v_acct), '[]'::jsonb),
    'requirements', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', r.id, 'department_id', r.department_id, 'text', r.text, 'detail', r.detail,
        'open_question', r.open_question, 'checks', r.checks, 'parked', r.starts is null) order by r.sort, r.created_at)
      from bonus_requirements r
      where r.account_id = v_acct
        and ((r.starts is null and r.ends is null) or (r.starts <= v_from and (r.ends is null or r.ends > v_from)))), '[]'::jsonb),
    'marks', coalesce((
      select jsonb_agg(jsonb_build_object(
        'requirement_id', m.requirement_id, 'location_id', m.location_id, 'result', m.result, 'note', m.note,
        'marked_by_name', m.marked_by_name, 'marked_at', m.marked_at))
      from bonus_marks m where m.account_id = v_acct and m.period = v_from), '[]'::jsonb),
    'violations', coalesce((
      select jsonb_agg(jsonb_build_object(
        'location_id', v.location_id, 'department', v.department, 'type', v.violation_type,
        'date', (v.reported_at at time zone 'America/Chicago')::date) order by v.reported_at)
      from site_violations v
      where v.account_id = v_acct
        and (v.reported_at at time zone 'America/Chicago')::date >= v_from
        and (v.reported_at at time zone 'America/Chicago')::date < v_to), '[]'::jsonb),
    -- Past days only: someone still clocked in today hasn't missed a punch.
    -- Hours themselves are left out: iSolved hours are limited to people with labor access.
    'labor', coalesce((
      select jsonb_agg(jsonb_build_object(
        'site', x.site_number, 'days', x.days, 'gm_days', x.gm_days, 'missed_punches', x.missed))
      from (
        select a.site_number, count(*) filter (where a.hours > 0) as days,
          count(*) filter (where a.gm_hours > 0) as gm_days, coalesce(sum(a.open_punches), 0) as missed
        from labor_actuals a
        where a.account_id = v_acct and a.date >= v_from and a.date < least(v_to, v_today)
        group by a.site_number) x), '[]'::jsonb),
    -- Days with a car count of zero. A day with no count at all is unknown, not closed.
    'no_cars', coalesce((
      select jsonb_agg(jsonb_build_object('site', x.site_number, 'days', x.days, 'dates', x.dates))
      from (
        select m.site_number, count(*) as days,
          coalesce(jsonb_agg(m.date order by m.date) filter (where
            coalesce(m.drb_cars, 0) - coalesce(m.drb_test_cars, 0) + coalesce(m.flex_cars, 0) <= 0
            and (m.drb_cars is not null or m.flex_cars is not null)
            and not exists (select 1 from labor_closures c where c.account_id = v_acct and c.date = m.date
              and (c.site_number is null or c.site_number = m.site_number))), '[]'::jsonb) as dates
        from site_daily_metrics m
        where m.account_id = v_acct and m.date >= v_from and m.date < least(v_to, v_today)
        group by m.site_number) x), '[]'::jsonb),
    -- The month's latest submitted site audit.
    'audits', coalesce((
      select jsonb_agg(jsonb_build_object('location_id', x.location_id, 'grade', x.grade, 'score', x.score,
        'failed', x.failed_sections, 'date', (x.submitted_at at time zone 'America/Chicago')::date))
      from (
        select distinct on (a.location_id) a.*
        from site_audits_v2 a
        where a.account_id = v_acct and a.status = 'submitted'
          and (a.submitted_at at time zone 'America/Chicago')::date >= v_from
          and (a.submitted_at at time zone 'America/Chicago')::date < v_to
        order by a.location_id, a.submitted_at desc) x), '[]'::jsonb)
  );
end $$;

-- ------------------------------------------------------------------ changes
-- p_result: 'not_met', 'excused', or null to clear the mark.
create or replace function public.bonus_mark(p_requirement uuid, p_location uuid, p_period date, p_result text, p_note text)
returns void language plpgsql security definer set search_path = public as $$
declare
  r public.bonus_requirements;
  v_old jsonb;
begin
  select * into r from bonus_requirements where id = p_requirement and account_id = public.auth_account_id();
  if r.id is null or not public.bonus__can_review(r.department_id) then
    raise exception 'You can only mark requirements for a department you sign off.';
  end if;
  if not exists (select 1 from locations where id = p_location and account_id = r.account_id) then
    raise exception 'That site was not found.';
  end if;
  if p_period is distinct from date_trunc('month', p_period)::date
     or r.starts is null or r.starts > p_period or (r.ends is not null and r.ends <= p_period) then
    raise exception 'That requirement is not on the list for this month.';
  end if;
  perform 1 from bonus_departments where id = r.department_id for update; -- one at a time with a sign-off
  if exists (select 1 from bonus_signoffs where department_id = r.department_id and period = p_period) then
    raise exception 'This department is signed off for the month. Reopen it to make changes.';
  end if;
  if p_result is not null and p_result not in ('not_met', 'excused') then
    raise exception 'Unknown result.';
  end if;
  if p_result is not null and length(btrim(coalesce(p_note, ''))) = 0 then
    raise exception 'Add a reason.';
  end if;
  select jsonb_build_object('result', result, 'note', note) into v_old from bonus_marks
    where requirement_id = p_requirement and location_id = p_location and period = p_period;
  if p_result is null then
    delete from bonus_marks where requirement_id = p_requirement and location_id = p_location and period = p_period;
  else
    insert into bonus_marks (requirement_id, location_id, period, account_id, result, note, marked_by, marked_by_name)
    select p_requirement, p_location, p_period, r.account_id, p_result, btrim(p_note), u.id, coalesce(nullif(u.name, ''), u.email)
    from users u where u.id = auth.uid()
    on conflict (requirement_id, location_id, period) do update
      set result = excluded.result, note = excluded.note, marked_by = excluded.marked_by,
          marked_by_name = excluded.marked_by_name, marked_at = now();
  end if;
  perform bonus__log('mark', jsonb_build_object('requirement_id', p_requirement, 'location_id', p_location,
    'period', p_period, 'result', p_result, 'note', btrim(p_note), 'before', v_old));
end $$;

create or replace function public.bonus_signoff(p_department uuid, p_period date, p_signed boolean)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.bonus__can_review(p_department) then
    raise exception 'You can only sign off your own department.';
  end if;
  if p_period is distinct from date_trunc('month', p_period)::date then raise exception 'Pick a month.'; end if;
  perform 1 from bonus_departments where id = p_department for update;
  if p_signed then
    if (p_period + interval '1 month')::date > (now() at time zone 'America/Chicago')::date then
      raise exception 'The month has to be over before it can be signed off.';
    end if;
    if not exists (select 1 from bonus_requirements where department_id = p_department
        and starts <= p_period and (ends is null or ends > p_period)) then
      raise exception 'This department has no requirements for that month.';
    end if;
    insert into bonus_signoffs (department_id, period, account_id, signed_by, signed_by_name)
    select p_department, p_period, u.account_id, u.id, coalesce(nullif(u.name, ''), u.email)
    from users u where u.id = auth.uid()
    on conflict do nothing;
    if not found then return; end if;
  else
    delete from bonus_signoffs where department_id = p_department and period = p_period;
    if not found then return; end if;
  end if;
  perform bonus__log(case when p_signed then 'signoff' else 'reopen' end,
    jsonb_build_object('department_id', p_department, 'period', p_period));
end $$;

-- Adds (p_id null), rewords, or puts a parked requirement on the list, from p_period on.
-- Earlier months keep the wording they were judged by.
create or replace function public.bonus_requirement_save(p_id uuid, p_department uuid, p_period date, p_text text, p_detail text, p_open_question text, p_on_list boolean)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_acct uuid := public.auth_account_id();
  r public.bonus_requirements;
  v_id uuid;
begin
  if not public.auth_is_super_admin() then raise exception 'Only the page owner can change the list.'; end if;
  if p_period is distinct from date_trunc('month', p_period)::date then raise exception 'Pick a month.'; end if;
  if length(btrim(coalesce(p_text, ''))) = 0 then raise exception 'Write the requirement.'; end if;
  if p_id is not null then
    select * into r from bonus_requirements where id = p_id and account_id = v_acct for update;
    if r.id is null then raise exception 'That requirement was not found.'; end if;
    p_department := r.department_id;
  end if;
  perform 1 from bonus_departments where id = p_department and account_id = v_acct for update;
  if not found then raise exception 'That department was not found.'; end if;
  if (p_on_list or r.starts is not null) and exists (select 1 from bonus_signoffs where department_id = p_department and period >= p_period) then
    raise exception 'This department is already signed off for this month or a later one. Reopen it, or make the change in a later month.';
  end if;

  if r.id is null then
    insert into bonus_requirements (account_id, department_id, text, detail, open_question, sort, starts)
    values (v_acct, p_department, btrim(p_text), btrim(coalesce(p_detail, '')), btrim(coalesce(p_open_question, '')),
      (select coalesce(max(sort), 0) + 1 from bonus_requirements where department_id = p_department),
      case when p_on_list then p_period end)
    returning id into v_id;
  elsif r.starts is not null and not p_on_list then
    -- Off the list from this month; earlier months keep it.
    delete from bonus_marks where requirement_id = r.id and period >= p_period;
    if r.starts >= p_period then update bonus_requirements set starts = null, ends = null where id = r.id;
    else
      update bonus_requirements set ends = p_period where id = r.id;
      insert into bonus_requirements (account_id, department_id, text, detail, open_question, checks, sort)
      values (v_acct, r.department_id, r.text, r.detail, r.open_question, r.checks, r.sort);
    end if;
    v_id := r.id;
  elsif r.starts is not null and r.starts < p_period
      and (r.text, r.detail) is distinct from (btrim(p_text), btrim(coalesce(p_detail, ''))) then
    update bonus_requirements set ends = p_period where id = r.id;
    insert into bonus_requirements (account_id, department_id, text, detail, open_question, checks, sort, starts)
    values (v_acct, r.department_id, btrim(p_text), btrim(coalesce(p_detail, '')), btrim(coalesce(p_open_question, '')), r.checks, r.sort, p_period)
    returning id into v_id;
    update bonus_marks set requirement_id = v_id where requirement_id = r.id and period >= p_period;
  else
    update bonus_requirements set text = btrim(p_text), detail = btrim(coalesce(p_detail, '')),
      open_question = btrim(coalesce(p_open_question, '')),
      starts = case when p_on_list then coalesce(starts, p_period) end
    where id = r.id;
    v_id := r.id;
  end if;
  perform bonus__log('requirement', jsonb_build_object('id', v_id, 'period', p_period, 'on_list', p_on_list,
    'text', btrim(p_text), 'detail', p_detail, 'before', case when r.id is not null then to_jsonb(r) end));
  return v_id;
end $$;

create or replace function public.bonus_department_save(p_department uuid, p_reviewers uuid[], p_reviewer_note text, p_open_question text)
returns void language plpgsql security definer set search_path = public as $$
declare v_acct uuid := public.auth_account_id();
begin
  if not public.auth_is_super_admin() then raise exception 'Only the page owner can change who signs off.'; end if;
  if exists (select 1 from unnest(coalesce(p_reviewers, '{}')) x where not exists (select 1 from users u where u.id = x and u.account_id = v_acct)) then
    raise exception 'One of those people was not found.';
  end if;
  update bonus_departments set reviewers = coalesce(p_reviewers, '{}'), reviewer_note = btrim(coalesce(p_reviewer_note, '')),
    open_question = btrim(coalesce(p_open_question, ''))
  where id = p_department and account_id = v_acct;
  if not found then raise exception 'That department was not found.'; end if;
  perform bonus__log('department', jsonb_build_object('id', p_department, 'reviewers', p_reviewers, 'note', p_reviewer_note));
end $$;

revoke execute on function public.bonus_can_open(), public.bonus__can_review(uuid), public.bonus__log(text, jsonb),
  public.bonus_month(date), public.bonus_mark(uuid, uuid, date, text, text), public.bonus_signoff(uuid, date, boolean),
  public.bonus_requirement_save(uuid, uuid, date, text, text, text, boolean),
  public.bonus_department_save(uuid, uuid[], text, text) from public, anon, authenticated;
grant execute on function public.bonus_can_open(), public.bonus_month(date), public.bonus_mark(uuid, uuid, date, text, text),
  public.bonus_signoff(uuid, date, boolean), public.bonus_requirement_save(uuid, uuid, date, text, text, text, boolean),
  public.bonus_department_save(uuid, uuid[], text, text) to authenticated;

-- ------------------------------------------------------------------ Mighty Wash's list (Dec 13, 2026)
with acct as (select id from public.accounts where id = '54f3e299-1f61-4ed2-9921-3d02160b72e6'),
dep (key, name, sort, emails, note, question, vdep, vtypes) as (values
  ('finance', 'Finance', 1, array['arodriguez@mighty-wash.com', 'hmurry@mighty-wash.com', 'becca.jowers@mighty-wash.com'], '', '', 'Accounting', null::text[]),
  ('payroll', 'Payroll', 2, array[]::text[], 'Emily (no Operator login yet)', 'What the GM does, and by when, during the FlexWash-to-iSolved import, so payroll has validated hours by Monday at noon.', 'Human Resources', array['Payroll Violation', 'Timepunch Errors Violation']),
  ('hr', 'HR', 3, array['arodriguez@mighty-wash.com'], '', '', 'Human Resources', array['Onboarding Violation', 'Other']),
  ('maintenance', 'Maintenance', 4, array['ernest@mighty-wash.com'], '', '', null, null),
  ('safety', 'Safety', 5, array['debra@mighty-wash.com'], '', '', 'Safety', null),
  ('operations', 'Operations / Labor', 6, array['lkeith@mighty-wash.com'], '', '', 'Operations', null),
  ('technology', 'Technology / POS', 7, array['kevan@washlyfe.com'], '', 'Whether these are the right items for the list.', 'IT', null),
  ('customer', 'Customer Experience', 8, array['lkeith@mighty-wash.com'], '', '', null, null),
  ('marketing', 'Marketing / Sales', 9, array[]::text[], '', 'Who signs off for this department.', null, null)
), d as (
  insert into public.bonus_departments (account_id, key, name, sort, reviewers, reviewer_note, open_question, violation_department, violation_types)
  select acct.id, dep.key, dep.name, dep.sort,
    coalesce((select array_agg(u.id) from public.users u where u.account_id = acct.id and lower(u.email) = any(dep.emails)), '{}'),
    dep.note, dep.question, dep.vdep, dep.vtypes
  from dep cross join acct
  returning id, account_id, key
), req (key, sort, parked, text, detail, question, checks) as (values
  ('finance', 1, false, 'Corpay transactions are coded, receipts uploaded and expense reports updated by end of day Friday.', 'Unreconciled month-end charges are resolved by the 5th of the next month, or earlier if AP says so.', '', array['violation:Company Card Violation', 'violation:Expense Report Violation']),
  ('finance', 2, false, 'GSR reports are uploaded by noon Central the next day.', 'Until the FlexWash transition is complete.', '', array['violation:Cash Count/GSR Violation']),
  ('finance', 3, false, 'Daily cash deposits and supporting documents are uploaded.', 'Where applicable.', '', array[]::text[]),
  ('finance', 4, false, 'Month-end reconciliations and inventory submissions are done on time.', '', '', array[]::text[]),
  ('finance', 5, false, 'Vendor invoices, notices and correspondence go to AP right away.', '', '', array[]::text[]),
  ('payroll', 1, false, 'All employee timecards are reviewed for accuracy.', '', '', array[]::text[]),
  ('payroll', 2, false, 'Missed punches and timekeeping discrepancies are fixed before submission.', '', '', array['missed_punches', 'violation:Timepunch Errors Violation']),
  ('payroll', 3, false, 'Reviewed and corrected hours are approved by the required deadline.', '', '', array['violation:Payroll Violation']),
  ('payroll', 4, true, 'Overtime is approved in advance.', '', 'Left off the Dec 13 list. RM approval of overtime may be enough.', array[]::text[]),
  ('hr', 1, false, 'New employees are fully set up in iSolved before their first shift.', 'Including paperwork, pay rate and direct deposit.', '', array['violation:Onboarding Violation']),
  ('hr', 2, false, 'Terminations are reported the same day.', '', '', array[]::text[]),
  ('hr', 3, false, 'Transfers and pay changes are reported the same day.', '', '', array[]::text[]),
  ('hr', 4, true, 'HR documentation and assignments are done by their deadlines.', '', 'In the Dec 10 draft, left off the Dec 13 list.', array[]::text[]),
  ('maintenance', 1, false, 'Vacuum systems are maintained.', 'Clean socks, working seals and clear hoses. Checked daily.', '', array['audit:VACS']),
  ('maintenance', 2, false, 'Conveyor maintenance is done.', 'Proper chain tension and spotting bad rollers. Checked daily.', '', array['audit:TUNNEL EQUIPMENT & CLEANLINESS']),
  ('maintenance', 3, false, 'Mud and pit levels stay within standard.', 'Checked daily. The drain should be visible when mud is low and water flows well.', '', array[]::text[]),
  ('maintenance', 4, false, 'Wash equipment is cleaned and greased weekly.', '', '', array['audit:TUNNEL EQUIPMENT & CLEANLINESS']),
  ('maintenance', 5, false, 'Air compressor oil and filters follow schedule.', 'Oil is checked daily and changed monthly. The tank is drained of water a couple of times a day.', '', array[]::text[]),
  ('safety', 1, false, 'Required safety checklists are completed.', 'PPE, first-aid supplies, eyewash stations and site hazard assessments.', '', array['audit:SAFETY', 'violation:PPE Violation', 'violation:Safety Protocol Violation']),
  ('safety', 2, false, 'Required employee safety training is completed and current.', 'Employees sign off on training at onboarding.', '', array['violation:Training Violation']),
  ('safety', 3, false, 'No substantiated preventable vehicle damage caused by not following procedures.', '', '', array['violation:Preventable Accident Violation']),
  ('safety', 4, false, 'No substantiated preventable employee injury caused by inadequate required training.', 'A GM still meets this if training was done and an incident happens anyway, but not if employees skip PPE.', '', array[]::text[]),
  ('safety', 5, false, 'Incidents are reported promptly and corrective actions are finished on time.', '', '', array[]::text[]),
  ('safety', 6, true, 'A safety meeting is held before every shift.', '', 'Suggested by Safety. Not on the main list yet.', array[]::text[]),
  ('operations', 1, false, 'Actual labor hours stay within the approved labor model for the site.', 'Including authorized exceptions, which the RM approves. Minimum staffing is part of the model.', 'How much variance is allowed. The labor model has to be settled first.', array[]::text[]),
  ('operations', 2, false, 'GM hours are recorded accurately and included in site labor reporting.', '', '', array['gm_hours']),
  ('operations', 3, false, 'The site runs all required business hours, except approved closures.', '', '', array['no_cars']),
  ('technology', 1, false, 'All transactions go through approved POS systems and procedures.', '', '', array[]::text[]),
  ('technology', 2, false, 'No unauthorized pricing changes, discounts, refunds or transaction overrides.', '', '', array[]::text[]),
  ('technology', 3, false, 'Technology and POS issues are reported through the approved support process.', '', '', array['violation:Improper/Lack of Ticket Submission Violation']),
  ('technology', 4, false, 'Required system updates and assigned tech tasks are done on time.', '', '', array[]::text[]),
  ('customer', 1, false, 'Every customer complaint gets an initial response within 24 hours.', 'Including HelloWash feedback. Weekends count, holidays don''t.', '', array[]::text[]),
  ('customer', 2, false, 'At least 95% of complaints are resolved or escalated within 72 hours.', 'Weekends count, holidays don''t.', '', array[]::text[]),
  ('customer', 3, false, 'Damage claims are documented within 48 hours of the incident, working with Safety.', 'The final outcome is documented too, and can take longer.', '', array[]::text[]),
  ('customer', 4, false, 'New employees finish training on current promotions and sales offers within their first 14 days.', 'They sign a form confirming it.', '', array[]::text[]),
  ('marketing', 1, false, 'Company-approved promotions and marketing campaigns are carried out properly.', '', '', array[]::text[]),
  ('marketing', 2, false, 'Employees follow approved membership sales procedures and promotional guidelines.', '', '', array[]::text[]),
  ('marketing', 3, false, 'Required marketing and sales initiatives are in place by their deadlines.', '', '', array[]::text[])
)
insert into public.bonus_requirements (account_id, department_id, text, detail, open_question, checks, sort, starts)
select d.account_id, d.id, req.text, req.detail, req.question, req.checks, req.sort, case when not req.parked then date '2026-12-01' end
from req join d on d.key = req.key;
