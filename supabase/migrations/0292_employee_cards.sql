-- Employee cards (Kevan, 2026-12-16): what a manager knows about each person that a
-- schedule has to respect, so AI suggest (suggest-schedule) doesn't put someone on a
-- shift they can't work or aren't suited for. Edited on the Employees page, the
-- employee's page and the Schedule grid. One row per employee, kept out of employees
-- itself so the iSolved roster sync (which upserts employees) never touches it.
-- The person's main position stays employees.job_role; the card adds what else they
-- can work.

-- availability: ISO weekday ('1' Monday to '7' Sunday) -> {"off": true}, or
-- {"from": "HH:MM", "to": "HH:MM"} for the hours they can work that day. A weekday
-- left out means any time. Same day only: a window can't run past midnight.
create or replace function public.employee_card_availability_ok(a jsonb)
returns boolean language sql immutable set search_path = public as $$
  select jsonb_typeof(a) = 'object' and not exists (
    select 1 from jsonb_each(a) e
    where e.key not in ('1', '2', '3', '4', '5', '6', '7')
       or not (
         e.value = '{"off": true}'::jsonb
         or (
           jsonb_typeof(e.value) = 'object'
           and (select count(*) from jsonb_object_keys(e.value)) = 2
           and coalesce(e.value->>'from', '') ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'
           and coalesce(e.value->>'to', '') ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'
           and e.value->>'from' < e.value->>'to'
         )
       )
  )
$$;

create table public.employee_cards (
  employee_id uuid primary key references public.employees(id) on delete cascade,
  account_id uuid not null default public.auth_account_id() references public.accounts(id) on delete cascade,
  availability jsonb not null default '{}'::jsonb check (public.employee_card_availability_ok(availability)),
  employment text check (employment in ('full_time', 'part_time')),
  min_week_hours numeric(3,1) check (min_week_hours between 0 and 80),
  max_week_hours numeric(3,1) check (max_week_hours between 0 and 80),
  max_days smallint check (max_days between 1 and 7),
  preferred_shift text check (preferred_shift in ('opener', 'mid', 'closer', 'evening')),
  -- Positions they can also work besides their job role: the job roles list
  -- (src/lib/jobRoles.ts, employees_job_role_check in 0282). Change them together.
  also_positions text[] not null default '{}'
    check (also_positions <@ array['GM', 'AGM', 'Supervisor', 'Tunnel Captain', 'MSA', 'Prep', 'QC', 'Wash Attendant']),
  -- Trusted to open / close the site (keys, alarm, cash). null: not said.
  can_open boolean,
  can_close boolean,
  notes text not null default '' check (length(notes) <= 1000),
  updated_at timestamptz not null default now(),
  updated_by uuid references public.users(id) on delete set null,
  check (min_week_hours is null or max_week_hours is null or min_week_hours <= max_week_hours)
);

-- Who last changed a card, from the login and not from what the page sends.
create or replace function public.employee_cards_stamp()
returns trigger language plpgsql set search_path = public as $$
begin
  new.updated_at := now();
  new.updated_by := auth.uid();
  return new;
end $$;
create trigger employee_cards_stamp
  before insert or update on public.employee_cards
  for each row execute function public.employee_cards_stamp();

-- Same people as the employee row itself (employees_select / employees_write in 0006):
-- an Admin, or a manager of the employee's site.
alter table public.employee_cards enable row level security;

create policy employee_cards_select on public.employee_cards
  for select to authenticated
  using (
    account_id = (select public.auth_account_id())
    and (select public.auth_is_manager_plus())
    and exists (select 1 from public.employees e where e.id = employee_id and public.auth_has_location(e.location_id))
  );
create policy employee_cards_write on public.employee_cards
  for all to authenticated
  using (
    account_id = (select public.auth_account_id())
    and (select public.auth_is_manager_plus())
    and exists (select 1 from public.employees e where e.id = employee_id and public.auth_has_location(e.location_id))
  )
  with check (
    account_id = (select public.auth_account_id())
    and (select public.auth_is_manager_plus())
    and exists (select 1 from public.employees e where e.id = employee_id and public.auth_has_location(e.location_id))
  );
