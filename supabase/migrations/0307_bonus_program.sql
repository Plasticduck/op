-- Bonus NEW, second step: the consolidated GM bonus program (Kevan, Dec 23, 2026).
--
--   Departments decide whether a GM qualifies; performance decides how much they earn:
--     membership conversion (up to $100) + site audit (up to $400) + $0.10 per recharge, no cap.
--
--   Exception-based from here on. Departments no longer sign every GM off each month (nobody ever
--   had: bonus_signoffs is empty and no longer used). A GM meets a requirement unless someone marks
--   it. Something Operator finds on its own waits as "to review" until someone marks it not met,
--   excused, or looked at and fine.
--
--   The numbers live in bonus_rules, so the super admin can change them. A rule still to be decided
--   is null there, and the page says so instead of guessing.

alter table public.bonus_departments add column guidance text not null default '';
comment on table public.bonus_signoffs is 'Unused since 0307 (departments mark exceptions only).';

alter table public.bonus_marks
  add column severity text check (severity in ('routine', 'serious', 'disqualify')),
  add column fix text not null default '',
  add column fixed_on date;
alter table public.bonus_marks drop constraint if exists bonus_marks_result_check;
alter table public.bonus_marks drop constraint if exists bonus_marks_note_check;
alter table public.bonus_marks add constraint bonus_marks_note_check check (length(note) <= 1000 and (result = 'ok' or length(btrim(note)) > 0));
alter table public.bonus_marks add constraint bonus_marks_result_check check (result in ('not_met', 'excused', 'ok'));
alter table public.bonus_marks add constraint bonus_marks_severity_when_missed check ((result = 'not_met') = (severity is not null));

create table public.bonus_rules (
  account_id uuid primary key references public.accounts(id) on delete cascade,
  -- [{"from": 16, "pay": 50}, ...], lowest first; under the first pays nothing.
  conversion_tiers jsonb not null,
  conversion_minimum numeric not null, -- below this: operational review and coaching
  conversion_target numeric not null,
  audit_max numeric not null,
  audit_passing numeric not null,      -- score needed to earn any of it
  recharge_rate numeric not null,
  -- Still to be decided while null.
  routine_cut numeric,      -- % of the month's bonus lost per routine miss
  serious_cut numeric,      -- % lost per serious miss
  correction_days int,      -- a routine miss fixed within this many days costs nothing
  attention_fails boolean,  -- does a Needs Attention rating count as a failed item?
  audit_pick text check (audit_pick in ('latest', 'lowest', 'average')), -- several audits in a month
  updated_at timestamptz not null default now(),
  updated_by uuid references public.users(id) on delete set null
);
alter table public.bonus_rules enable row level security;
create policy bonus_rules_read on public.bonus_rules for select to authenticated
  using (account_id = (select public.auth_account_id()) and (select public.bonus_can_open()));

-- ------------------------------------------------------------------ one month
create or replace function public.bonus_month(p_period date) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_acct uuid := public.auth_account_id();
  v_from date := date_trunc('month', p_period)::date;
  v_to date := (date_trunc('month', p_period) + interval '1 month')::date;
  v_today date := (now() at time zone 'America/Chicago')::date;
  v_super boolean := public.auth_is_super_admin();
  v_hours boolean := public.auth_is_labor_planner();
