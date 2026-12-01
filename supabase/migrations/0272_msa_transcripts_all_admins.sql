-- MSA Transcripts opens to every Admin (owner role), not just kevan@washlyfe.com
-- (Kevan, 2026-12-01). Anyone else still needs a page grant from the super admin.
-- Managers, Regional Managers, Executives and the Corporate Display login are
-- manager-role logins, so they stay out unless granted.

create or replace function public.msa_transcripts_reader() returns boolean
language sql stable security definer set search_path = public as $$
  select public.auth_role() = 'owner' or public.auth_page_granted('/app/msa-transcripts')
$$;
