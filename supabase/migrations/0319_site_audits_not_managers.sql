-- Manager level never sees Site Audits (Kevan, 2026-12-28): Admins, Regional Managers (who
-- acknowledge them) and Executives do, the same as RM Site Reviews. Store logins are Managers.
-- The super admin's page grant still opens it for one person.
create or replace function public.site_audit_v2_can_use() returns boolean
language sql stable security definer set search_path to 'public' as $$
  select coalesce(public.auth_perm_role() in ('owner', 'regional_manager', 'executive'), false)
      or public.auth_page_granted('/app/site-audits')
$$;

-- The earliest audits, their files and every audit photo were readable by the whole account,
-- so hiding the page alone would leave them to Operator AI and direct links.
create policy site_audits_page on public.site_audits as restrictive for all to authenticated
  using ((select public.site_audit_v2_can_use())) with check ((select public.site_audit_v2_can_use()));
create policy ops_attachments_audit_page on public.ops_attachments as restrictive for all to authenticated
  using (entity_type <> 'audit' or (select public.site_audit_v2_can_use()))
  with check (entity_type <> 'audit' or (select public.site_audit_v2_can_use()));
create policy "site audit photos page" on storage.objects as restrictive for all to authenticated
  using (bucket_id <> 'site-audit-photos' or (select public.site_audit_v2_can_use()))
  with check (bucket_id <> 'site-audit-photos' or (select public.site_audit_v2_can_use()));
