-- MSA Transcripts (Operations - Admin > /app/msa-transcripts).
--
-- FlexWash records the conversation at the POS / drive-thru microphone for most
-- orders and transcribes it (orders/get-orders-with-audio-recordings, about 45K
-- orders a month across the FlexWash sites, back to July 2026). That is too much to
-- fetch live per page view, so msa-transcripts-sync copies each recorded order here
-- every hour (yesterday and today, so transcripts that arrive late are picked up).
--
-- The recordings carry customer names and the staff's side talk, so only the
-- people in msa_transcripts_reader() can read them: kevan@washlyfe.com (pre-launch)
-- and anyone the super admin grants the page. No write policies: only the sync
-- (service role) writes.
--
-- kind (set by the sync from the order's line items):
--   membership_sale  a line item named "CODE - Plan" (a membership sold or re-signed)
--   retail           a paid wash package with no membership on the order
--   member           an existing member's wash (an UNLMTD item)
--   fleet            a fleet account wash
--   issue            a no-charge "- Issue" wash
--   other            anything else (interior only, courtesy cards, rewash, test wash)
-- A membership opportunity is a retail order or a membership sale.
--
-- topics are keyword matches on the transcript (msa_topics). 'membership' is the
-- membership pitch. Transcripts are partial and noisy, so these are signals, not a
-- verdict on one conversation. Changing msa_topics later needs
-- `update msa_recordings set transcript = transcript` to recompute stored rows.

create or replace function public.msa_topics(t text) returns text[]
language sql immutable parallel safe as $$
  select case when t is null or btrim(t) = '' then '{}'::text[] else array_remove(array[
    case when t ~* '\m(memberships?|members?|unlimited|monthly|a month|per month|every month|club)\M' then 'membership' end,
    case when t ~* '\$\s?\d|\m(dollars?|bucks|price|cost|costs)\M' then 'price' end,
    case when t ~* '\m(mighty|super shine|wonder|protect|protector|ceramic)\M' then 'packages' end,
    case when t ~* '\m(upgrade|upgraded|upgrading|top package|best (one|wash|package))\M' then 'upgrade' end,
    case when t ~* '\m(first month|intro|promo|promotion|special|deal|discount|free)\M' then 'promo' end,
    case when t ~* '\m(cancel|cancell?ation|anytime|any time|no contract|commitment)\M' then 'cancel' end,
    case when t ~* '\m(no thanks|no thank you|not today|i''?m good|i''?m okay|i''?m ok|not interested|maybe next time|just the wash|just a wash|too expensive)\M' then 'declined' end,
    case when t ~* '\m(card|cash|tap|insert|chip|receipt|apple pay)\M' then 'payment' end,
    case when t ~* '\m(damage|damaged|scratch|scratched|broke|broken|dent|dented|mirror|antenna|refund|complaint|manager)\M' then 'complaint' end,
    case when t ~* '\m(welcome|how are you|how''?s it going|how you doing|good (morning|afternoon|evening))\M' then 'greeting' end,
    case when t ~* '\m(fuck\w*|shit\w*|bitch\w*|asshole|damn)\M' then 'profanity' end
  ], null) end
$$;

create table if not exists public.msa_recordings (
  id             text primary key,                -- FlexWash order id
  account_id     uuid not null references public.accounts(id) on delete cascade,
  site_number    int not null,
  car_wash_id    text not null,
  local_at       timestamp not null,              -- the site's local time
  local_date     date generated always as (local_at::date) stored,
  local_hour     smallint generated always as (extract(hour from local_at)::smallint) stored,
  employee_id    text,
  employee_name  text,
  customer_id    text,
  customer_name  text,
  total_cents    int not null default 0,
  kind           text not null check (kind in ('membership_sale', 'retail', 'member', 'fleet', 'issue', 'other')),
  plan_tier      text,                            -- membership_sale only: Mighty / Super Shine / Wonder / Other
  purchased      text[] not null default '{}',
  line_items     jsonb not null default '[]'::jsonb,
  audio_id       text,
  audio_url      text,
  transcript     text,                            -- null until FlexWash transcribes it
  segments       jsonb,                           -- [{speakerLabel, transcript}]
  transcribed    boolean generated always as (btrim(coalesce(transcript, '')) <> '') stored,
  word_count     int generated always as (
                   case when btrim(coalesce(transcript, '')) = '' then 0
                        else coalesce(array_length(regexp_split_to_array(btrim(transcript), '\s+'), 1), 0) end
                 ) stored,
  topics         text[] generated always as (public.msa_topics(transcript)) stored,
  pitched        boolean generated always as ('membership' = any (public.msa_topics(transcript))) stored,
  fts            tsvector generated always as (to_tsvector('english', coalesce(transcript, ''))) stored,
  synced_at      timestamptz not null default now()
);

create index if not exists msa_recordings_date_idx on public.msa_recordings (account_id, local_date desc, local_at desc);
create index if not exists msa_recordings_emp_idx on public.msa_recordings (account_id, employee_name, local_date);
create index if not exists msa_recordings_fts_idx on public.msa_recordings using gin (fts);
create index if not exists msa_recordings_topics_idx on public.msa_recordings using gin (topics);

alter table public.msa_recordings enable row level security;
revoke all on public.msa_recordings from anon;

create or replace function public.msa_transcripts_reader() returns boolean
language sql stable security definer set search_path = public as $$
  select lower(coalesce(auth.jwt() ->> 'email', '')) = any (array['kevan@washlyfe.com'])
      or public.auth_page_granted('/app/msa-transcripts')
$$;

drop policy if exists msa_recordings_read on public.msa_recordings;
create policy msa_recordings_read on public.msa_recordings
  for select to authenticated
  using (account_id = public.auth_account_id() and public.msa_transcripts_reader());

-- The page's dashboard in one call. Runs as the caller, so RLS decides what it sees.
-- p_employee narrows everything but employee_options (the filter's own list).
create or replace function public.msa_transcript_dashboard(
  p_start date, p_end date, p_sites int[] default null, p_employee text default null
) returns jsonb
language sql stable security invoker set search_path = public as $$
  with s as (
    select r.*, r.kind in ('retail', 'membership_sale') as opp, r.kind = 'membership_sale' as sold
    from public.msa_recordings r
    where r.local_date between p_start and p_end
      and (p_sites is null or r.site_number = any (p_sites))
  ),
  b as (select * from s where p_employee is null or s.employee_name = p_employee)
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
    'synced_at', (select max(synced_at) from public.msa_recordings),
    'first_date', (select min(local_date) from public.msa_recordings)
  )
$$;
revoke all on function public.msa_transcript_dashboard(date, date, int[], text) from public, anon;
grant execute on function public.msa_transcript_dashboard(date, date, int[], text) to authenticated;

-- Hourly, a few minutes after sync-site-hourly's top-of-hour run.
select cron.unschedule('msa-transcripts-sync')
where exists (select 1 from cron.job where jobname = 'msa-transcripts-sync');

select cron.schedule(
  'msa-transcripts-sync',
  '25 * * * *',
  $$
  select net.http_post(
    url := 'https://ppwjqifyyihesuoubixk.supabase.co/functions/v1/msa-transcripts-sync',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'weather_service_key')
    ),
    body := '{}'::jsonb,
    timeout_milliseconds := 150000
  );
  $$
);
