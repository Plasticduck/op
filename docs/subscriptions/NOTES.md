# IT > Subscriptions: notes

Kevan asked (2026-12-16) for an in-depth subscription tracker under IT: every service IT pays
for on a schedule, with start and end dates, renewal, price, categories (cameras, security,
internet...), editable everything, timed alert emails to him and whoever he assigns, and, if it
could be done securely, a Gmail scan that finds subscriptions on its own.

Route `/app/subscriptions` (IT group in the Sidebar). Super admin only until he grants it on the
Team page; RLS (`subs_reader()`) and the functions (`subs_reader_for`) honor the grant.

## Where things are

| What | Where |
| --- | --- |
| Tables, RLS, triggers, storage bucket, seed categories, cron | `supabase/migrations/0291_subscription_tracker.sql` |
| The site list with HQ, for everyone with the page | `supabase/migrations/0293_subs_sites.sql` (`subs_sites()`) |
| Date rules: key date, cancel-by, alert timing, auto-renewal | `supabase/functions/subs-alerts/schedule.ts` (copied to `src/features/it/subscriptions/schedule.ts`; `schedule_test.ts` fails if they differ) |
| Alert and weekly overview emails | `supabase/functions/subs-alerts/` (`index.ts`, `email.ts`, tests) |
| Read a receipt / invoice / pasted email | `supabase/functions/subs-extract/` + `_shared/subs_extract.ts` |
| Find in Gmail | `supabase/functions/subs-gmail-scan/`, setup in `GMAIL_SETUP.md` |
| Privacy: what's never opened, what's removed before the AI | `subs-gmail-scan/gmail.ts` (`looksSensitive`), `_shared/redact.ts`; the account for reviewers is `SECURITY.md`, the in-app wording `PrivacyNotes.tsx` (keep all three in step) |
| The page | `src/features/it/subscriptions/`, data in `src/lib/queries/subscriptions.ts` |

Tests: `deno test --node-modules-dir=none --allow-read supabase/functions/subs-alerts/ supabase/functions/subs-gmail-scan/`

## How the dates work

- **Key date**, what alerts on "key date" count back from: a trial's end; the last day to cancel
  when it renews by itself with a notice period (notice counted back from the term end, else
  the renewal); the end when it doesn't renew by itself or was cancelled; otherwise the term end,
  or the renewal for cycles of 6 months or longer. Monthly and quarterly renewals with no notice
  have none, on purpose: a heads-up every month would be noise.
- Once the last day to cancel has passed, the page and the weekly overview show the renewal
  (`shownDate`, "too late to cancel"), but alerts keep counting from the deadline, so a passed
  deadline doesn't start a new round of emails.
- Each subscription carries its own alerts (`alerts` jsonb: N days before a date, or a set day,
  at a set time in the account's time zone) and people (`watcher_ids` logins, `watcher_emails`
  other addresses). New subscriptions start with the defaults in Alert settings (30, 14, 7 and
  1 days before the key date at 8:00 AM).
- `subs-alerts` runs every 15 minutes. An alert whose moment was missed still goes for 2 days
  (`GRACE_DAYS`), then it's skipped rather than sent stale. Each send is claimed in
  `subs_alert_sends` first (unique index), so it goes once per date per person.
- Dates move on by themselves once passed (`rollForward`, logged on the subscription): renewals
  by whole cycles from the first date, terms by `term_months` (or start to end, or a year);
  trials convert or end; things that don't renew, or were cancelled, become Ended.

## Decisions

- Sites: HQ (Kevan, 2026-12-16) is the account's hidden Corporate location (`it_scope = 'corporate'`,
  migration 0204), shown as HQ and kept in `location_ids` like any site. "Every site" means every car
  wash; HQ is ticked on its own beside it. Nothing ticked reads "No site set". The page gets its sites
  from `subs_sites()`, not `useLocations()`, because managers only see their own sites (Blake is on
  31 of 36).
- Prices, account numbers and sign-in pages are kept; passwords and whole card numbers are not
  (`payment_method` refuses 9+ digits in the database, and the form and the AI keep it to the
  last four).
- Gmail: an on-demand scan with no stored token (see `GMAIL_SETUP.md`), not a standing mailbox
  connection, and what it finds is private to the person who scanned.
- IT Inventory's own Subscriptions tab (`it_subscriptions`, 0183) had no rows on 2026-12-16 and
  is left as it was; this page doesn't read or write it.