begin
  if v_acct is null or not public.bonus_can_open() then
    raise exception 'You do not have access to this page.';
  end if;
  return jsonb_build_object(
    'can_edit', v_super,
    'month_over', v_to <= v_today,
    'rules', (select to_jsonb(x) - 'account_id' - 'updated_at' - 'updated_by' from bonus_rules x where x.account_id = v_acct),
    'departments', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', d.id, 'key', d.key, 'name', d.name, 'reviewers', d.reviewers,
        'reviewer_names', coalesce((select jsonb_agg(coalesce(nullif(u.name, ''), u.email) order by u.name)
          from users u where u.id = any(d.reviewers) and u.account_id = v_acct), '[]'::jsonb),
        'reviewer_note', d.reviewer_note, 'guidance', d.guidance, 'open_question', d.open_question,
        'violation_department', d.violation_department, 'violation_types', d.violation_types,
        'can_review', v_super or auth.uid() = any(d.reviewers)) order by d.sort)
      from bonus_departments d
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
        'severity', m.severity, 'fix', m.fix, 'fixed_on', m.fixed_on,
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
    -- Hours themselves are in 'hours' below: iSolved hours are limited to people with labor access.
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
    -- Every site audit submitted in the month: how each item was rated. The page scores them.
    'audits', coalesce((
      select jsonb_agg(jsonb_build_object('id', a.id, 'location_id', a.location_id, 'auditor', a.auditor_name,
        'date', (a.submitted_at at time zone 'America/Chicago')::date,
        'ratings', (select coalesce(jsonb_object_agg(k, v->>'value'), '{}'::jsonb) from jsonb_each(a.answers) e(k, v))) order by a.submitted_at)
      from site_audits_v2 a
      where a.account_id = v_acct and a.status = 'submitted'
        and (a.submitted_at at time zone 'America/Chicago')::date >= v_from
        and (a.submitted_at at time zone 'America/Chicago')::date < v_to), '[]'::jsonb),
    -- Memberships recharged, SiteWatch and FlexWash together (migration 0306). 'days' counts the
    -- days that have synced, so a gap shows as a gap instead of a low month.
    'recharges', coalesce((
      select jsonb_agg(jsonb_build_object('site', x.site_number, 'count', x.n, 'days', x.days, 'through', x.through))
      from (
        select m.site_number, sum(coalesce(m.drb_recharges, 0) + coalesce(m.flex_recharges, 0)) as n,
          count(*) as days, max(m.date) as through
        from site_daily_metrics m
        where m.account_id = v_acct and m.date >= v_from and m.date < v_to
          and (m.drb_recharges is not null or m.flex_recharges is not null)
        group by m.site_number) x), '[]'::jsonb),
    -- Conversion as entered on the current Bonuses page for a finished month.
    'conversions', coalesce((
      select jsonb_agg(jsonb_build_object('location_id', g.location_id, 'pct', g.conversion_pct))
      from gm_bonus_months g where g.account_id = v_acct and g.period = v_from), '[]'::jsonb),
    -- Labor hours, for people with labor access only (null for everyone else). The model's hours
    -- are its same-day plan; hours and cars on days with no plan are left out of the comparison.
    'hours', case when v_hours then coalesce((
      select jsonb_agg(jsonb_build_object('site', x.site_number, 'hours', x.hours, 'gm_hours', x.gm_hours, 'cars', x.cars,
        'model_days', x.model_days, 'model_hours', x.model_hours, 'hours_on_model_days', x.on_model))
      from (
        select a.site_number, sum(a.hours) as hours, sum(a.gm_hours) as gm_hours,
          sum(greatest(coalesce(m.drb_cars, 0) - coalesce(m.drb_test_cars, 0) + coalesce(m.flex_cars, 0), 0)) as cars,
          count(f.allotted_hours) as model_days, sum(f.allotted_hours) as model_hours,
          sum(a.hours) filter (where f.allotted_hours is not null) as on_model
        from labor_actuals a
        join site_daily_metrics m on m.account_id = a.account_id and m.site_number = a.site_number and m.date = a.date
          and (m.drb_cars is not null or m.flex_cars is not null)
        left join labor_forecasts f on f.account_id = a.account_id and f.site_number = a.site_number and f.date = a.date and f.lead_days = 0
        where a.account_id = v_acct and a.date >= v_from and a.date < least(v_to, v_today) and a.hours > 0
        group by a.site_number) x), '[]'::jsonb) end
  );
end $$;

-- ------------------------------------------------------------------ changes
drop function public.bonus_signoff(uuid, date, boolean);
drop function public.bonus_mark(uuid, uuid, date, text, text);
drop function public.bonus_department_save(uuid, uuid[], text, text);

