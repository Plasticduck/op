-- How many memberships recharged per site and day, beside the recharge dollars. Filled by
-- sync-site-daily: SiteWatch's "ARM Plans Recharged" lines and FlexWash's rebilled memberships.
-- Converted sites still bill their older members in SiteWatch, so a site's count is the two added.
alter table public.site_daily_metrics
  add column if not exists drb_recharges int,
  add column if not exists flex_recharges int;
comment on column public.site_daily_metrics.drb_recharges is 'Memberships recharged in SiteWatch that day (count). Null = not synced.';
comment on column public.site_daily_metrics.flex_recharges is 'Memberships rebilled in FlexWash that day (count). Null = not on FlexWash or not synced.';
