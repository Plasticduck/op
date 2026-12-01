-- msa_recordings (0269) without its full-text column and index: they were about
-- half of each row's 3.6 KB, and the page's transcript search is always inside a
-- date range, where a plain ILIKE over the transcript is quick. At ~45K recordings
-- a month that keeps the table near 2 KB a row.

drop index if exists public.msa_recordings_fts_idx;
alter table public.msa_recordings drop column if exists fts;
