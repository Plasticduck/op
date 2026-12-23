-- Site Audit NEW (Kevan, 2026-12-23): the site audit on a second form, scored the way
-- the GM bonus program scores it (form 2 in src/features/opssuite/siteauditnew/form.ts).
-- It's Kevan's only for now, at /app/site-audit-new, and works like Site Audits: the
-- same table, drafts, photos, follow-up and emails, told apart by form_version.
--
-- 1. Form 2 rows are hidden from everyone but the super admin and anyone they grant the
--    page, so they can't turn up on the live Site Audits page, in a Regional Manager's
--    Needs Attention, or in an answer from Operator AI. To open it to everyone, drop
--    site_audits_v2_form and the check in site_audit_v2_respond.
-- 2. Scores keep two decimals (one failed item is 96.88).
-- 3. The Bonus NEW page still reads only the live form's audits.

alter table public.site_audits_v2
  alter column score type numeric(5,2),
  add constraint site_audits_v2_form_version check (form_version in (1, 2));

create or replace function public.site_audit_v2_form_ok(p_version int)
returns boolean
language sql stable security definer set search_path = public as $$
  select p_version = 1 or public.auth_is_super_admin() or public.auth_page_granted('/app/site-audit-new')
$$;
revoke all on function public.site_audit_v2_form_ok(int) from public, anon;
grant execute on function public.site_audit_v2_form_ok(int) to authenticated;

-- Restrictive: on top of the rules every audit already has, for every kind of access.
create policy site_audits_v2_form on public.site_audits_v2 as restrictive for all to authenticated
  using (public.site_audit_v2_form_ok(form_version))
  with check (public.site_audit_v2_form_ok(form_version));

-- An audit stays on the form it was started on.
create or replace function public.site_audits_v2_keep_form() returns trigger
language plpgsql set search_path = public as $$
begin
  new.form_version := old.form_version;
  return new;
end $$;
create trigger site_audits_v2_keep_form before update on public.site_audits_v2
  for each row execute function public.site_audits_v2_keep_form();

-- The two functions below read the table past its row rules, so they need the check
-- themselves. Each is changed in place, one line, from 0256 and 0307.
do $$
declare
  f text;
  g text;
begin
  f := pg_get_functiondef('public.site_audit_v2_respond(uuid, jsonb, text, boolean)'::regprocedure);
  g := replace(f, 'or not public.site_audit_v2_can_use() then',
                  'or not public.site_audit_v2_can_use() or not public.site_audit_v2_form_ok(a.form_version) then');
  if g = f then raise exception 'site_audit_v2_respond has changed'; end if;
  execute g;

  f := pg_get_functiondef('public.bonus_month(date)'::regprocedure);
  g := replace(f, 'where a.account_id = v_acct and a.status = ''submitted''',
                  'where a.account_id = v_acct and a.status = ''submitted'' and a.form_version = 1');
  if g = f then raise exception 'bonus_month has changed'; end if;
  execute g;
end $$;
