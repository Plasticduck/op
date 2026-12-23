-- Bonus NEW: only the site's Regional Manager verifies a GM's requirements (Kevan, 2026-12-23),
-- instead of each department's head. Departments stay as the way the list is grouped.
--
--   Who a site's Regional Manager is comes from the saved regions, the same lookup the site
--   audits use (site_audit_v2_rm_map). The super admin can verify too, which covers the sites
--   with no Regional Manager.
--   bonus_departments.reviewers and reviewer_note are no longer read; what was in them is kept.

comment on column public.bonus_departments.reviewers is 'Unused since 0311 (the site''s Regional Manager verifies).';
comment on column public.bonus_departments.reviewer_note is 'Unused since 0311 (the site''s Regional Manager verifies).';

create function public.bonus__can_verify(p_location uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select public.bonus_can_open() and (public.auth_is_super_admin() or exists (
    select 1 from public.site_audit_v2_rm_map(public.auth_account_id()) m
    where m.location_id = p_location and m.user_id = auth.uid()))
$$;
revoke execute on function public.bonus__can_verify(uuid) from public, anon, authenticated;

do $$
declare
  f text := pg_get_functiondef('public.bonus_month(date)'::regprocedure);
  g text;
begin
  g := replace(f, $o$'name', d.name, 'reviewers', d.reviewers,
        'reviewer_names', coalesce((select jsonb_agg(coalesce(nullif(u.name, ''), u.email) order by u.name)
          from users u where u.id = any(d.reviewers) and u.account_id = v_acct), '[]'::jsonb),
        'reviewer_note', d.reviewer_note, 'guidance'$o$, $n$'name', d.name, 'guidance'$n$);
  if g = f then raise exception 'bonus_month has changed (reviewers)'; end if;
  f := g;
  g := replace(f, $o$'violation_types', d.violation_types,
        'can_review', v_super or auth.uid() = any(d.reviewers)) order by$o$, $n$'violation_types', d.violation_types) order by$n$);
  if g = f then raise exception 'bonus_month has changed (can_review)'; end if;
  f := g;
  g := replace(f, $o$    'requirements', coalesce(($o$, $n$    -- Each site's Regional Manager (null name = none), and whether this person may verify it.
    'verifiers', coalesce((
      select jsonb_agg(jsonb_build_object('location_id', l.id, 'name', m.name,
        'can_verify', v_super or coalesce(m.user_id = auth.uid(), false)))
      from locations l left join site_audit_v2_rm_map(v_acct) m on m.location_id = l.id
      where l.account_id = v_acct), '[]'::jsonb),
    'requirements', coalesce(($n$);
  if g = f then raise exception 'bonus_month has changed (requirements)'; end if;
  execute g;

  f := pg_get_functiondef('public.bonus_mark(uuid,uuid,date,text,text,text,text,date)'::regprocedure);
  g := replace(f, $o$  if r.id is null or not public.bonus__can_review(r.department_id) then
    raise exception 'You can only mark requirements for your own department.';
  end if;$o$, $n$  if not public.bonus__can_verify(p_location) then
    raise exception 'Only the site''s Regional Manager can verify this.';
  end if;
  if r.id is null then raise exception 'That requirement was not found.'; end if;$n$);
  if g = f then raise exception 'bonus_mark has changed'; end if;
  execute g;
end $$;
drop function public.bonus__can_review(uuid);

drop function public.bonus_department_save(uuid, uuid[], text, text, text);
create function public.bonus_department_save(p_department uuid, p_open_question text, p_guidance text)
returns void language plpgsql security definer set search_path = public as $$
declare v_old jsonb;
begin
  if not public.auth_is_super_admin() then raise exception 'Only the page owner can change a department.'; end if;
  select jsonb_build_object('open_question', open_question, 'guidance', guidance) into v_old
    from bonus_departments where id = p_department and account_id = public.auth_account_id() for update;
  if v_old is null then raise exception 'That department was not found.'; end if;
  update bonus_departments set open_question = btrim(coalesce(p_open_question, '')), guidance = btrim(coalesce(p_guidance, ''))
    where id = p_department;
  perform bonus__log('department', jsonb_build_object('id', p_department, 'open_question', p_open_question, 'guidance', p_guidance, 'before', v_old));
end $$;
revoke execute on function public.bonus_department_save(uuid, text, text) from public, anon, authenticated;
grant execute on function public.bonus_department_save(uuid, text, text) to authenticated;
