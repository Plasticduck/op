# Subscriptions: security and privacy of Find in Gmail and Add from a receipt

For IT, management and anyone reviewing how Operator handles mailboxes, personal information
and AI in IT > Subscriptions. Written 2026-12-16. If the code changes, this must change with it
(`supabase/functions/subs-gmail-scan/`, `_shared/redact.ts`, `_shared/subs_extract.ts`,
`src/features/it/subscriptions/PrivacyNotes.tsx`).

## In short

Find in Gmail reads one person's mailbox, once, with their consent, to list the IT services they
pay for. It can't change mail, keeps no access afterwards, never opens mail that looks personal or
sensitive, takes sensitive numbers out before the AI reads anything, keeps only the vendor, price
and dates, shows the results to that person alone, and adds nothing without them.

## How a scan works

1. The person clicks **Scan my Gmail** and signs in to Google themselves. Google shows them
   exactly what is asked: read-only access to their Gmail. They can say no.
2. Google returns a one-time code to Operator's own page. The `subs-gmail-scan` function swaps it
   for an access token on the server, using the app's secret and a one-time PKCE key that never
   left the person's browser tab. Without both, the code is useless.
3. The function searches the last 13 months for subjects that look like bills (receipt, invoice,
   renewal, subscription, billing, payment, order confirmation and the like; never "statement").
4. It reads only the sender and subject of those messages, and sets aside, **without opening**:
   - anything from banks and card issuers, payroll and HR systems, health and insurance
     companies, tax services, and any .gov or .mil address;
   - anything whose subject is about pay, W-2s or 1099s, taxes, medical care, prescriptions,
     benefits, loans, bank or card statements, credit reports, passwords, sign-in or security codes;
   - mail from coworkers (washlyfe.com, mighty-wash.com) and from personal addresses (gmail.com,
     outlook.com and so on).
5. For the remaining senders (at most 40), it opens the newest 3 emails and, for the newest, one
   PDF of 4 MB or less. Card numbers, Social Security numbers, bank routing and account numbers,
   passwords, PINs and one-time codes are removed from the email text before the AI reads it.
6. Claude works out the vendor, price, billing cycle and dates. What it returns is held to a fixed
   list of fields and checked again (a field that is only a card number or SSN is dropped).
7. The access token is revoked with Google when the scan ends, whether it finished or failed.

## The principles, and how each is met

| Principle | How |
| --- | --- |
| **Consent** | The person signs in and approves each scan on Google's own screen; no scan runs without it. Only their own mailbox can be scanned. |
| **Least access** | Gmail read-only (`gmail.readonly`), the one permission needed. No send, change or delete. The Google app is internal to the mighty-wash.com Workspace, so no outside account can sign in. |
| **No standing access** | No refresh token is requested (`access_type=online`). The access token lives in the function's memory for the scan and is revoked at the end. Operator stores no Google credentials for this. |
| **Data minimization** | Only bill-like subjects are searched; sensitive senders and subjects are skipped before opening; only the newest 3 emails per vendor are read; sensitive numbers and codes are removed before the AI sees the text. |
| **Purpose limitation** | Used only to suggest IT subscriptions. The AI is instructed to treat personal documents (pay, health, insurance, banking, taxes, personal shopping) as "not a subscription" and leave every field empty. |
| **Retention** | Saved: vendor, cost, cycle, dates, sender address, the newest subject with numbers removed, and Gmail message ids for an "Open in Gmail" link. Not saved: email text, attachments, tokens. Logs record only the kind of failure, never a token, address or email. |
| **Access control** | Results (`subs_found`) are visible only to the person who scanned, enforced by the database (row-level security). The page itself is limited to people Kevan grants. |
| **Human review** | Nothing is added automatically. Each finding is shown with its evidence and a confidence label; the person adds, edits or dismisses it. |
| **Safe use of AI** | Claude has no tools and cannot act on anything; it only fills in a fixed set of fields (structured output). Every email is wrapped and marked as outside data, and the model is told never to follow instructions in it, so a malicious email can at most produce a wrong suggestion, which a person reviews. |
| **AI provider** | Claude, through Anthropic's commercial API: the same provider Operator already uses to read invoices. Under Anthropic's commercial terms, customer content sent through the API isn't used to train their models. |
| **Transparency** | The page explains all of this before anyone scans ("How your information is protected"), and each scan says how many emails it left out unopened. |

## Add from a receipt

The person chooses the file or pastes the text. Pasted text has card numbers, SSNs, bank numbers,
passwords and codes removed before the AI reads it; the same AI rules apply; nothing is saved
except the subscription the person saves, with the file attached. A PDF or photo can't have
numbers removed, so the page asks people not to use it for pay stubs, medical bills or other
personal documents.

## What remains, honestly

- To decide what to skip, the function reads the sender and subject of up to 400 bill-like
  emails. These are held in memory for the scan only and are not saved, apart from the newest
  subject of each vendor it suggests.
- Filters are lists and patterns: a sensitive email from a sender and with a subject they don't
  recognize could still be opened. The removal of numbers, the AI's instructions, the
  private-to-you results and human review are the further layers.
- PDF attachments (one per vendor) go to the AI as they are; numbers inside a PDF can't be
  removed first. Vendor invoices rarely carry full card numbers.
- A vendor's bill can name the person it was sent to; that name can appear in the AI's input.
- Google's consent screen will say the app can "read your email". That is the read-only Gmail
  permission; it can't be narrowed further without losing the ability to read bills.

## Turning it off

Remove the Supabase secrets `GMAIL_SCAN_CLIENT_ID` and `GMAIL_SCAN_CLIENT_SECRET`, or delete the
Google client (see `GMAIL_SETUP.md`). The scan button disappears at once. Anyone can also see and
remove the app's access at <https://myaccount.google.com/permissions>, though after each scan
there is nothing left to remove.
