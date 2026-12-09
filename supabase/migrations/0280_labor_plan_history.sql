-- Labor planning, part 2: what the labor-plan edge function reads, and the daily
-- forecast archive run.
--
-- labor_hourly_days: one row per day with cars by hour (sources summed, test cars
-- already left out), so a year of one site's history is one small read instead of
-- thousands of rows. A day with no rows is absent: never a zero day.
-- Service role only (labor-plan checks who is asking).

create or replace function public.labor_hourly_days(p_account uuid, p_site integer, p_from date, p_to date)
returns table (date date, hours jsonb)
language sql
stable
security definer
set search_path = public
as $$
  select d.date, jsonb_object_agg(d.hour::text, d.cars order by d.hour)
  from (
    select h.date, h.hour, sum(h.cars) as cars
    from site_hourly_cars h
    where h.account_id = p_account and h.site_number = p_site and h.date between p_from and p_to
    group by h.date, h.hour
  ) d
  group by d.date
  order by d.date
$$;

revoke all on function public.labor_hourly_days(uuid, integer, date, date) from public, anon, authenticated;
grant execute on function public.labor_hourly_days(uuid, integer, date, date) to service_role;

-- Actual labor by site and day from iSolved, kept so the plan can compare without
-- calling iSolved on every page load, and so planners who aren't on the Labor Data
-- list see totals only: hours, GM (wash salaried) hours, PTO, people, and average
-- people on the clock per 30 minutes of site-local time. No names, no pay.
-- Written by labor-plan's actuals run (service role); planners can read.
create table if not exists public.labor_actuals (
  account_id uuid not null references public.accounts(id) on delete cascade,
  site_number int not null,
  date date not null,
  hours numeric not null, -- worked hours, GM included
  gm_hours numeric not null default 0,
  pto numeric not null default 0,
  people int not null default 0,
  headcount jsonb not null default '{}'::jsonb, -- {"07:00": 2.5, ...}
  open_punches int not null default 0, -- punches with no clock-out (left out of headcount)
  synced_at timestamptz not null default now(),
  primary key (account_id, site_number, date)
);
alter table public.labor_actuals enable row level security;
drop policy if exists labor_actuals_select on public.labor_actuals;
create policy labor_actuals_select on public.labor_actuals for select
  using (account_id = (select auth_account_id()) and (select auth_is_labor_planner()));

-- Hourly at :20 (today and yesterday), and at 4:40 AM Central a week back to
-- pick up managers' timecard corrections.
select cron.schedule(
  'labor-actuals-hourly',
  '20 * * * *',
  $$
  select net.http_post(
    url := 'https://ppwjqifyyihesuoubixk.supabase.co/functions/v1/labor-plan',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'weather_service_key')
    ),
    body := '{"action":"actuals","days":2}'::jsonb,
    timeout_milliseconds := 120000
  );
  $$
);
select cron.schedule(
  'labor-actuals-week',
  '40 10 * * *',
  $$
  select net.http_post(
    url := 'https://ppwjqifyyihesuoubixk.supabase.co/functions/v1/labor-plan',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'weather_service_key')
    ),
    body := '{"action":"actuals","days":8}'::jsonb,
    timeout_milliseconds := 120000
  );
  $$
);

-- Every morning (7:15 and 8:15 Central-ish; 13:15 UTC, and 14:15 as a retry that
-- only fills sites the first run missed), archive the next 14 days' forecast and
-- allotment per modeled site into labor_forecasts. The original forecast is never
-- replaced by a refresh: each morning is its own row (made_on).
select cron.schedule(
  'labor-forecast-snapshot',
  '15 13,14 * * *',
  $$
  select net.http_post(
    url := 'https://ppwjqifyyihesuoubixk.supabase.co/functions/v1/labor-plan',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'weather_service_key')
    ),
    body := '{"action":"snapshot"}'::jsonb,
    timeout_milliseconds := 120000
  );
  $$
);
