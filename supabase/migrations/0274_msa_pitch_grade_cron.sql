-- msa-pitch-grade (0273) every 20 minutes, off msa-transcripts-sync's :25. Each run
-- collects ended batches and sends the next ungraded transcripts.

select cron.unschedule('msa-pitch-grade')
where exists (select 1 from cron.job where jobname = 'msa-pitch-grade');

select cron.schedule(
  'msa-pitch-grade',
  '10,30,50 * * * *',
  $$
  select net.http_post(
    url := 'https://ppwjqifyyihesuoubixk.supabase.co/functions/v1/msa-pitch-grade',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'weather_service_key')
    ),
    body := '{}'::jsonb,
    timeout_milliseconds := 150000
  );
  $$
);
