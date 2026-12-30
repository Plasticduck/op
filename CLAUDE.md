# CLAUDE.md — guide for AI agents working in this repo

This file is read automatically by Claude Code and other agents. Read it before
making changes. `AGENTS.md` points here; keep both in sync if you split them.

## What this is

**Operator** (internal codename TunnelSync; the live product is branded
"Operator", the company is WashLyfe) is a B2B SaaS for car-wash operators:
maintenance + people + finance + reporting, modeled closely on MaintainX for the
work-order/asset/parts side. Single React SPA on Supabase, deployed to Vercel
at **operator.washlyfe.com**, with a thin native iOS WebView shell.

Multi-tenant: every row is scoped to an `account` (one car-wash company) and
usually a `location` (one physical site). Mighty Wash is the main live tenant,
and many newer pages (Site Performance, MSA, FlexWash, Lube Shop, payroll,
fleet) are built on Mighty Wash's own systems.

Four base roles: `owner` (labeled "Admin" in the UI), `manager`, `employee`,
`technician`. A manager can also carry a `role_category` (`regional_manager`,
`executive`, `finance`, `corporate_display`) that changes what they see in the app
but not what RLS allows. See **Access control** below.

## Stack

- **Frontend:** React 19 + Vite + TypeScript, Tailwind v4, React Router v7
  (data router), TanStack Table, React Hook Form + Zod, date-fns, lucide-react,
  `qrcode`, Leaflet (maps), jsPDF + jspdf-autotable (PDF exports), `xlsx`,
  `pdfjs-dist`.
- **Backend:** Supabase — Postgres with **row-level security on every table**,
  Auth, Storage (private buckets + signed URLs), Edge Functions (Deno).
