-- Spotless: Mighty Wash no longer has a management contract there (Kevan, 2026-12-23). It stays
-- in the site list, and leaves the regions, the dashboards, display mode and both bonus pages.
-- Nothing recorded for it is deleted.
alter table public.locations add column managed boolean not null default true;
comment on column public.locations.managed is
  'False = still in the site list, but left off the dashboards, display mode and bonuses (useManagedLocations in the app).';

do $$
declare
  acct constant uuid := '54f3e299-1f61-4ed2-9921-3d02160b72e6';
  site text;
  regs jsonb;
begin
  update public.locations set managed = false where account_id = acct and name = 'Spotless' returning id::text into strict site;
  select company_settings->'regions' into regs from public.accounts where id = acct for update;
  select jsonb_agg(jsonb_set(t.r, '{siteIds}', coalesce(t.r->'siteIds', '[]'::jsonb) - site) order by t.ord)
    into regs from jsonb_array_elements(regs) with ordinality as t(r, ord);
  update public.accounts set company_settings = jsonb_set(company_settings, '{regions}', regs) where id = acct;
end $$;