-- p_result: 'not_met' (with how serious it is and what has to happen), 'excused', 'ok' (looked at
-- and fine), or null to clear the mark.
create function public.bonus_mark(p_requirement uuid, p_location uuid, p_period date, p_result text, p_note text,
  p_severity text default null, p_fix text default null, p_fixed_on date default null)
returns void language plpgsql security definer set search_path = public as $$
declare
  r public.bonus_requirements;
  v_old jsonb;
begin
  select * into r from bonus_requirements where id = p_requirement and account_id = public.auth_account_id();
  if r.id is null or not public.bonus__can_review(r.department_id) then
    raise exception 'You can only mark requirements for your own department.';
  end if;
  if not exists (select 1 from locations where id = p_location and account_id = r.account_id) then
    raise exception 'That site was not found.';
  end if;
  if p_period is distinct from date_trunc('month', p_period)::date
     or r.starts is null or r.starts > p_period or (r.ends is not null and r.ends <= p_period) then
    raise exception 'That requirement is not on the list for this month.';
  end if;
  if p_result is not null and p_result not in ('not_met', 'excused', 'ok') then raise exception 'Unknown result.'; end if;
  if p_result in ('not_met', 'excused') and length(btrim(coalesce(p_note, ''))) = 0 then raise exception 'Add a reason.'; end if;
  if p_result = 'not_met' and coalesce(p_severity, '') not in ('routine', 'serious', 'disqualify') then
    raise exception 'Say how serious it is.';
  end if;
  if p_fixed_on > (now() at time zone 'America/Chicago')::date then raise exception 'The date it was fixed can''t be in the future.'; end if;
  select to_jsonb(m) - 'account_id' - 'requirement_id' - 'location_id' - 'period' into v_old from bonus_marks m
    where requirement_id = p_requirement and location_id = p_location and period = p_period;
  if p_result is null then
    delete from bonus_marks where requirement_id = p_requirement and location_id = p_location and period = p_period;
  else
    -- marked_at stays the day it was first found not met, since the time to fix it runs from there.
    insert into bonus_marks as m (requirement_id, location_id, period, account_id, result, note, severity, fix, fixed_on, marked_by, marked_by_name)
    select p_requirement, p_location, p_period, r.account_id, p_result, btrim(coalesce(p_note, '')),
      case when p_result = 'not_met' then p_severity end, case when p_result = 'not_met' then btrim(coalesce(p_fix, '')) else '' end,
      case when p_result = 'not_met' then p_fixed_on end, u.id, coalesce(nullif(u.name, ''), u.email)
    from users u where u.id = auth.uid()
    on conflict (requirement_id, location_id, period) do update
      set result = excluded.result, note = excluded.note, severity = excluded.severity, fix = excluded.fix, fixed_on = excluded.fixed_on,
          marked_by = excluded.marked_by, marked_by_name = excluded.marked_by_name,
          marked_at = case when m.result = 'not_met' and excluded.result = 'not_met' then m.marked_at else now() end;
  end if;
  perform bonus__log('mark', jsonb_build_object('requirement_id', p_requirement, 'location_id', p_location, 'period', p_period,
    'result', p_result, 'note', btrim(p_note), 'severity', p_severity, 'fix', p_fix, 'fixed_on', p_fixed_on, 'before', v_old));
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

create function public.bonus_department_save(p_department uuid, p_reviewers uuid[], p_reviewer_note text, p_open_question text, p_guidance text default null)
returns void language plpgsql security definer set search_path = public as $$
declare v_acct uuid := public.auth_account_id();
begin
  if not public.auth_is_super_admin() then raise exception 'Only the page owner can change a department.'; end if;
  if exists (select 1 from unnest(coalesce(p_reviewers, '{}')) x where not exists (select 1 from users u where u.id = x and u.account_id = v_acct)) then
    raise exception 'One of those people was not found.';
  end if;
  update bonus_departments set reviewers = coalesce(p_reviewers, '{}'), reviewer_note = btrim(coalesce(p_reviewer_note, '')),
    open_question = btrim(coalesce(p_open_question, '')), guidance = coalesce(btrim(p_guidance), guidance)
  where id = p_department and account_id = v_acct;
  if not found then raise exception 'That department was not found.'; end if;
  perform bonus__log('department', jsonb_build_object('id', p_department, 'reviewers', p_reviewers, 'note', p_reviewer_note, 'guidance', p_guidance));
