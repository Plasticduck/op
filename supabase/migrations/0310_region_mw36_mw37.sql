-- The two new sites join a region (Kevan, 2026-12-23): MW36 (Monahans) goes to Permian Basin -
-- Odessa, MW37 (Wolfforth) to the Lubbock Region. Mighty Wash only. Region-driven emails and
-- texts follow this setting; the hard-coded lists changed alongside.
do $$
declare
  acct constant uuid := '54f3e299-1f61-4ed2-9921-3d02160b72e6';
  mv record;
  site text;
  regs jsonb;
begin
  select company_settings->'regions' into regs from public.accounts where id = acct for update;
  for mv in select * from (values ('MW36', 'Permian Basin - Odessa'), ('MW37', 'Lubbock Region')) as v(name, region) loop
    select l.id::text into site from public.locations l where l.account_id = acct and l.name = mv.name;
    if site is null then raise exception '% not found', mv.name; end if;
    if not exists (select 1 from jsonb_array_elements(regs) r where r->>'name' = mv.region) then raise exception '% not found', mv.region; end if;
    -- Out of any region it's in, then onto the end of its own.
    select jsonb_agg(jsonb_set(t.r, '{siteIds}', (coalesce(t.r->'siteIds', '[]'::jsonb) - site)
             || case when t.r->>'name' = mv.region then jsonb_build_array(site) else '[]'::jsonb end) order by t.ord)
      into regs from jsonb_array_elements(regs) with ordinality as t(r, ord);
  end loop;
  update public.accounts set company_settings = jsonb_set(company_settings, '{regions}', regs) where id = acct;
end $$;
