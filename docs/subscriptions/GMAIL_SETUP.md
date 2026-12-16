# Turning on Find in Gmail

Find in Gmail (IT > Subscriptions > Found in Gmail) needs a Google sign-in app that belongs to
the mighty-wash.com Google Workspace. It's a one-time setup, about 10 minutes, done by a
Workspace admin.

## Why it has its own Google app

Reading Gmail is a "restricted" permission at Google. An app that only the company's own
Workspace accounts can use (an **Internal** app) needs no Google review and no outside
security audit, and nobody outside mighty-wash.com can ever sign in to it. The Calendar
connection's app (`GOOGLE_CLIENT_ID`) is a separate app and stays as it is.

## Steps

1. Go to <https://console.cloud.google.com> signed in as a mighty-wash.com Workspace admin.
   Create a project, for example **Operator Gmail scan**, under the mighty-wash.com
   organization.
2. **APIs & Services > Library**: find **Gmail API** and click **Enable**.
3. **APIs & Services > OAuth consent screen** (Google Auth Platform > Branding / Audience):
   - User type: **Internal**.
   - App name: `Operator`. Support email: an IT address.
   - **Data access**: add the scope `https://www.googleapis.com/auth/gmail.readonly` and no
     others.
4. **Clients > Create client**:
   - Application type: **Web application**. Name: `Operator Find in Gmail`.
   - Authorized redirect URIs:
     - `https://operator.washlyfe.com/app/subscriptions/gmail`
     - `http://localhost:5173/app/subscriptions/gmail` (only for local testing)
   - Leave Authorized JavaScript origins empty.
   - Copy the **Client ID** and **Client secret**.
5. Add them to Supabase as function secrets (the secret never goes in the app or the repo):
   ```bash
   # values in a temporary file, deleted afterwards, so they stay off the command line
   npx supabase secrets set --env-file <tmpfile> --project-ref ppwjqifyyihesuoubixk
   ```
   with `GMAIL_SCAN_CLIENT_ID=...` and `GMAIL_SCAN_CLIENT_SECRET=...`.
6. Open Subscriptions > Found in Gmail. The **Scan my Gmail** button appears once both secrets
   are set.

## What a scan does, and what it keeps

The full account, for IT and management, is [SECURITY.md](SECURITY.md). In short:

- Mail that looks personal or sensitive (banks and cards, pay and HR, health and insurance,
  taxes and government, sign-in codes) is left out by sender and subject, never opened.
- Card numbers, SSNs, bank numbers, passwords and codes are removed before the AI reads anything.
- The person signs in to Google themselves and approves read-only Gmail access. The sign-in
  uses PKCE and asks for no refresh token (`access_type=online`).
- `subs-gmail-scan` swaps the one-time code for an access token on the server, reads up to
  400 receipt-like emails from the last 13 months, groups them by sender, and has Claude work
  out the subscription from each sender's newest 3 emails (and the newest one's PDF).
- The token is revoked when the scan ends, success or not. Nothing from Google is saved.
- Kept per sender, in `subs_found`, visible only to the person who scanned: vendor, cost,
  cycle, dates, the sender and newest subject, and Gmail message ids (for "Open in Gmail").
  No email bodies are stored or logged.
- Nothing is added to Subscriptions until the person clicks **Add it** and saves.
- A scan costs roughly $1 to $2 of Claude usage (up to 40 senders at low effort).

## Turning it off

Delete the two secrets (`npx supabase secrets unset GMAIL_SCAN_CLIENT_ID GMAIL_SCAN_CLIENT_SECRET`)
or delete the Google client. The button disappears; what was already found stays until dismissed.
