-- Development upload alerts (Kevan, 2026-12-16): the dev-upload-alert function emails and texts
-- about new files. It stamps each file here before sending, so a file is announced once
-- however often the page asks.
alter table public.dev_files add column if not exists alerted_at timestamptz;