- **AI:** Claude via edge functions: `ask-operator` (Operator AI), `generate-insights`,
  `suggest-schedule`, `suggest-social-post`, `analyze-market-deals`,
  `extract-drb-gsr`, `invoice-inbound`,
  `fetch-competitor-data`, `classify-work-order`, `tunnel-from-photos` (a tunnel
  drawing from photos, on `claude-opus-5-5`), `msa-pitch-grade` (grades MSA Transcripts
  conversations against the W.A.S.H. sales pitch into `msa_pitch_grades`, migrations
  0273-0274: `claude-sonnet-5-5` through the Message Batches API on a 20-minute cron;
  rubric and tests in its `rubric.ts`). Model id lives in each
  function; default `claude-sonnet-4-6` (`ask-operator` also honors an
  `ANTHROPIC_MODEL` secret; `classify-work-order` uses `claude-opus-5-5`).
  Operator AI's replies can run to 12,000 tokens (a report covering every site needs
  it); a reply cut off at the limit is sent back to the model to finish
  (`ask-operator/cutoff.ts`), since a cut-off `build_report` call never runs.
  Operator AI also reads FlexWash: `flexwash_call` / `flexwash_describe` over every
  read endpoint of the FlexWash partner API, with the company key. Owners see all
  FlexWash car washes, managers only theirs. The endpoint list stays current on its
  own: `flexwash-catalog-sync` (cron every 6 hours) rebuilds it from FlexWash's docs
  into `flexwash_catalog` (migration 0255), which ask-operator reads; new endpoints
  whose names don't say they read are held back, and a newly required input or a
  removed endpoint sends the super admin a bell notification. Rules:
  `_shared/flexwash_catalog_build.ts`; `ask-operator/flexwash_catalog.ts` is the
  bundled fallback (`scripts/gen-flexwash-catalog.mjs`). Access rules and tests
  are in `ask-operator/flexwash.ts` and `flexwash_test.ts`.
  FlexWash pages its line item and payment detail reports (`limit` required since
  Nov 2026): read them with `_shared/flexwash_pages.ts` (every page, by car wash and
  week); the `flexwash` proxy follows the pages when no `limit` is sent.
  Hourly cars: Operator AI's `hourly_cars` tool (`ask-operator/hourly.ts`) answers
  cars by hour of day from `site_hourly_cars` / the `site_hourly_car_counts` view /
  `site_hourly_summary()` (migrations 0235-0236), filled from 2026-01-01 by
  `sync-site-hourly` (hourly + nightly crons) and refreshing today live. Counting is in
  `_shared/hourly_cars.ts`: SiteWatch Carwashes lines by the hour on the ticket (equals
  the official daily cars exactly), FlexWash temporal wash stats by hour, moved from the
  zone FlexWash has for the car wash into the site's real one (NM sites Mountain).
  iSolved: `isolved_labor` (hours + estimated cost for a date range) and
  `isolved_on_the_clock` (who's clocked in now, this pay week) in `ask-operator/isolved.ts`
  call `isolved-labor` / `isolved-live` with the person's own login, so those functions'
  access rules decide what they get (as on Labor Data / On the Clock). `isolved-live`
  returns every site, so a Regional Manager is narrowed to their region there. Mighty Wash
  owner/manager only, never the Corporate Display login. iSolved is the only source of
  labor hours Operator AI gives: SiteWatch's are kept out of `get_site_performance` and
  `run_sql` (`ask-operator/labor_hours.ts`).
  House accounts: `house_accounts` (`ask-operator/house_accounts.ts`) reads MW19's house
  accounts (commercial fleets such as Devon Energy, entered as "DEVON #ARI" and the like)
  live from SiteWatch through `drb-house-accounts`: revenue by account against a compare
  period, or (`action: 'vehicles'`) every vehicle on matching accounts with plate, VIN,
  year/make/model, visits and services. A visit is a day with a net charge, since a void
  and its re-ring are separate tickets. Mighty Wash owner/manager, as on the page.
  Active memberships: `active_memberships` (`ask-operator/memberships.ts`) counts active
  memberships per site and in total from SiteWatch and FlexWash added together (converted
  sites still bill their older members in SiteWatch), through `member-lookup`'s
  `active_counts` mode with the person's own login (a manager gets their own sites).
  SiteWatch: each customer's latest SALEPASSES row (status, paid-through date, home site,
  plan), active when paid through today or later and not expired / discontinued /
  terminated; the status codes are written out in counts.ts. FlexWash: its own active
  count. Rules and tests: `member-lookup/counts.ts`, `counts_test.ts`.
  Labor planning: `staffing_plan` (`ask-operator/staffing.ts`) gives the labor plan from
  Kelly Spiller's handoff (docs/labor-planning, read NOTES.md first): forecast cars by hour,
  people required per 30 minutes, hours to allot, schedule checks and iSolved actuals, from
  `labor-plan` (rules and tests in `_shared/staffing.ts`; tables, crons and the forecast archive
  in migrations 0279-0280). The Schedule page's Staffing guide shows the same plan. The two
  planners only (the email list lives in four places, see NOTES.md); totals only, no names or pay.
  AI suggest on the Schedule page (`suggest-schedule`, `claude-opus-5-5`) drafts a whole week for
  any site from the roster, work history (per-person iSolved days in `labor_employee_days`,
  migration 0281, used only for people with iSolved labor access; else Operator's time clock and
  past schedules), time off, shifts already booked, that labor plan and each person's employee
  card (`employee_cards`, migration 0292: availability by weekday, min/max hours, max days,
  preferred shift, other positions, can open/close, notes). Card availability and max hours/days
  are rules (shifts outside the hours are trimmed or dropped in `cleanDraft`, limits flagged in
  `checkDraft`); the rest steers the prompt. Positions come from `employees.job_role` (a Prep's side
  from the schedule position `role_title`, "D/S Prep"); a QC whose card also works Prep is quality
  control / passenger side prep, and `labelQc` labels at most two QC at once and the rest P/S Prep.
  It never saves; the manager applies it. Prompt,
  cleaning and checks in its `draft.ts` (tests: `draft_test.ts`).
  Conversation history: each person's Operator AI conversations are kept in
  `ai_conversations` / `ai_messages` (migration 0237, RLS: their own only; the app can
  read, rename and delete, ask-operator writes the turns with the service role so an
  answer is saved even if the page closes). The page shows them in a History panel
  (`features/ask/HistoryPanel.tsx`, `?c=<id>` reopens one); a continued conversation's
  earlier turns come from the database. `recall_conversations` (`ask-operator/history.ts`)
  lets the model search (`ai_search_conversations`, full-text) and reread past ones.
  Attachments (migration 0290): photos and documents sent with a question. The page gets
  each ready on the device (`features/ask/attachFiles.ts`: photos to JPEG at 1568 px,
  HEIC included; PDFs as they are; Excel, CSV, Word .docx and text as plain text, cut at
  500,000 characters) and uploads it to the private `ai-attachments` bucket under the
  person's own folder; `ai_messages.attachments` lists them. ask-operator reads them as the
  person (`ask-operator/attachments.ts`: 10 files, 20 MB a request, earlier turns' files
  ride along newest first while they fit) and caches the question. Deleting a conversation
  removes its files (`askHistory.remove`).
  Connections (Mighty Wash only, Operator AI header > Connections): each person
  connects their own CoreNav and FlexWash logins (OAuth + PKCE). `mcp-oauth` runs
  the sign-in; tokens live in Vault (`mcp_connections`, migrations 0225-0226,
  service-role-only functions). `ask-operator` opens both side by side: CoreNav's
  read-only MCP tools as `corenav_*`, and a FlexWash login behind the same
  `flexwash_*` tools (their login first, the company key as backup and for
  everyone not connected). Providers, sign-in and tokens:
  `supabase/functions/_shared/connect.ts`; MCP client: `_shared/mcp.ts`; tests:
  `_shared/mcp_test.ts`. Return pages `/app/corenav/callback` and
  `/app/flexwash/callback` must match the providers' redirect URIs there.
  CoreNav: Operator registered itself. FlexWash: Operator's client ID is the URL
  of `public/oauth/flexwash-client.json` (client ID metadata document); FlexWash
  answered "Unknown client" on 2026-11-10 until it allows Operator, so the
  FlexWash row is off (left out of `PROVIDER_ORDER` in
  `src/lib/queries/connections.ts`; adding it back turns it on).
  CoreNav marks none of its MCP tools, so `toolRules` in connect.ts is its
  reviewed read/skip list. Operations - Admin > CoreNav Map (`/app/corenav-map`)
  draws CoreNav on Operator's own Leaflet map through the person's CoreNav
  connection: `corenav-map` returns CoreNav's map setup (map_config), its points
  (~14,700 sites) and one site's sidebar built from CoreNav's sidebar setup;
  the page styles it the way that setup says (`src/features/opssuite/corenav/`).
  It also draws CoreNav's heat (worked out from the points, `corenav/heat.ts`),
  demand shading and roads/places (`layer` action, fetched for the view's bbox),
  drive times around the picked site (`areas` action) with the washes inside the
  10-minute one, and CoreNav's lenses. Only the washes' canvas takes taps:
  shading, heat and drive times sit in lower panes with pointer-events off, and
  tappable overlays share the washes' canvas, sent to the back.
  Connector: `operator-mcp` lets someone ask Claude (web, desktop, phone) or ChatGPT (web) about
  Operator. They add `https://operator.washlyfe.com/mcp` as a custom connector there, sign in
  and approve it on `/oauth/consent` (`features/auth/ConnectAppPage.tsx`). It offers Operator AI's
  own lookups, run as them, and can only read. What the two share (the database description, who may
  see which sites, site performance) is in `ask-operator/site_data.ts`; a new Operator AI data tool
  must also be added to `operator-mcp/tools.ts`. Both apps can also find and
  read the files on the Documents and Development pages (`operator-mcp/files.ts`, `read_file.ts`), as the
  person: restricted folders and dev_reader() hold, and a page_access block on Documents does too. Sign-in is
  Supabase Auth's OAuth server with one client per app (open registration stays off); ChatGPT, whose return address differs per setup, comes
  back through the function's own `/callback`. A Supabase token is a full login, writes included, so
  the app is given an encrypted copy that only this function can open (`operator-mcp/oauth.ts`); never
  hand it the real one. `vercel.json` sends /mcp and the /.well-known/oauth-* addresses to the
  function. Both apps are open to every login; a list of emails per app in both `oauth.ts` and
  `features/auth/connectorApps.ts` would limit one again (null = everyone). Both read the database through `operator_ask_sql`, which refuses anything that
  could change who a query runs as and needs a signed-in caller (0303): keep both when changing it.
- **Payments:** Stripe — subscription billing (embedded pricing table on the
  Billing page, Checkout from the BillingGate lock screen, Customer Portal,
  webhook, per-site quantity for Multi-Site) and **Stripe Connect** for per-site
  cashless tips (direct charges, money settles in each site's own bank).
- **Integrations (via edge functions):** DRB SiteWatch, FlexWash partner API,
  MaintainX, iSolved payroll, Issuetrak, Spot AI cameras, Verizon Connect
  Reveal, Twilio SMS, Google Places + Calendar, GatherUp, Census +
  OpenStreetMap. Each degrades to `no_key` when its secret is missing.
- **Native:** `WashLyfe Operator/` is a SwiftUI + WKWebView iOS shell that loads
  the live site and bridges Web Push / local notifications.

## Commands

```bash
npm install
npm run dev          # Vite dev server, http://localhost:5173
npm run build        # tsc -b && vite build  — ALWAYS run before declaring done
npx tsc -b           # typecheck only
npx eslint src --quiet   # lint
```

There is no test runner and no CI. **Verify changes with `npx tsc -b`, `npx
eslint src --quiet`, and `npm run build`** — all three must pass. Manual smoke
flows live in `docs/smoke-tests.md`.

## Repo map

```
src/
  routes/index.tsx          Router. lazy lz() (stale-chunk reload guard), s() = Suspense,
                            mgr() = owner|manager, tech() = +technician, emp() = +employee.
  routes/guards.tsx         RequireAuth, RequireRole, RequirePermRole, RequireEmails,
                            RequireEmailsOrRoles, RequireSitePerformance, RequireGmBonus, ...
  components/
    layout/                 AppShell, Sidebar (nav catalog), BottomNav, TopBar,
                            CommandPalette (Cmd-K), BillingGate
    ui/                     Button, Input, Select, Modal, Badge, Logo, ...
    esign/                  e-signature UI: SignaturePad (draw or type), AdoptAndSign (disclosure
                            consent + signature + intent), VerifyPdfModal, EsignSettingsModal
    data/                   DataTable, StatCardRow, Charts (inline-SVG), MonthGrid, QrCodeImage
    forms/  feedback/
  features/
    auth/                   login / signup / forgot / accept-invite (AuthLayout)
    ask/                    Operator AI: plain-English questions over account data
    dashboard/              role-switched dashboard (owner/manager vs employee)
    commandcenter/          Overview > Dashboard - NEW (/app/dashboard-new, COMMAND_CENTER_EMAILS in its access.ts): every
                            Mighty Wash site's KPIs on one screen (conversion, churn, cars and retail against the FP&A
                            forecast, labor hours against allocation, open work orders, unpaired punches), green / yellow /
                            red against targets saved in company_settings.commandCenterTargets, with a site scorecard, KPI
                            analysis and KPI comparison. The math is in logic.ts (pure); retail is FlexWash single washes
                            (site_daily_metrics.flex_retail_cars, migration 0277), so SiteWatch-only sites show none
    marketing/              public landing / pricing / demo / legal (WashLyfe brand)
    ops/                    MaintainX-style: work-orders (+ Work Orders NEW), assets, parts,
                            categories, vendors, teams, procedures, PM, work requests +
                            public request portal, checklists, closeouts, downtime,
                            documents, contacts, supplies, labor dashboard
    opssuite/               Largest area. Site Performance, MSA, FlexWash sales/chargebacks,
                            interior, Lube Shop, house accounts, member lookup, site reviews/
                            audits, violations, signage, invoices, inventory, market research/
                            explorer, bonuses, commissions, goal tracker, fleet map, site visits,
                            per diem, mileage, event pay, capital requests.
                            The Operations - Admin menu section is closed to Manager level (0320): its pages never list 'manager', and
                            violations + GM bonus records need auth_above_manager() or a page grant.
                            Site Audits (/app/site-audits, siteauditnew/): form 2, the bonus program's scoring, since 2026-12-28 (0317);
                            Admins, Regional Managers and Executives only, never plain Managers or store logins (0319: page, tables, files, photos);
                            both forms in siteauditnew/form.ts + a copy in site-audit-new-notify/report.ts, told apart by site_audits_v2.form_version.
                            Old Site Audits (/app/site-audits/old): form 1 (Nov 20 to Dec 28, 2026, can still be acknowledged, none can start) and the
                            earliest form (site_audits), marked "old grading system" on screen and PDF. Bonus NEW pays on Official form 2 audits only;
                            audit bonus dollars show only to BONUS_NEW_EMAILS;
                            Dashboards, display mode and both bonus pages list sites with useManagedLocations (locations.managed,
                            0312: Spotless is false, still in the site list); everything else uses useLocations.
                            Bonus NEW (/app/bonus-new, bonusnew/, BONUS_NEW_EMAILS): the new GM bonus setup, built step by
                            step beside the current Bonuses page, which stays as is. Requirements by department (0305, 0307)
                            run by exception: met unless marked; what Operator finds waits "to review". Only the site's
                            Regional Manager verifies (0311, site_audit_v2_rm_map; the super admin can too), not departments. pay.ts = conversion +
                            site audit (scored its own way from the stored ratings, not the form's grade) + $ per recharge;
                            the numbers are in bonus_rules, where null means "not decided yet" and must never be guessed.
                            backtest.ts compares it with today's formula. All changes go through the bonus_* functions
                            Commissions (/app/commissions): new memberships from FlexWash and SiteWatch by salesperson,
                            payable on the first paid recharge. The page reads both systems in pieces through
                            flex-commissions (rules + tests in its logic.ts) and adds up the pay in lib/commissions.ts;
                            never from FlexWash line items, which are too big for one call and count declined cards
    people/                 employees (+ employee cards: EmployeeCardModal / EmployeeCardFace, a Cards view on the
                            Employees page, the card icon by each name on the Schedule; rules in lib/employeeCard.ts,
                            checked by node --experimental-strip-types scripts/test-employee-card.mjs; RLS = the
                            employee row's: Admins, and managers of that site),
                            schedule (drag+drop; Staffing guide for labor planners) + public schedule portal,
                            timeclock (kiosk + geofence/face), timesheets, reviews, training
                            (+ training/academy: the native Academy, see docs/academy),
                            counseling, injuries, uniforms, time-off, calendar, breaks
    hr/                     iSolved labor pages: Labor Data, On the Clock, Salaried Labor. A regular manager (store logins too) gets the first two
                            for their own site, with pay only for hourly people based there: never salaried, Corporate, a Regional Manager or
                            another site's people, whatever they're granted. The rule is _shared/site_manager.ts (Kevan, 2026-12-30), used by
                            isolved-labor, isolved-live, flexwash-labor (refused) and Operator AI; a login over several sites gets hours and nobody's
                            pay (auth_ai_no_pay(), 0323, does the same for its run_sql). Tips Import (Kevan-only; employee lines with iSolved IDs and wages from the `tip-report` function) reads
                            FlexWash tip totals per site per day (tipsImport.ts); its Tip Pool report by employee is not in the API.
                            On the Clock also has a FlexWash tab (?tab=flexwash): hours + cost
                            by site from FlexWash's time clock via flexwash-labor (FlexWash's API
                            has totals only, no names or punch times); region scoping in hr/regions.ts
    it/                     Issuetrak, IT Field Checklist, and it/maxx: Super Mighty Maxx (/app/super-mighty-maxx),
                            an 8-bit platformer on a canvas with synthesized sound, played with an Xbox pad or
                            keyboard, Mighty Wash only (nav flag mighty_wash, RequireMightyWash), with a company leaderboard
                            (table maxx_scores, migration 0260; 0261 is written but NOT yet applied), a top 5 card on the Dashboard). Read docs/super-mighty-maxx/NOTES.md first; its tools and tests are in
                            scripts/maxx (node scripts/maxx/test.mjs, node scripts/maxx/check.mjs --serve <port>)
                            it/cart: Mighty Kart (/app/mighty-kart), a kart racer in three.js with the Mighty Friends characters on
                            eight Mighty Wash sites: Grand Prix and Battle against CPU racers, and PLAY TOGETHER for up to four on one
                            Wi-Fi or anywhere (WebRTC player to player where the network allows, else over the room's Supabase Realtime channel). Mighty Wash only, like Maxx. Company
                            leaderboard in cart_scores (migration 0300, written but NOT yet applied; without it the game has no board).
                            Read docs/mighty-kart/NOTES.md first; tests and tools in scripts/cart (node scripts/cart/test.mjs,
                            track.mjs, battle.mjs, net-check.mjs)
                            it/subscriptions: IT > Subscriptions (/app/subscriptions, super admin until granted): every service IT pays
                            for on a schedule, with categories, sites, files, activity log and per-subscription timed alert emails
                            (subs-alerts, cron every 15 min; date rules in its schedule.ts, copied to the page), Add from a receipt
                            (subs-extract) and Find in Gmail (subs-gmail-scan, no stored token). Migration 0291; read docs/subscriptions/NOTES.md
    filelibrary/            The shared file directory (folders, in-page previews, versions, trash) behind two pages, each a Library
                            (library.ts) over lib/queries/fileLibrary.ts with its own tables and access: Development (/app/development,
                            five people, dev_* tables, migration 0294, emails and texts on changes) and Documents (/app/documents,
                            everyone in the company reads, Admins, managers and technicians change, doc_* tables, 0301, and nobody
                            is emailed or texted: Kevan's call). A Documents folder is open to the company unless someone restricts
                            it to a list of people who can view or edit (doc_folder_members, 0302; AccessDialog.tsx): everything in it
                            follows, versions and stored files too, and other Admins aren't let in, only the super admin. Its creator or an
                            Admin can restrict a folder, then whoever can edit shares it. The database decides: doc_folder_access() is what
                            RLS and the page both read, and only doc_folder_share() writes. Development has none of this. The old per-site public.documents rows are kept but unused
    maintenance/            Chemicals, Maintenance Orders, inventory/ (Maintenance Inventory) and log/ (Maintenance Log), see docs/maintenance-inventory
                            (a work order can take its machine down and bring it back, 0304: docs/maintenance-inventory/WORK_ORDERS.md)
                            (its Tunnel tab's 3D view, plain three.js: docs/maintenance-inventory/TUNNEL.md)
                            tunnelconfig/: Tunnel Configuration (/app/tunnel-configuration), each site's tunnel laid out on the
                            150 ft express template by drag and drop (tunnel_configurations, migration 0284), in the Tunnel tab's
                            feet and shape kinds so Maintenance Inventory can take it up later: docs/maintenance-inventory/TUNNEL_CONFIGURATION.md
    facilities/             Service Board
    fpa/                    Finance > FP&A Model (/app/fpa, the 6 emails in fpa/access.ts): the FP&A workbook loaded into fpa_* tables
                            (migration 0253) as versions; only the super admin loads one; the page reads the fpa_current_* views and loads a new
                            .xlsx in the browser (lib/fpa/parse.ts). The data is readable only by the fpa_readers
                            emails, which is also who Operator AI describes it to (ask-operator/fpa.ts)
    utilityaccruals/        Finance > Utility Accruals (/app/utility-accruals, kevan only while it's built): the monthly report
                            emailed to the invoice inbox. poll-invoices-mailbox tells it apart by subject
                            (utility_report.ts) and keeps it in utility_reports + the private utility-reports bucket (0285)
                            The page reads the Excel file in the browser (lib/utilityAccruals.ts, pure; check it with
                            node --experimental-strip-types scripts/test-utility-accruals.mjs): accounts 70085-70091 by location,
                            zero or negative flagged, accrual = middle of the last three months less what's booked (and, on a
                            negative, less what last month ran over). The FP&A model's closed months fill in history no report has,
                            can be picked as a month, and are what the report and the estimate are tested against (FpaChecks.tsx);
                            fpa_readers RLS applies, so without it the page runs on the reports alone
                            Unusually low bills (under 2/3 of the usual and of last year, 100+ short) are listed apart and never
                            in the accrual total. A wash the FP&A has as closed gets no pumping accrual (Kevan's calls)
                            Export JE writes the accruals in accounting's journal entry layout, the two Exports the To accrue
                            table and the location grid, and Export combined both on one sheet (lib/utilityExports.ts, on lib/styledXlsx.ts: Excel with bold and fills, which xlsx can't write)
    acquisitions/           Operations - Admin > Acquisitions (/app/acquisitions, kevan only until he grants it): taking over a wash
                            that's been bought, Day 1 to Day 180. Not finding or pricing deals (Kevan's call); new builds are on
                            Development. The Playbook tab is the master (acquisition_playbook + acquisition_playbook_guide, 0321-0322),
                            edited on the page: the database is the source, so never reseed it. acquisition_start() copies it into
                            acquisitions / acquisition_groups / acquisition_steps, so later edits don't reach ones under way. Due dates
                            are worked out from Day 1 (timeline.ts), never stored. Anyone with the page checks off; the super admin and
                            Admins with the page start acquisitions and change the playbook. Its text stays out of the repo
    accountingprocesses/    Finance > Accounting Processes & Procedures (/app/accounting-processes, kevan only until he grants it):
                            Accounts Payable / Accounts Receivable tabs, one page per process. The contents (steps, tables and
                            screenshots) live in accounting_processes + accounting_process_images (0287), never in the repo or the
                            bundle: they name bank accounts, rents and vendors. Block types: lib/queries/accountingProcesses.ts
                            The Vendor Approval Guide is edited on its page (VendorApprovals.tsx): vendors, approvers (in sets, each
                            with what it's for) and notes in accounting_vendor_approvals, regionals in accounting_regionals (0288).
                            Anyone with the page reads them; the super admin and Admins with the page change them
    purchasing/             Finance > Purchase Request (/app/purchase-requests): drafts, approvers
                            (in order or any order, owner approval rules by amount/category), e-signed
                            by the requester then each approver, sealed PDF with a certificate of
                            completion. Every signing step runs in the purchase-requests fn; the
                            esign_* tables are append-only (triggers) so other documents can reuse
                            them (source_type). Legal map: docs/purchase-requests/ESIGN.md.
                            Only the super admin can delete a request (any tab, signed ones too):
                            purchase_request_delete() (migration 0254) takes its envelopes, files and
                            notifications, keeps consents, and logs it in purchase_request_deletions.
                            Pre-launch list: PURCHASE_REQUEST_EMAILS in purchasing/access.ts
    ordertracker/           Finance > Order Tracker (/app/order-tracker, every Admin; RLS the same, a super admin grant
                            or block counts): equipment orders with PO, payment schedule, ship / delivery / install
                            dates, files and an activity log written by triggers (migration 0275). order-tracker-notify
                            emails the person who placed it, the CFO and AP (order_tracker_settings, set on the page)
                            at 8am Central as payments and dates come due (rules + tests in its logic.ts), Mondays an
                            overview for the CFO and AP, and a new-order email; equipment_order_reminders keeps each send once
    secretshoppers/         Secret Shoppers: ShopperApp is a separate phone app (ss.html ->
                            src/ss.tsx, served at /ss, own manifest + home-screen icon, no
                            Operator login): PIN sign-in or self-made PIN, sites picked by address
                            (locations.address, grouped by city), 1-5 star visit report with
                            photos/videos, emailed on submit. SecretShoppersPage is the admin
                            page (/app/secret-shoppers, by URL only, not in nav). All data goes
                            through the secret-shopper fn (verify_jwt off; tables RLS-locked,
                            migrations 0232-0234)
    driverassign/           Driver Assignment phone app: driverassignment.html -> src/driverassignment.tsx,
                            served at /driverassignment (own manifest + icon, no Operator login). A driver
                            enters their 4-digit PIN (fleet_driver_pins, migration 0265; shown and edited in
                            Fleet Management, handed out by fleet-admin) and scans a vehicle's QR sticker to be
                            put on it in Reveal (driver-assign fn: wrong PINs capped per IP and overall)
    cameras/                Spot AI camera feeds
    messages/               Slack-style chat: site rooms + DMs + groups, @mentions,
                            reactions, pins, threads, files
    tips/                   cashless tipping (public TipPage, TipsAdminPage, TipsNewPage pool)
    social/  insights/  reports/  settings/
  lib/
    supabase.ts             client singleton (ANON key only)
    auth.tsx                useAuth() -> { profile: {id, account_id, role, role_category, location_ids,...} }
    rbac.ts                 Role / RoleCategory / PermRole types + helpers
    permissions.ts          pageAllowed(), SECTION_CATALOG (see Access control)
    locations.tsx           LocationProvider + useLocations() (active-site switcher)
    company.tsx / notifications.tsx / billingGate.ts   shell providers + app-lock state
    queries/*.ts            ONE typed module per domain — all DB access goes through these
    reports/*.ts            jsPDF exports (site audit/review/violation, OSHA, chemicals, ...)
    database.types.ts       GENERATED from Postgres — never hand-edit
    scorecard.ts            site letter-grade computation (dashboard)
    punch.ts / push.ts / nativeBridge.ts / tipPoster.ts / fnError.ts / weather.ts ...
supabase/
  migrations/NNNN_name.sql  sequential, append-only. Currently up to 0304.
  tests/*.sql               SQL tests run in a rolled-back transaction (e.g. it_inventory_rls.sql)
  functions/<name>/index.ts Deno edge functions (~80)
  config.toml               per-function verify_jwt overrides
WashLyfe Operator/          native iOS Xcode project (SwiftUI + WKWebView)
docs/smoke-tests.md
```

## Architecture conventions (load-bearing — follow these)

**Data access** goes through `src/lib/queries/<domain>.ts`, never inline
`supabase.from(...)` in components. Each module exports typed wrappers and the
row types. After any schema change, **regenerate `database.types.ts`** (see
below) — query modules and components rely on it.

**Side-by-side list+detail pages** (work-orders, assets, parts, messages,
categories, vendors) share one pattern:
- Two routes: `/app/x` and `/app/x/:id`. The `:id` param drives the detail pane.
- Outer wrapper: `flex h-full min-h-0 flex-col lg:mx-auto lg:w-full lg:max-w-7xl lg:px-8 lg:py-4`.
- Grid: `lg:grid-cols-[400px_1fr]`. On mobile only one pane shows
  (`showListOnMobile = !routeId`; list is `hidden lg:flex` when a detail is open).
- These routes are registered in **`AppShell.FULL_BLEED_PATTERNS`** so the shell
  removes its padding and lets the page own its scroll. If you add such a page
  (or any page that owns its own scroll, like a full-screen map or Operator AI),
  add its pattern there too, or scrolling/overflow will break.
- `BottomNav` (mobile) hides itself on `/app/(messages|work-orders|assets|parts)/:id`
  detail routes so the screen is full-height.

**One site, several addresses:** a site can be more than one car wash (MW34 is three
in Hereford, MW33 two in Dalhart) and is still one site everywhere. The main address
stays on `locations`; the others are `location_addresses` (migration 0258, edited under
Settings > Locations). Anything that puts sites on a map or matches a position to a
site uses `sitePoints` from `useLocations()` (`lib/sitePoints.ts`), not
`locations.latitude/longitude`: Fleet Map, Market Explorer, the kiosk geofence, and
`reveal-visits-sync` (Site Visits). Weather stays on the main address.

**Realtime:** list + detail panes subscribe to `postgres_changes` and reload on
change. Keep channel names unique per entity (`'work-order-' + id`).

**Styling:** Tailwind v4, tokens defined in `src/index.css`. Use the semantic
classes, not raw hex: surfaces `bg-shell` (dark nav) / `bg-content` / `bg-card`,
text `text-ink` / `text-ink-muted` / `text-ink-subtle` / `text-ink-invert`,
`border-border`, and status families `accent` / `ok` / `warn` / `danger` each
with a `-soft` background variant. Brand blue is `#2563eb` (`accent`).

**Branding:** `Logo` defaults to `brand="operator"` (app + auth pages). The
public marketing pages pass `brand="washlyfe"`. Don't change which brand shows
where without being asked.

## Access control

Three layers, from coarse to authoritative:

1. **Router guards** (`routes/guards.tsx`, plus `mgr()` / `tech()` / `emp()`
   in `routes/index.tsx`) gate on base role, `PermRole`, or account flags.
2. **`pageAllowed()`** in `src/lib/permissions.ts` decides which pages a user
   sees. It is enforced in Sidebar, CommandPalette, BottomNav, and the AppShell
   route gate. Resolution is per-user, then per-role, then default; it can only
   restrict within a role's pages. Items with `optIn` are hidden unless enabled.
   `corporate_display` (a shared office login) defaults to the short list in
   `CORPORATE_DISPLAY_PAGES`, so a new page stays off it until enabled. Operator AI
   can't read pay, injuries, counseling or performance reviews on that login
   (`operator_ask_sql` + the `ai_no_pay` schema; a new table or column holding those
   must be added there). Overrides live in `company_settings.pagePermissions` / `userPermissions` and
   are edited on the Team settings page. Section-level gating uses
   `SECTION_CATALOG` + `useSectionAllowed`.
3. **Postgres RLS** is the real floor. It only knows the base `Role`, never
   `role_category`, so a regional manager is a manager at the database level.

**Super admin page access** sits above all of that. kevan@washlyfe.com (`isSuperAdmin`
in `lib/pageAccessLogic.ts`, `auth_is_super_admin()` in SQL) can grant or block any
page for any person or permission role, Admins included, from the Team page
(`features/settings/team/AccessEditor.tsx`). Rows live in `page_access` (migrations
0241-0242), written only through `page_access_save()`; a person's row beats their
role's row, and both beat everything else. The super admin is never blocked and the
Dashboard can't be. Every page is in `ALL_PAGES` (Sidebar.tsx: the menu plus
`EXTRA_PAGES` for pages reached by link); `pageForPath` maps a URL to its page. The
menus use `usePageVisible` / `useVisibleNavGroups`, and every route guard in
`routes/guards.tsx` lets a granted person through. A grant only opens the page: where
a page's data is kept to roles or emails on the server, that check must also accept
the grant (`auth_page_granted(page)` in RLS, `pageGranted()` from
`_shared/page_access.ts` in edge functions). Pages whose server checks don't yet are
listed in `features/settings/team/accessNotes.ts` (shown in the editor); take a page
off that list once its checks honor grants. New page: add it to the nav or
`EXTRA_PAGES` so it can be granted.

**View as** (super admin only, TopBar user menu > View as...): the super admin opens
Operator signed in as someone else in the account to see exactly what they see. The
`view-as` fn logs the start in `view_as_log` (migration 0278) and returns a one-time
sign-in link for them; the tab that follows it keeps their session in its own
sessionStorage under a separate key (`lib/supabase.ts`), so the super admin's own
session and other tabs are untouched. While viewing, the app gets a read-only client
(`withViewAsGuard` in `lib/viewAs.ts`): table and storage writes are refused, and so are
database functions and edge functions not on its read lists (`VIEW_AS_READ_RPCS`,
`VIEW_AS_READ_FUNCTIONS`). A new page whose data comes from a read-only edge function or
database function needs it added to the matching list, or it shows a read-only error
while viewing. Code that calls an edge function with `fetch` directly (as Operator AI
streaming does) goes around the guard and must check `readViewAs()` itself.

**Pre-launch pages** are limited to named people by email: `RequireEmails` /
`RequireEmailsOrRoles` on the route **and** an `emails:` list on the Sidebar
item. To open a page up, change both, or it will show in the nav but bounce,
or work by URL but stay hidden. A super admin grant opens one for a single person.

## Database & migrations

- Migrations are **sequential, append-only** SQL: `supabase/migrations/NNNN_name.sql`.
  Never edit a migration that's already been applied; add a new one. Use the
  next number after the highest existing file. A few numbers (0022, 0050, 0093,
  0157-0162) have two files from parallel work; don't add more duplicates.
- Apply with the Supabase CLI: `npx supabase db push` (needs the project linked
  + `.env.server`). This project was historically applied via the Supabase
  Management API; either way, end state is the same.
- **After applying, regenerate types:**
  ```bash
  npx supabase gen types typescript --project-id <PROJECT_REF> > src/lib/database.types.ts
  ```
- **RLS is mandatory.** Every new table must `enable row level security` and add
  policies. Reuse the SQL helper functions used throughout:
  - `auth_account_id()` — caller's account
  - `auth_role()` / `auth_is_manager_plus()`
  - `auth_has_location(loc uuid)` — caller can see this site
  - `auth_employee_id()` / `auth_location_ids()`
  Typical pattern: `select using (account_id = auth_account_id() and
  auth_has_location(location_id))`, writes additionally gated on
  `auth_is_manager_plus()`. Service-role edge functions bypass RLS by design.

## Edge functions (Deno)

`supabase/functions/<name>/index.ts`. Deploy: `npx supabase functions deploy
<name>`. Add `--no-verify-jwt` for functions that are hit without a Supabase
session or do their own auth: `tips-public`, `enter-demo`, `work-request-portal`, `it-scan-public`, `mi-scan-public`,
`public-schedules`, `accept-invite`, `stripe-webhook`, `invoice-inbound`,
`sms-optin`, `operator-mcp` (the Claude connector), `qbwc` (the QuickBooks Web Connector; see docs/quickbooks), `driver-assign`
(the Driver Assignment phone app), the
`google-oauth-*` / `google-calendar-*` functions, and the `billing-*` functions. Each such function says so in its header comment;
`config.toml` also sets `verify_jwt = false` for some. Conventions:
- A CORS `ALLOWED_ORIGINS` allowlist (operator.washlyfe.com + localhost ports)
  and a per-request `json()` helper.
- Secrets come from `Deno.env.get(...)` (set via `supabase secrets set`), NEVER
  hardcoded. Functions return `{ error: 'no_key' }` with 503 when a required
  secret is missing so the app degrades gracefully.
- Auth'd functions verify the JWT, then re-check role/location with a
  service-role client before acting.
- `supabase.functions.invoke()` puts non-2xx bodies on the error's `context`
  (a `Response`), not on `data`. Use `src/lib/fnError.ts` to surface the real
  message to users.

## Secrets & safety

- Client may only ever see `VITE_*` vars (`.env.local`). Server secrets live in
  `.env.server` (gitignored) and Supabase function secrets. `.env.example`
  documents the shape.
- Never commit `.env*`, never hardcode keys, never log full tokens. The Stripe
  live key, VAPID private key, service-role key, etc. are NOT in the source tree
  — keep it that way.

## Deploy

- Frontend → Vercel, via the Git integration: **pushing to `main` is the
  production deploy.** Don't also run `vercel deploy --prod`. Live at
  operator.washlyfe.com. Verify by fetching the deployed bundle and grepping for
  expected strings (this is how changes have been confirmed throughout).
- Edge functions → `supabase functions deploy <name>` (separate from the push).
- Migrations → applied separately (see above), then regenerate types.
- iOS shell → Xcode, the `WashLyfe Operator/` project.

## Demo

Demo account (`accounts.is_demo = true`, "WashLyfe Demo"): `owner@`, `manager@`,
`employee@demo.washlyfe.com`. The password is a server secret, not in the repo.
Visitors enter through `/demo` (magic link, then the `enter-demo` function
swaps in the demo session).

## House rules

- **No em dashes in user-facing copy.** Use periods, colons, or commas.
- Comments explain *why*, not *what*; match the surrounding file's style and
  density. Don't add narration comments.
- Keep the bundle lean — prefer inline SVG / small helpers over heavy libs
  (e.g. `components/data/Charts.tsx` instead of a charting library).
- When you finish a change: typecheck, lint, build, then deploy + verify.
