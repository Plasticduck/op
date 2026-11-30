// A person's employee role at the wash (users.job_role, migration 0266), set on the
// Team page. Separate from their Operator role (Admin, manager...), and it grants
// nothing. The database accepts exactly these, so change both together.
export const JOB_ROLES = ['GM', 'AGM', 'Supervisor', 'Tunnel Captain', 'MSA', 'Prep', 'QC'] as const
export type JobRole = (typeof JOB_ROLES)[number]
