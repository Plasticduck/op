-- Why an emailed utility report has no file (a OneDrive link, a picture, another file type),
-- so the page can say what to send instead. Empty when the file was kept.
alter table public.utility_reports add column if not exists problem text;
