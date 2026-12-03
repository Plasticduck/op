-- order-tracker-notify (0275) once a day at 8am Central: pg_cron is UTC, so it fires
-- at 13:00 and 14:00 UTC and the function sends only from the run that lands at 8am in
-- Chicago (one send through CST and CDT).

select cron.unschedule('order-tracker-reminders')
where exists (select 1 from cron.job where jobname = 'order-tracker-reminders');

select cron.schedule(
  'order-tracker-reminders',
  '0 13,14 * * *',
  $$
  select net.http_post(
    url := 'https://ppwjqifyyihesuoubixk.supabase.co/functions/v1/order-tracker-notify',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'weather_service_key')
    ),
    body := '{"action":"remind"}'::jsonb,
    timeout_milliseconds := 120000
  );
  $$
);
