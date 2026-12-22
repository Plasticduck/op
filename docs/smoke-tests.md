# TunnelSync — Manual Smoke Tests

Demo logins (password `tunnelsync-demo` for all):
- `owner@demo.tunnelsync.app` — all locations, full access
- `manager@demo.tunnelsync.app` — Highway 40 only
- `employee@demo.tunnelsync.app` — Highway 40, linked to the "Marcus" employee

Run `npm run dev` and work through these.

## Auth & shell
- [ ] `/` shows the marketing landing; `/demo` drops straight into the app (no signup).
- [ ] Sign in as owner → dashboard shows live counts for the active location.
- [ ] Location switcher (top bar) toggles Highway 40 ↔ Downtown.
- [ ] Sign in as employee → sidebar hides Reports, Insights, Equipment, HR pages.

## Settings (owner)
- [ ] Settings → Team → Invite → copy link → open incognito → set password → lands scoped to assigned location.
- [ ] Settings → Locations → add a location → it appears in the switcher; archive it → it leaves.

## Ops
- [ ] Equipment → add → open detail (uptime %, linked WOs/downtime).
- [ ] Parts → add a part; drop it below reorder → low-stock banner + a notification to managers.
- [ ] Work Orders → create → attach an inventory part → cost updates → close → part stock decrements; closed_at set.
- [ ] Downtime → log → equipment shows "down" → mark resolved → duration computed.
- [ ] Checklists → create with items → open detail → tap items → Mark complete → appears in history + "done today".
- [ ] Closeouts → submit today → locked → unlock with reason (History button shows the audit row).
- [ ] Documents → new folder → upload → open it in the page → delete → Undo → delete → Trash → restore. No email or text goes out. As an employee: view and download only.
- [ ] Documents → New folder → leave "Restrict who can open it" off: everyone can open it. Turn it on → Manage access → add someone who can view and someone who can edit → Save. A lock shows on the folder. Signed in as each: view only, edit and share. As an Admin not on the list: no folder, no files, not in search, and its link says only certain people can open it. Manage access → Everyone in the company → it opens back up.
- [ ] Contacts / Supplies → CRUD + status pipeline.

## People
- [ ] Employees → add → profile → Set PIN.
- [ ] Schedule → add shifts in the grid → labor cost updates → publish.
- [ ] Time Clock → Open kiosk → tap employee → enter PIN → clocks in; again → clocks out.
- [ ] Timesheets → edit an entry with a reason → History button shows the audit row → CSV export downloads.
- [ ] Reviews / Counseling / Injuries / Uniforms → create records; employee role cannot see counseling/injuries.

## Reports
- [ ] /app/reports → open any report → change date range + location filter → CSV export → Print (chrome hidden).

## IT
- [ ] IT → Super Mighty Maxx → title plays music after a click or key → press A on an Xbox pad → map → MW01 → run, jump, wash the first car → pause (Menu) → quit to map. Leave the page and come back: progress kept, no sound left playing.
- [ ] Super Mighty Maxx leaderboard → play MW01, then on the map press B → END RUN → type a name on the letter grid (pad) or keyboard → OK → SAVED! with its rank → the title's idle loop shows it under TOP 10 THIS WEEK → the header's Leaderboard (trophy) lists it → the Dashboard's Super Mighty Maxx top 5 card shows it (live, no reload). As an Admin, remove it in the Leaderboard panel: the card drops it.

## Key-gated (after secrets are set)
- [ ] AI Insights → Refresh → ≥1 card per category (needs `ANTHROPIC_API_KEY`).
- [ ] Billing → choose a plan → Stripe checkout (needs `STRIPE_*`); webhook flips `billing_status` to active.

## Automated checks
- `npm run build` — type-check + production build.
- `npm run lint` — eslint.

## Work orders and machines (Maintenance Inventory)

1. Work orders > New: pick a site and a machine. Create stays off until "Is it running?" is answered. Choose Broken down.
2. That machine shows Broken down in Equipment and on its site's Tunnel, and the Downtime page has a new entry.
3. Open the work order, Mark done, "Yes, it's running". The machine shows Running and the downtime entry has ended.
4. Work orders > No machine yet: tap a suggested machine. The work order leaves the list and shows on the machine's page. After the next half hour (the MaintainX sync) it's still there.
5. Equipment > Select, pick a few, Install date. Each now shows cars since that day.
6. More menu > Setup progress: the numbers move with the steps above.

## Claude connector (every login)

1. In Claude, open claude.ai/customize/connectors, add a custom connector with `https://operator.washlyfe.com/mcp` (sign-in method OAuth, Automatic registration), then click Connect. On a Team or Enterprise plan an Owner adds it once under Organization settings > Connectors and each person clicks Connect.
2. Operator's approval page shows "Signed in as (your email)". Allow returns to Claude, connected. Cancel returns without connecting.
3. Signed out first: the page asks for a sign-in, then comes back to the approval.
4. Ask Claude "How many cars did each Mighty Wash site do yesterday?" The numbers match Operator AI.
5. Ask Claude to change a work order. It says that has to be done in Operator.
6. Connected as a manager, ask Claude for hourly cars at a site that isn't theirs. It says they can't see that site.

7. As someone on the Development page, ask Claude "What files are on the Development page?", then to open one. It reads the words (or shows the picture) and gives a link that opens the file in Operator. Another login's Claude says it has no such files.
8. Ask Claude "What does our SDS say to do if soap gets in someone's eyes?" It finds the file on the Documents page, reads it and links to it. A file in a restricted folder is found only by the people on that folder's list.

## ChatGPT connector (every login)

1. In ChatGPT on the web, open chatgpt.com/plugins, plus button, Add custom MCP server. Name Operator, Server URL `https://operator.washlyfe.com/mcp`, Authentication OAuth, then Create as a plugin.
2. Install it and connect. Operator's approval page says "Connect ChatGPT to Operator". Allow returns to ChatGPT, connected.
3. In a new chat type `@`, pick Operator and ask how many cars each site did yesterday. The numbers match Operator AI.
4. Connected as a manager, it answers only for what that login can see in Operator AI.
5. Ask it to open a file from the Documents page, and (as someone on it) the Development page. It gives what the file says and a link.
