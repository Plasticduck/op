-- Wash Attendant joins the employee roles (Kevan, 2026-12-09). The list is the same on
-- users (0266) and employees (0267) and in src/lib/jobRoles.ts; change all three together.
alter table public.users
  drop constraint users_job_role_check,
  add constraint users_job_role_check
    check (job_role in ('GM', 'AGM', 'Supervisor', 'Tunnel Captain', 'MSA', 'Prep', 'QC', 'Wash Attendant'));

alter table public.employees
  drop constraint employees_job_role_check,
  add constraint employees_job_role_check
    check (job_role in ('GM', 'AGM', 'Supervisor', 'Tunnel Captain', 'MSA', 'Prep', 'QC', 'Wash Attendant'));

comment on column public.users.job_role is
  'Employee role at the wash, set on the Team page: GM, AGM, Supervisor, Tunnel Captain, MSA, Prep, QC or Wash Attendant. Not an Operator permission.';
