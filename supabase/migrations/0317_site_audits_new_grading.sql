-- The bonus-program audit (form 2, "Site Audit NEW") becomes Site Audits for everyone who had
-- Site Audits (Kevan, 2026-12-28): the same people, at the same sites. Form 1 becomes the old
-- grading system: its audits stay readable and its open ones can still be acknowledged, but no
-- new ones start.
drop policy site_audits_v2_form on public.site_audits_v2;

do $$
declare
  f text := pg_get_functiondef('public.site_audit_v2_respond(uuid,jsonb,text,boolean)'::regprocedure);
  g text;
begin
  g := replace(f, ' or not public.site_audit_v2_form_ok(a.form_version)', '');
  if g = f then raise exception 'site_audit_v2_respond has changed'; end if;
  execute g;
end $$;

drop function public.site_audit_v2_form_ok(integer);

-- A tab still open on the old form would start an audit that doesn't count.
create function public.site_audits_v2_no_old_form() returns trigger
language plpgsql set search_path = public as $$
begin
  if new.form_version = 1 then
    raise exception 'Site Audits has a new form. Refresh the page, then start the audit again.' using errcode = 'P0001';
  end if;
  return new;
end $$;
revoke all on function public.site_audits_v2_no_old_form() from public, anon, authenticated;
create trigger site_audits_v2_no_old_form before insert on public.site_audits_v2
  for each row execute function public.site_audits_v2_no_old_form();
