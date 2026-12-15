-- The FP&A Model page opens for lkeith@ too (Kevan, 2026-12-15; src/features/fpa/access.ts).
-- The page reads its data under fpa_readers, so lkeith@ joins the readers, which also lets
-- Operator AI answer FP&A questions for them. kellyspiller@ already is one.
insert into public.fpa_readers (account_id, email)
values ('54f3e299-1f61-4ed2-9921-3d02160b72e6', 'lkeith@mighty-wash.com')
on conflict do nothing;
