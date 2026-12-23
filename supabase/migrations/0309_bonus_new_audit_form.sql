-- Bonus NEW pays on the audits taken on Site Audit NEW, form 2 (Kevan, 2026-12-23), while
-- the live Site Audits stay as they are. bonus_month returns every audit again with the form
-- it was on: the page pays on form 2 only, and both forms' failed items still show under the
-- requirements Operator watches. Changed in place from 0307 and 0308.
do $$
declare
  f text := pg_get_functiondef('public.bonus_month(date)'::regprocedure);
  g text;
begin
  g := replace(f, 'a.status = ''submitted'' and a.form_version = 1', 'a.status = ''submitted''');
  if g = f then raise exception 'bonus_month has changed (filter)'; end if;
  f := g;
  g := replace(f, 'jsonb_build_object(''id'', a.id, ''location_id'', a.location_id, ''auditor''',
                  'jsonb_build_object(''id'', a.id, ''form'', a.form_version, ''location_id'', a.location_id, ''auditor''');
  if g = f then raise exception 'bonus_month has changed (columns)'; end if;
  execute g;
end $$;
