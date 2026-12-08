-- Retail cars (FlexWash single washes, the washes that weren't a member's) per
-- site and day, for Dashboard - NEW's Retail Opps column against the FP&A
-- model's Retail Cars forecast. Filled by sync-site-daily from each site's
-- FlexWash cutover on; SiteWatch doesn't split retail from member washes, so
-- DRB days stay null (unknown, not zero).
alter table public.site_daily_metrics add column if not exists flex_retail_cars numeric;

comment on column public.site_daily_metrics.flex_retail_cars is
  'FlexWash single (non-member) washes that day; null where unknown (SiteWatch days, or before it was stored).';
