-- msa_recordings (0269) read rule, evaluated once per query instead of per row.
-- Written as plain calls, Postgres ran auth_account_id() and msa_transcripts_reader()
-- (which looks up page_access) for each of ~120K rows, and the dashboard took over
-- two minutes. Wrapped in (select ...) they run once, as an init plan.
-- The dashboard also stops carrying the transcript text through its working set.

drop policy if exists msa_recordings_read on public.msa_recordings;
create policy msa_recordings_read on public.msa_recordings
  for select to authenticated
  using (account_id = (select public.auth_account_id()) and (select public.msa_transcripts_reader()));

create or replace function public.msa_transcript_dashboard(
  p_start date, p_end date, p_sites int[] default null, p_employee text default null
) returns jsonb
language sql stable security invoker set search_path = public as $$
  with s as materialized (
    select r.local_date, r.local_hour, r.site_number, r.employee_name, r.kind, r.plan_tier, r.purchased,
           r.transcribed, r.pitched, r.word_count, r.topics, r.synced_at,
           r.kind in ('retail', 'membership_sale') as opp, r.kind = 'membership_sale' as sold
    from public.msa_recordings r
    where r.local_date between p_start and p_end
      and (p_sites is null or r.site_number = any (p_sites))
  ),
  b as materialized (select * from s where p_employee is null or s.employee_name = p_employee)
  select jsonb_build_object(
    'totals', (
      select jsonb_build_object(
        'recorded', count(*),
        'transcribed', count(*) filter (where transcribed),
        'avg_words', coalesce(round(avg(word_count) filter (where transcribed)), 0),
        'opps', count(*) filter (where opp),
        'sold', count(*) filter (where sold),
        'opp_t', count(*) filter (where opp and transcribed),
        'opp_p', count(*) filter (where opp and pitched),
        'sold_t', count(*) filter (where sold and transcribed),
        'sold_p', count(*) filter (where sold and pitched),
        'employees', count(distinct employee_name),
        'sites', count(distinct site_number),
        'days', count(distinct local_date)
      ) from b
    ),
    'kinds', coalesce((select jsonb_object_agg(kind, n) from (select kind, count(*) n from b group by kind) k), '{}'::jsonb),
    'by_day', coalesce((
      select jsonb_agg(d order by d.date) from (
        select local_date as date, count(*) as recorded,
               count(*) filter (where opp) as opps, count(*) filter (where sold) as sold,
               count(*) filter (where opp and transcribed) as opp_t, count(*) filter (where opp and pitched) as opp_p
        from b group by local_date
      ) d
    ), '[]'::jsonb),
    'by_hour', coalesce((
      select jsonb_agg(h order by h.hour) from (
        select local_hour as hour, count(*) as recorded,
               count(*) filter (where opp) as opps, count(*) filter (where sold) as sold,
               count(*) filter (where opp and transcribed) as opp_t, count(*) filter (where opp and pitched) as opp_p
        from b group by local_hour
      ) h
    ), '[]'::jsonb),
    'by_employee', coalesce((
      select jsonb_agg(e order by e.sold desc, e.recorded desc) from (
        select coalesce(employee_name, '(No employee)') as name,
               array_agg(distinct site_number order by site_number) as sites,
               count(*) as recorded, count(*) filter (where opp) as opps, count(*) filter (where sold) as sold,
               count(*) filter (where opp and transcribed) as opp_t, count(*) filter (where opp and pitched) as opp_p,
               count(*) filter (where sold and transcribed) as sold_t, count(*) filter (where sold and pitched) as sold_p,
               coalesce(round(avg(word_count) filter (where transcribed)), 0) as avg_words,
               count(*) filter (where 'declined' = any (topics)) as declined,
               count(*) filter (where 'profanity' = any (topics)) as profanity,
               count(*) filter (where sold and plan_tier = 'Mighty') as mighty,
               count(*) filter (where sold and plan_tier = 'Super Shine') as super,
               count(*) filter (where sold and plan_tier = 'Wonder') as wonder
        from b group by coalesce(employee_name, '(No employee)')
      ) e
    ), '[]'::jsonb),
    'by_site', coalesce((
      select jsonb_agg(x order by x.site_number) from (
        select site_number, count(*) as recorded, count(distinct employee_name) as employees,
               count(*) filter (where opp) as opps, count(*) filter (where sold) as sold,
               count(*) filter (where opp and transcribed) as opp_t, count(*) filter (where opp and pitched) as opp_p,
               count(*) filter (where sold and transcribed) as sold_t, count(*) filter (where sold and pitched) as sold_p,
               count(*) filter (where transcribed) as transcribed
        from b group by site_number
      ) x
    ), '[]'::jsonb),
    'topics', coalesce((
      select jsonb_agg(t order by t.n desc) from (
        select topic, count(*) as n,
               count(*) filter (where opp) as opp, count(*) filter (where sold) as sold
        from b, unnest(topics) as topic group by topic
      ) t
    ), '[]'::jsonb),
    'tiers', coalesce((
      select jsonb_object_agg(tier, n) from (select coalesce(plan_tier, 'Other') as tier, count(*) n from b where sold group by 1) t
    ), '{}'::jsonb),
    'packages', coalesce((
      select jsonb_agg(p order by p.n desc) from (
        select item as name, count(*) as n from b, unnest(purchased) as item
        where kind = 'retail' group by item order by count(*) desc limit 8
      ) p
    ), '[]'::jsonb),
    'employee_options', coalesce((
      select jsonb_agg(e order by e) from (select distinct employee_name as e from s where employee_name is not null) x
    ), '[]'::jsonb),
    -- Newest sync and oldest day across the whole table, from the indexed date.
    'synced_at', (select max(r.synced_at) from public.msa_recordings r where r.local_date >= current_date - 2),
    'first_date', (select min(r.local_date) from public.msa_recordings r)
  )
$$;
