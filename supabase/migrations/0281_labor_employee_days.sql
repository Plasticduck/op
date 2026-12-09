-- Each person's worked days per site from iSolved: hours and punch times in the
-- site's local time ("07:58-16:30"; an open punch ends in "-"), keyed by iSolved
-- employee number (matched to employees.isolved_number), no names or pay.
-- AI suggest on the Schedule page (suggest-schedule) learns who works which days and
-- hours from it. Written by labor-plan's actuals run; read by the service role only:
-- row-level security is on with no policies, so no signed-in user can read it.
create table if not exists public.labor_employee_days (
  account_id uuid not null references public.accounts(id) on delete cascade,
  site_number int not null,
  date date not null,
  isolved_number text not null,
  pay_type text, -- 'Hourly' / 'Salary'
  hours numeric not null default 0,
  punches text[] not null default '{}',
  synced_at timestamptz not null default now(),
  primary key (account_id, site_number, date, isolved_number)
);
create index if not exists labor_employee_days_person on public.labor_employee_days (account_id, isolved_number, date);
alter table public.labor_employee_days enable row level security;
