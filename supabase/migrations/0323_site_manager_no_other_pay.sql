-- Operator AI: a regular manager's login that covers several sites can't read pay.
--
-- Kevan, 2026-12-30: a regular manager may see pay only for people at their own site.
-- Row-level security already keeps a one-site login to its site's roster. A login
-- assigned to several sites has no one site to call theirs, so its queries go through
-- the ai_no_pay views, with the same refusals as the shared office login (0210).
-- Labor hours and pay in iSolved follow the same rule in _shared/site_manager.ts.

create or replace function public.auth_ai_no_pay()
returns boolean
language sql
stable
security definer
set search_path to 'public'
as $function$
  select coalesce((
    select u.role_category = 'corporate_display'
      or (u.role = 'manager' and u.role_category is null
          and u.account_id = '54f3e299-1f61-4ed2-9921-3d02160b72e6'
          and coalesce(cardinality(u.location_ids), 0) > 1)
    from public.users u where u.id = auth.uid()
  ), false);
$function$;
revoke all on function public.auth_ai_no_pay() from public, anon;
grant execute on function public.auth_ai_no_pay() to authenticated, service_role;

create or replace function public.operator_ask_sql(query text)
returns jsonb
language plpgsql
set search_path to 'public'
as $function$
declare
  result jsonb;
  q text := query;
  lowered text;
  nl int;
  who text := concat_ws('|', current_user, current_setting('request.jwt.claims', true), current_setting('request.jwt.claim.sub', true));
begin
  -- Drop leading whitespace and comments. An unclosed /* or a nested comment
  -- leaves text that doesn't start with SELECT, so it's refused below.
  loop
    q := regexp_replace(q, '^\s+', '');
    if left(q, 2) = '--' then
      nl := position(E'\n' in q);
      q := case when nl = 0 then '' else substr(q, nl + 1) end;
    elsif left(q, 2) = '/*' and position('*/' in q) > 0 then
      q := substr(q, position('*/' in q) + 2);
    else
      exit;
    end if;
  end loop;
  q := regexp_replace(q, '\s+$', '');

  -- Allow one optional trailing semicolon; reject any other statement break so a
  -- second stacked statement cannot ride along.
  if right(q, 1) = ';' then
    q := regexp_replace(left(q, length(q) - 1), '\s+$', '');
  end if;
  if position(';' in q) > 0 then
    raise exception 'Only a single statement is allowed';
  end if;

  lowered := lower(q);
  if lowered !~ '^(select|with)\s' then
    raise exception 'Only SELECT queries are allowed';
  end if;
  -- Block data-modifying keywords (covers data-modifying CTEs too). The read-only
  -- transaction below is the belt-and-suspenders backstop.
  if lowered ~ '\y(insert|update|delete|drop|alter|truncate|grant|revoke|create|comment|copy|vacuum|reindex|refresh|call|merge|attach|detach)\y' then
    raise exception 'Only read-only SELECT queries are allowed';
  end if;

  -- Nothing may write the request's settings: not directly, not through a function that
  -- runs a string as SQL, not with the name spelled in unicode escapes.
  if lowered ~ 'set_config|_to_xml|\y(ts_stat|ts_rewrite|realtime)\y|u&"' then
    raise exception 'That query uses a function that is not allowed here';
  end if;

  -- The shared office login, and a manager's login over several sites, can't read pay. Past the pay names themselves, this
  -- refuses the ways around the views: naming the real tables, hiding a name with a
  -- comment or unicode escape, reading the catalogs, or running SQL held in a string.
  if public.auth_ai_no_pay() then
    if lowered ~ '\y(hourly_rate|pin_hash|tips|gm_bonus_base|gm_bonus_months|event_pay_requests|per_diem_requests|mileage_requests)\y'
      or lowered ~ '\ypublic"?\s*\.'
      or lowered ~ '\y(pg_\w+|information_schema|set_config|\w+_to_xml\w*|ts_stat|ts_rewrite)\y'
      or lowered ~ '/\*|--|u&"'
    then
      raise exception 'This login cannot read pay information, so that query is not allowed.';
    end if;
    set local search_path = ai_no_pay, public;
  end if;

  set local statement_timeout = '8s';
  set local transaction_read_only = on;

  execute format(
    'select coalesce(jsonb_agg(row_to_json(t)), ''[]''::jsonb) from (select * from (%s' || chr(10) || ') sub limit 1000) t',
    q
  ) into result;

  -- The backstop for any way of switching the check above doesn't know about.
  if who is distinct from concat_ws('|', current_user, current_setting('request.jwt.claims', true), current_setting('request.jwt.claim.sub', true)) then
    raise exception 'That query is not allowed here';
  end if;
  return result;
end;
$function$;

revoke all on function public.operator_ask_sql(text) from public, anon;
grant execute on function public.operator_ask_sql(text) to authenticated, service_role;
