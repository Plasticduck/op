-- Site Audit NEW (form 2): each audit is Official or Unofficial (Kevan, 2026-12-28), picked
-- after the site when it's started and changeable until it's submitted. Only official audits
-- reach Bonus NEW: an unofficial one neither pays nor shows failed items there. Null on form 1,
-- which doesn't ask, and on drafts started before this.
alter table public.site_audits_v2 add column official boolean;
alter table public.site_audits_v2 add constraint site_audits_v2_official_chosen
  check (form_version = 1 or status = 'draft' or official is not null);

do $$
declare
  f text := pg_get_functiondef('public.bonus_month(date)'::regprocedure);
  g text;
begin
  g := replace(f, 'where a.account_id = v_acct and a.status = ''submitted''',
                  'where a.account_id = v_acct and a.status = ''submitted'' and a.official is distinct from false');
  if g = f then raise exception 'bonus_month has changed'; end if;
  execute g;
end $$;
