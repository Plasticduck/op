-- Operator AI attachments (2026-12-16): photos and documents a person adds to a
-- question. The page uploads each file to the private ai-attachments bucket under
-- the person's own folder (<user id>/<random id>/<name>): photos as JPEG, PDFs as
-- they are, spreadsheets and Word files as their text. ask-operator reads them as
-- the person and hands them to the model. ai_messages.attachments lists what each
-- question carried ({path, name, kind, type, size}), so a reopened conversation
-- shows them and follow-up questions can still read them. Deleting a conversation
-- in the app removes its files first.
alter table public.ai_messages add column if not exists attachments jsonb;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('ai-attachments', 'ai-attachments', false, 20 * 1024 * 1024,
  array['image/jpeg', 'image/png', 'image/gif', 'image/webp', 'application/pdf', 'text/plain'])
on conflict (id) do nothing;

-- Each person's files are theirs alone, as their conversations are.
drop policy if exists "ai attachments read" on storage.objects;
create policy "ai attachments read" on storage.objects for select
  using (bucket_id = 'ai-attachments' and (storage.foldername(name))[1] = auth.uid()::text);
drop policy if exists "ai attachments write" on storage.objects;
create policy "ai attachments write" on storage.objects for insert
  with check (bucket_id = 'ai-attachments' and (storage.foldername(name))[1] = auth.uid()::text);
drop policy if exists "ai attachments delete" on storage.objects;
create policy "ai attachments delete" on storage.objects for delete
  using (bucket_id = 'ai-attachments' and (storage.foldername(name))[1] = auth.uid()::text);