end $$;

-- The whole set of rules at once. A missing or null undecided rule goes back to undecided.
create function public.bonus_rules_save(p_rules jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_acct uuid := public.auth_account_id();
  v_old jsonb;
  n public.bonus_rules;
begin
  if not public.auth_is_super_admin() then raise exception 'Only the page owner can change the rules.'; end if;
  select to_jsonb(x) into v_old from bonus_rules x where account_id = v_acct for update;
  if v_old is null then raise exception 'There are no rules to change.'; end if;
  n := jsonb_populate_record(null::public.bonus_rules, p_rules);
  if jsonb_typeof(n.conversion_tiers) is distinct from 'array' or jsonb_array_length(n.conversion_tiers) = 0
    or exists (select 1 from jsonb_array_elements(n.conversion_tiers) t
      where jsonb_typeof(t->'from') is distinct from 'number' or jsonb_typeof(t->'pay') is distinct from 'number'
        or (t->>'from')::numeric not between 0 and 100 or (t->>'pay')::numeric < 0) then
    raise exception 'Check the conversion levels.';
  end if;
  if n.conversion_minimum is null or n.conversion_minimum not between 0 and 100 or n.conversion_target is null or n.conversion_target not between 0 and 100
    or n.audit_passing is null or n.audit_passing not between 0 and 100 then
    raise exception 'Percentages have to be between 0 and 100.';
  end if;
  if n.audit_max is null or n.audit_max < 0 or n.recharge_rate is null or n.recharge_rate < 0 then
    raise exception 'Dollar amounts can''t be blank or negative.';
  end if;
  if n.routine_cut not between 0 and 100 or n.serious_cut not between 0 and 100 or n.correction_days not between 0 and 60 then
    raise exception 'Check the amounts taken off and the days to fix.';
  end if;
  update bonus_rules set
    conversion_tiers = (select jsonb_agg(jsonb_build_object('from', t->'from', 'pay', t->'pay') order by (t->>'from')::numeric) from jsonb_array_elements(n.conversion_tiers) t),
    conversion_minimum = n.conversion_minimum, conversion_target = n.conversion_target, audit_max = n.audit_max,
    audit_passing = n.audit_passing, recharge_rate = n.recharge_rate, routine_cut = n.routine_cut, serious_cut = n.serious_cut,
    correction_days = n.correction_days, attention_fails = n.attention_fails, audit_pick = n.audit_pick,
    updated_at = now(), updated_by = auth.uid()
  where account_id = v_acct;
  perform bonus__log('rules', jsonb_build_object('before', v_old, 'after', p_rules));
end $$;

revoke execute on function public.bonus_mark(uuid, uuid, date, text, text, text, text, date),
  public.bonus_department_save(uuid, uuid[], text, text, text), public.bonus_rules_save(jsonb) from public, anon, authenticated;
grant execute on function public.bonus_mark(uuid, uuid, date, text, text, text, text, date),
  public.bonus_department_save(uuid, uuid[], text, text, text), public.bonus_rules_save(jsonb) to authenticated;

-- ------------------------------------------------------------------ Mighty Wash's program
insert into public.bonus_rules (account_id, conversion_tiers, conversion_minimum, conversion_target, audit_max, audit_passing, recharge_rate)
select id, '[{"from": 16, "pay": 50}, {"from": 18, "pay": 100}]', 15, 20, 400, 70, 0.10
from public.accounts where id = '54f3e299-1f61-4ed2-9921-3d02160b72e6';

with dep (key, name, emails, note, guidance, question) as (values
  ('finance', 'Finance', array['arodriguez@mighty-wash.com', 'hmurry@mighty-wash.com'], '', '', ''),
  ('payroll', 'Payroll', array[]::text[], 'Emily (no Operator login yet)', 'Emily needs reviewed and corrected hours by Monday at noon.', 'What the GM does, and by when, once FlexWash timekeeping feeds iSolved.'),
  ('hr', 'HR', array['arodriguez@mighty-wash.com'], '', '', ''),
  ('maintenance', 'Maintenance', array['ernest@mighty-wash.com'], '', 'Hold GMs to what they control. Something they reported properly that is waiting on Maintenance is excused.', 'How often each item is done and how it''s verified (possibly MaintainX checklists).'),
  ('safety', 'Safety', array['debra@mighty-wash.com'], '', 'Reporting an incident is never a miss by itself. An incident doesn''t disqualify a GM when training, maintenance and procedures were followed. Not enforcing safety procedures or PPE does carry serious consequences.', 'How training, daily safety meetings and PPE are documented and verified.'),
  ('operations', 'Operations & Labor', array['lkeith@mighty-wash.com'], '', 'Judged on actual car counts, the site''s format and the approved labor model. Hours come from iSolved and include the GM.', 'How far over the model is acceptable, how exceptions are approved, and whether overtime needs its own approval.'),
  ('technology', 'Technology & POS', array['kevan@washlyfe.com'], '', '', 'Kevan to confirm these are the right items.'),
  ('customer', 'Customer Experience', array['lkeith@mighty-wash.com'], '', '', 'How response times are reported automatically.'),
  ('marketing', 'Marketing & Sales', array['kellyspiller@mighty-wash.com'], '', 'Site signage is part of the site audit. Sales training is under Customer Experience.', '')
)
update public.bonus_departments d set name = dep.name, reviewer_note = dep.note, guidance = dep.guidance, open_question = dep.question,
  reviewers = coalesce((select array_agg(u.id) from public.users u where u.account_id = d.account_id and lower(u.email) = any(dep.emails)), '{}')
from dep where d.key = dep.key and d.account_id = '54f3e299-1f61-4ed2-9921-3d02160b72e6';

-- `was` is the requirement's place on the first list; null adds a new one. Nothing had been marked
-- against the first list, so December simply gets the new wording.
create temp table bonus_new_list (key text, was int, sort int, text text, detail text, question text, checks text[]) on commit drop;
insert into bonus_new_list values
  ('payroll', 1, 1, 'All employee timecards are reviewed.', '', '', '{}'),
  ('payroll', 2, 2, 'Missing punches are corrected and discrepancies are resolved before payroll is processed.', '', '', array['missed_punches', 'violation:Timepunch Errors Violation']),
  ('payroll', 3, 3, 'Hours are approved by the deadline.', 'Monday at noon.', '', array['violation:Payroll Violation']),
  ('maintenance', 1, 1, 'Vacuum socks are clean.', '', '', '{}'),
  ('maintenance', null, 2, 'Vacuum seals are maintained.', '', '', '{}'),
  ('maintenance', null, 3, 'Vacuums are free of clogs.', '', '', array['audit_item:vacs.suction', 'audit_item:vacs.hoses']),
  ('maintenance', 2, 4, 'The conveyor chain has proper tension.', '', '', '{}'),
  ('maintenance', null, 5, 'Bad rollers are identified and addressed.', '', '', '{}'),
  ('maintenance', 3, 6, 'Mud and pit levels are maintained.', 'The drain should be visible when mud is low and water flows well.', '', '{}'),
  ('maintenance', 4, 7, 'Equipment is greased.', '', '', '{}'),
  ('maintenance', null, 8, 'Equipment is clean.', '', '', array['audit_item:tunnel.cleanliness']),
  ('maintenance', 5, 9, 'Compressor oil is changed on schedule.', 'Checked daily and changed monthly.', '', '{}'),
  ('maintenance', null, 10, 'Compressor filters are changed on schedule.', '', '', '{}'),
  ('safety', 1, 1, 'Required safety inspections and checklists are completed.', '', '', array['audit_item:safety.fire_extinguishers', 'audit_item:safety.first_aid_kits', 'audit_item:safety.hazmat_suits', 'audit_item:safety.eye_wash_stations']),
  ('safety', 2, 2, 'Employees complete and acknowledge safety training before they begin work.', '', '', array['violation:Training Violation']),
  ('safety', 6, 3, 'A safety meeting is held before every shift.', '', '', '{}'),
  ('safety', null, 4, 'Required PPE is available and used consistently.', '', '', array['violation:PPE Violation', 'audit_item:safety.safety_supplies', 'audit_item:prep.dress_code', 'audit_item:qc.dress_code']),
  ('safety', null, 5, 'Safety procedures are enforced consistently.', '', '', array['violation:Safety Protocol Violation']),
  ('safety', 5, 6, 'Incidents are reported promptly and corrective actions are completed.', '', '', '{}'),
  ('safety', 3, 7, 'No preventable vehicle damage from not following procedures or maintenance.', '', '', array['violation:Preventable Accident Violation']),
  ('safety', 4, 8, 'No preventable injuries from inadequate training or not enforcing procedures.', '', '', '{}'),
  ('operations', 1, 1, 'Labor hours stay within the site''s approved model.', 'Minimum staffing is part of the model.', '', array['labor_model']),
  ('operations', 2, 2, 'GM hours are recorded accurately and included.', '', '', array['gm_hours']),
  ('operations', 3, 3, 'The site runs its required business hours unless an exception is approved.', '', '', array['no_cars']),
  ('operations', null, 4, 'Labor exceptions are documented and approved through the process.', '', '', '{}'),
  ('technology', 1, 1, 'Approved POS systems and procedures are used.', '', '', '{}'),
  ('technology', 2, 2, 'No unauthorized pricing changes or discounts.', '', '', '{}'),
  ('technology', null, 3, 'No unauthorized refunds, overrides or transaction manipulation.', '', '', '{}'),
  ('technology', 3, 4, 'Technology and POS issues go through the approved support channels.', '', '', array['violation:Improper/Lack of Ticket Submission Violation']),
  ('technology', 4, 5, 'System updates and assigned tasks are completed on time.', '', '', '{}'),
  ('customer', 1, 1, 'Every complaint gets a first response within 24 hours, including HelloWash.', 'Weekends count, holidays don''t.', '', '{}'),
  ('customer', 2, 2, 'At least 95% of complaints are resolved or escalated within 72 hours.', 'Weekends count, holidays don''t.', '', '{}'),
  ('customer', 3, 3, 'Every vehicle damage claim is documented, including the final outcome.', '', 'Whether claims have to be reported within 48 hours.', '{}'),
  ('customer', 4, 4, 'New employees are trained on current promotions within 14 days.', '', '', '{}'),
  ('customer', null, 5, 'No intentional sales manipulation, fraudulent transactions or deceptive practices.', '', '', '{}'),
  ('marketing', 1, 1, 'Company promotions are implemented.', '', '', '{}'),
  ('marketing', 2, 2, 'Approved sales processes and offers are used.', '', '', '{}'),
  ('marketing', 3, 3, 'Marketing and sales initiatives are completed by their deadlines.', '', '', '{}'),
  ('marketing', null, 4, 'No unauthorized offers or representations.', '', '', '{}');

update public.bonus_requirements r set text = n.text, detail = n.detail, open_question = n.question, checks = n.checks, sort = n.sort, starts = '2026-12-01'
from bonus_new_list n join public.bonus_departments d on d.key = n.key and d.account_id = '54f3e299-1f61-4ed2-9921-3d02160b72e6'
where r.department_id = d.id and r.sort = n.was;
insert into public.bonus_requirements (account_id, department_id, text, detail, open_question, checks, sort, starts)
select d.account_id, d.id, n.text, n.detail, n.question, n.checks, n.sort, '2026-12-01'
from bonus_new_list n join public.bonus_departments d on d.key = n.key and d.account_id = '54f3e299-1f61-4ed2-9921-3d02160b72e6'
where n.was is null;
