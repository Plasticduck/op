-- Operations - Admin isn't for Manager level (Kevan, 2026-12-28). The pages Managers still had
-- are Violations and Market Explorer; Bonuses was already off their menu. Their records follow
-- the page, so Operator AI and direct requests don't show them either. A super admin page grant
-- still opens one for a person. Market Explorer has no records of its own.
create function public.auth_above_manager() returns boolean
language sql stable security definer set search_path to 'public' as $$
  select coalesce(public.auth_perm_role() in ('owner', 'regional_manager', 'executive', 'finance'), false)
$$;
revoke all on function public.auth_above_manager() from public, anon;
grant execute on function public.auth_above_manager() to authenticated;

create policy site_violations_page on public.site_violations as restrictive for all to authenticated
  using ((select public.auth_above_manager()) or (select public.auth_page_granted('/app/violations')))
  with check ((select public.auth_above_manager()) or (select public.auth_page_granted('/app/violations')));
create policy ops_attachments_violation_page on public.ops_attachments as restrictive for all to authenticated
  using (entity_type <> 'violation' or (select public.auth_above_manager()) or (select public.auth_page_granted('/app/violations')))
  with check (entity_type <> 'violation' or (select public.auth_above_manager()) or (select public.auth_page_granted('/app/violations')));
create policy gm_bonus_base_page on public.gm_bonus_base as restrictive for all to authenticated
  using ((select public.auth_above_manager()) or (select public.auth_page_granted('/app/bonuses')))
  with check ((select public.auth_above_manager()) or (select public.auth_page_granted('/app/bonuses')));
create policy gm_bonus_months_page on public.gm_bonus_months as restrictive for all to authenticated
  using ((select public.auth_above_manager()) or (select public.auth_page_granted('/app/bonuses')))
  with check ((select public.auth_above_manager()) or (select public.auth_page_granted('/app/bonuses')));
