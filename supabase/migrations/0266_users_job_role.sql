-- Employee role on the Team page (Kevan, 2026-11-30): what each person does at the
-- wash, picked from a fixed list. It's separate from `role` / `role_category`, which
-- decide what they can do in Operator, and grants nothing. Admins set it for anyone
-- (users_update already allows owners); empty means not set.
alter table public.users add column job_role text
  check (job_role in ('GM', 'AGM', 'Supervisor', 'Tunnel Captain', 'MSA', 'Prep', 'QC'));

comment on column public.users.job_role is
  'Employee role at the wash, set on the Team page: GM, AGM, Supervisor, Tunnel Captain, MSA, Prep or QC. Not an Operator permission.';
