-- Labor planning (Mighty Wash): the site register and archive behind the staffing
-- guide on the Schedule page and Operator AI's staffing_plan tool, from Kelly
-- Spiller's "Labor Intelligence & Automated Scheduling" handoff (2026-12-09,
-- docs/labor-planning/NOTES.md). Pre-launch: readable and editable only by the
-- labor planners below; the labor-plan edge function (service role) reads it for them.

-- Who may see and change labor planning while it's being tuned.
create or replace function public.auth_is_labor_planner()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.users u
    where u.id = auth.uid()
      and lower(u.email) in ('kevan@washlyfe.com', 'kellyspiller@mighty-wash.com')
  )
$$;

-- Site register, versioned: a change is a new row (who, when, effective date, why),
-- never an edit, so an older rule is never silently brought back. The current rule
-- for a date is the latest effective_from on or before it (labor_site_config_current
-- for today).
create table if not exists public.labor_site_config (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references public.accounts(id) on delete cascade,
  site_number int not null,
  family text not null check (family in ('standard_qc', 'qc_hdwt', 'qc_mvp', 'non_qc_small', 'non_qc_larger', 'exclude')),
  original_class text,
  market text not null check (market in ('lubbock', 'permian', 'new_mexico', 'central_tx', 'panhandle', 'big_country')),
  first_open time not null default '07:00',
  last_close time not null default '20:30',
  weekday_open time not null default '07:00',
  weekday_close time not null default '19:00',
  sunday_open time not null default '11:30',
  sunday_close time not null default '19:00',
  sunday_prep_minutes int not null default 60 check (sunday_prep_minutes between 0 and 240),
  opening_min int not null default 2 check (opening_min between 1 and 10),
  third_at time,
  core_from time not null default '08:00',
  core_until time,
  core_min int not null check (core_min between 1 and 12),
  closing_min int not null check (closing_min between 1 and 10),
  sunday_min int check (sunday_min between 1 and 12),
  extra_trigger numeric check (extra_trigger > 0),
  second_prep_trigger numeric check (second_prep_trigger > 0),
  cars_per_person numeric check (cars_per_person > 0),
  max_people int not null check (max_people between 1 and 15),
  gm_weekly_target numeric not null default 45,
  old_rm_min numeric,
  old_rm_avg numeric,
  old_rm_max numeric,
  flags text[] not null default '{}',
  notes text not null default '',
  effective_from date not null default current_date,
  approved_by text,
  change_note text,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now()
);
create index if not exists labor_site_config_lookup on public.labor_site_config (account_id, site_number, effective_from desc, created_at desc);

create or replace view public.labor_site_config_current with (security_invoker = true) as
  select distinct on (account_id, site_number) *
  from public.labor_site_config
  where effective_from <= current_date
  order by account_id, site_number, effective_from desc, created_at desc;

-- Confirmed closures: the only days a forecast may be zero. site_number null = every site.
create table if not exists public.labor_closures (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references public.accounts(id) on delete cascade,
  date date not null,
  site_number int,
  reason text not null,
  confirmed_by text,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now()
);
create unique index if not exists labor_closures_once on public.labor_closures (account_id, date, coalesce(site_number, 0));

-- Every forecast as it was made (one per site, date and day made), so accuracy is
-- measured against the original forecast, never a later refresh. Written by
-- labor-plan's daily snapshot.
create table if not exists public.labor_forecasts (
  account_id uuid not null references public.accounts(id) on delete cascade,
  site_number int not null,
  date date not null,
  made_on date not null,
  made_at timestamptz not null default now(),
  lead_days int not null,
  baseline_cars numeric not null, -- normal-weather daily forecast
  hourly jsonb not null, -- {"9": [mean, p25, p75], ...}
  sample_days int not null,
  weather jsonb, -- the weather forecast used
  weather_kind text,
  weather_factor numeric,
  adjusted_cars numeric, -- baseline x weather factor, when one applies
  coverage_hours numeric,
  allotted_hours numeric,
  rules_id uuid,
  primary key (account_id, site_number, date, made_on)
);

alter table public.labor_site_config enable row level security;
alter table public.labor_closures enable row level security;
alter table public.labor_forecasts enable row level security;

drop policy if exists labor_site_config_select on public.labor_site_config;
create policy labor_site_config_select on public.labor_site_config for select
  using (account_id = (select public.auth_account_id()) and (select public.auth_is_labor_planner()));
drop policy if exists labor_site_config_insert on public.labor_site_config;
create policy labor_site_config_insert on public.labor_site_config for insert
  with check (account_id = (select public.auth_account_id()) and (select public.auth_is_labor_planner()));

drop policy if exists labor_closures_select on public.labor_closures;
create policy labor_closures_select on public.labor_closures for select
  using (account_id = (select public.auth_account_id()) and (select public.auth_is_labor_planner()));
drop policy if exists labor_closures_insert on public.labor_closures;
create policy labor_closures_insert on public.labor_closures for insert
  with check (account_id = (select public.auth_account_id()) and (select public.auth_is_labor_planner()));
