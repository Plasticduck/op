-- Employee role for roster staff without a login (Team page, "Roster staff without a
-- login"). Same list as users.job_role (0266). It is what the person does at the wash
-- and grants nothing; employees.role_title stays the Schedule page's default position.
alter table public.employees add column job_role text
  check (job_role in ('GM', 'AGM', 'Supervisor', 'Tunnel Captain', 'MSA', 'Prep', 'QC'));

-- One person, one role. When a roster record is linked to a login (Convert to user,
-- accept_invitation), the login takes the roster role if it has none yet. Kept to the
-- same company, so linking a record can't reach another account's login.
create or replace function public.employees_job_role_to_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.user_id is not null and new.job_role is not null then
    update public.users u
      set job_role = new.job_role
      where u.id = new.user_id
        and u.job_role is null
        and u.account_id = (select l.account_id from public.locations l where l.id = new.location_id);
  end if;
  return null;
end $$;

create trigger employees_job_role_to_user
  after insert or update of user_id on public.employees
  for each row execute function public.employees_job_role_to_user();

-- And a login's role changed on the Team page follows onto their roster record, so
-- employees.job_role is right for everyone.
create or replace function public.users_job_role_to_employees()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.employees e
    set job_role = new.job_role
    where e.user_id = new.id
      and e.job_role is distinct from new.job_role;
  return null;
end $$;

create trigger users_job_role_to_employees
  after update of job_role on public.users
  for each row when (old.job_role is distinct from new.job_role)
  execute function public.users_job_role_to_employees();

revoke execute on function public.employees_job_role_to_user() from public, anon, authenticated;
revoke execute on function public.users_job_role_to_employees() from public, anon, authenticated;
