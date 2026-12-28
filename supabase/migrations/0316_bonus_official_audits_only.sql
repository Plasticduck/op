-- Bonus NEW uses only Official audits (Kevan, 2026-12-28). 0315 left out unofficial ones; this
-- also leaves out the live Site Audits (official is null), whose failed items still waited for
-- the Regional Manager's review under the requirements Operator watches.
do $$
declare
  f text := pg_get_functiondef('public.bonus_month(date)'::regprocedure);
  g text;
begin
  g := replace(f, 'a.status = ''submitted'' and a.official is distinct from false', 'a.status = ''submitted'' and a.official is true');
  g := replace(g, '-- Every site audit submitted in the month:', '-- Every Official site audit submitted in the month:');
  if g = f then raise exception 'bonus_month has changed'; end if;
  execute g;
end $$;