drop policy if exists labor_closures_delete on public.labor_closures;
create policy labor_closures_delete on public.labor_closures for delete
  using (account_id = (select public.auth_account_id()) and (select public.auth_is_labor_planner()));

drop policy if exists labor_forecasts_select on public.labor_forecasts;
create policy labor_forecasts_select on public.labor_forecasts for select
  using (account_id = (select public.auth_account_id()) and (select public.auth_is_labor_planner()));

-- Seed: the handoff's section 5 register plus the section 6/7 site rules.
-- QC families: 2 openers at 7, third at 7:30, dedicated MSA at 8 (core 4), +1 at 30
-- cars/hr, second prep at the market's threshold (Lubbock 38, New Mexico 30; others
-- not confirmed, so null), never more than 6 automatically, 3 closers.
-- Small non-QC: 2 actively working all day, +1 at 30, cap 3.
-- Larger non-QC: 2 core, sales booth 8-6 (3), 10 cars per person, cap 6.
do $$
declare
  mw constant uuid := '54f3e299-1f61-4ed2-9921-3d02160b72e6';
  permian_flag constant text := 'Second-prep threshold for this market is not confirmed (handoff: Permian Basin requires confirmation)';
begin
  if exists (select 1 from public.labor_site_config where account_id = mw) then return; end if;
  if not exists (select 1 from public.accounts where id = mw) then return; end if;

  insert into public.labor_site_config
    (account_id, site_number, family, original_class, market, third_at, core_until, core_min, closing_min, sunday_min,
     extra_trigger, second_prep_trigger, cars_per_person, max_people, old_rm_min, old_rm_avg, old_rm_max, flags, notes,
     effective_from, approved_by, change_note)
  select mw, s.site, s.family, s.orig, s.market,
         case when s.family in ('standard_qc', 'qc_hdwt', 'qc_mvp') then '07:30'::time end,
         case when s.family = 'non_qc_larger' then '18:00'::time end,
         case s.family when 'non_qc_small' then 2 when 'non_qc_larger' then 3 when 'exclude' then 2 else 4 end,
         case when s.family in ('standard_qc', 'qc_hdwt', 'qc_mvp') then 3 else 2 end,
         s.sunday_min,
         case when s.family = 'non_qc_larger' then null else 30 end,
         case when s.family in ('standard_qc', 'qc_hdwt', 'qc_mvp') then
           case s.market when 'lubbock' then 38 when 'new_mexico' then 30 end end,
         case when s.family = 'non_qc_larger' then 10 end,
         case s.family when 'non_qc_small' then 3 else 6 end,
         s.rmin, s.ravg, s.rmax,
         s.flags || case when s.family in ('standard_qc', 'qc_hdwt', 'qc_mvp') and s.market not in ('lubbock', 'new_mexico')
                         then array[permian_flag] else '{}'::text[] end,
         s.notes, '2026-12-09', 'Handoff v2026-12-09 (Kelly Spiller)', 'Initial register from the handoff'
  from (values
    (1, 'standard_qc', 'QC', 'lubbock', null::int, 61, 74, 100, '{}'::text[], 'Lubbock. Active QC trial; first named-schedule pilot. Closing management enters at noon. Handoff kept the original 30 trigger by preference, with discretionary increases.'),
    (2, 'standard_qc', 'QC', 'permian', null, 50, 63, 76, '{}', 'Odessa (Operator''s site directory; an hourly report labeled it Lubbock). Active QC trial. 60-day peak Fri 1 PM 31.3.'),
    (3, 'qc_mvp', 'MVP', 'permian', null, null, 72, null, array['Confirm operating status and interior equipment before applying'], 'Midland remodel / people-mover. Interiors not modeled.'),
    (4, 'standard_qc', 'QC', 'permian', null, 50, 63, 80, '{}', 'Andrews (Operator''s site directory). Active QC trial. Most hours below 38 (peak 39.5 Fri).'),
    (5, 'qc_mvp', 'MVP', 'lubbock', null, 61, 89, 110, '{}', 'Lubbock MVP. Exterior first; interiors modeled later.'),
    (6, 'qc_hdwt', 'VIP', 'permian', null, 55, 66, 71, array['Hand dry / wheel tire labor is separate and not modeled'], 'Big Spring. Excluded from the non-QC study.'),
    (7, 'standard_qc', 'QC', 'lubbock', null, 61, 74, 100, '{}', 'Lubbock. Standard QC.'),
    (8, 'qc_mvp', 'MVP', 'permian', null, 50, 89, 110, '{}', 'Odessa MVP. Exterior first; interiors modeled later.'),
    (9, 'qc_hdwt', 'QC', 'lubbock', null, 61, 89, 110, array['Hand dry / wheel tire labor is separate and not modeled'], 'Lubbock. Hand dry / wheel tire override.'),
    (10, 'standard_qc', 'QC', 'lubbock', null, 61, 74, 100, '{}', 'Lubbock. Standard QC.'),
    (11, 'qc_hdwt', 'QC', 'lubbock', null, 61, 89, 110, array['Hand dry / wheel tire labor is separate and not modeled'], 'Lubbock. Hand dry / wheel tire override.'),
    (12, 'standard_qc', 'QC', 'permian', null, 52, 74, 110, '{}', 'Midland (not Waco). Efficient benchmark and pilot. Explored scenario, not a cap: 70 working hours up to 600 cars, 75 above; about 7 CPLH minimum target. Mon-Thu +12-16 hours explored.'),
    (13, 'qc_mvp', 'MVP', 'permian', null, 55, 89, 110, array['Validate current interior status'], 'Midland. Exterior first; interiors modeled later.'),
    (14, 'non_qc_small', 'NO QC', 'big_country', null, 31, 33, 45, '{}', 'Sweetwater. Lean benchmark; 34 net hours/day is the candidate model. Don''t copy its missing timecards or long GM days.'),
    (15, 'non_qc_small', 'NO QC', 'permian', null, 31, 45, 52, array['34-hour model to be evaluated here, not approved'], 'Odessa 52nd St. No salaried GM on the latest timecard; don''t assume management is absent.'),
    (16, 'non_qc_larger', 'NO QC', 'new_mexico', null, 27, 59, 69, '{}', 'Carlsbad Canyon St. Larger non-QC trial (Rance, Laramie): 45 net hours at 412 cars (9.16 CPLH). Prior wash-system history required.'),
    (17, 'non_qc_larger', 'NO QC', 'new_mexico', null, 27, 59, 69, '{}', 'Hobbs Joe Harvey. Trial: 41 net hours at 377 cars (9.20 CPLH).'),
    (18, 'non_qc_larger', 'NO QC', 'new_mexico', null, 27, 59, 69, '{}', 'Hobbs Bender. Trial: 55 net hours at 498 cars (9.05 CPLH); deliberate labor increase for CX and service.'),
    (19, 'exclude', 'unknown', 'new_mexico', null, null, null, null, '{}', 'Lube. No comparable express model.'),
    (20, 'exclude', 'Skeleton', 'new_mexico', null, null, null, null, array['Confirm current operation'], 'Excluded pending status.'),
    (21, 'non_qc_small', 'NO QC', 'new_mexico', null, 27, 45, 58, '{}', 'Lovington. 34 net hours/day is the candidate model.'),
    (22, 'qc_mvp', 'MVP', 'permian', 5, 50, 72, 80, array['Handoff lists MW22 as Midland; Operator''s site directory has it in Odessa'], 'Second QC not before 8. Three closers. Sunday: five people actively working 11:30 AM-7 PM minimum. Interiors excluded until modeled.'),
    (23, 'qc_mvp', 'MVP', 'new_mexico', null, 27, 59, 69, array['Confirm the physical QC configuration before forcing QC labor', 'Handoff lists MW23 as Hobbs; Operator''s site directory has it in Carlsbad'], 'QC-style exterior pending verification; express interiors. Removed from the non-QC study.'),
    (24, 'standard_qc', 'QC', 'permian', null, 55, 74, 85, '{}', 'Midland. Standard QC.'),
    (25, 'standard_qc', 'QC', 'permian', null, 50, 63, 80, '{}', 'Odessa. Standard QC; not one of the original four trial sites.'),
    (26, 'non_qc_small', 'NO QC', 'new_mexico', null, 27, 45, 58, array['34-hour model to be evaluated here, not approved'], 'Artesia.'),
    (27, 'qc_mvp', 'MVP', 'central_tx', null, 30, 45, 75, array['Verify physical QC and hours'], 'Waco (Valley Mills Dr). Low-volume special case; interior layer later.'),
    (28, 'standard_qc', 'QC', 'central_tx', null, 52, 63, 110, '{}', 'Robinson. Standard QC.'),
    (29, 'non_qc_small', 'NO QC', 'central_tx', null, 30, 45, 75, array['Confirm current site status'], 'Killeen. Non-QC.'),
    (30, 'non_qc_small', 'MVP', 'central_tx', null, 30, 45, 75, '{}', 'Harker Heights. Explicit override: no-QC MVP; interiors later.'),
    (31, 'standard_qc', 'QC', 'permian', null, 52, 74, 110, array['A Sunday five-person minimum is not applied here without approval (it was approved for MW22)'], 'Midland. Efficient benchmark with strong peaks (Fri 3 PM 58.4, Sun 2 PM 58.1); build site-specific staffing.'),
    (32, 'standard_qc', 'QC', 'lubbock', null, null, null, null, array['Validate actual opening and status'], 'Lubbock. Standard QC, provisional.'),
    (33, 'exclude', 'NO QC', 'panhandle', null, 9, 16, 16, array['Pending validation'], 'Dalhart. Special; not comparable in the old matrix.'),
    (34, 'non_qc_small', 'NO QC', 'panhandle', null, 31, 33, 45, array['Validate operating model'], 'Hereford. Non-QC, provisional.')
  ) as s(site, family, orig, market, sunday_min, rmin, ravg, rmax, flags, notes);

  insert into public.labor_closures (account_id, date, site_number, reason, confirmed_by)
  values (mw, '2026-11-26', null, 'Thanksgiving: closed', 'Handoff v2026-12-09')
  on conflict do nothing;
end $$;
