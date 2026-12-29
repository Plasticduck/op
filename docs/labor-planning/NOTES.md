# Labor planning: how Operator implements the handoff

Built 2026-12-09 from Kelly Spiller's PDF "Mighty Wash — Operator AI Labor & Scheduling Handoff |
2026-12-09" (13 pages). The PDF isn't kept in the repo: it holds site labor and payroll figures
and names employees. Scope chosen by Kevan: **forecast + staffing
guide**. Nothing here writes or publishes a schedule: AI suggest (below) only drafts one for the
manager to apply.
Access: the planners only, `kevan@washlyfe.com` and `kellyspiller@mighty-wash.com`
(`auth_is_labor_planner()` in SQL, `LABOR_PLANNER_EMAILS` in `lib/queries/laborPlan.ts` and
`ask-operator/staffing.ts`, `PLANNER_EMAILS` in `labor-plan`). Change all four together.

## Pieces

| Piece | Where |
|---|---|
| Rules (pure, tested) | `supabase/functions/_shared/staffing.ts`, `staffing_test.ts` |
| Plan / actuals / snapshot | `supabase/functions/labor-plan/index.ts` |
| Site rules, versioned | `labor_site_config` (+ `labor_site_config_current` view), seeded from handoff section 5 |
| Confirmed closures | `labor_closures` (the only days a forecast is zero) |
| Forecast archive | `labor_forecasts`, one row per site, day and morning (`made_on`); never overwritten by a refresh |
| iSolved actuals | `labor_actuals`: hours (GM included), GM hours, PTO, people, headcount per 30 min. No names or pay |
| Schedule page | `src/features/people/schedule/StaffingGuide.tsx` (Mighty Wash + planners) |
| Operator AI | `staffing_plan` tool + rules note, `ask-operator/staffing.ts` |
| Plan builder (shared) | `supabase/functions/_shared/labor_plan.ts` (labor-plan and suggest-schedule) |
| Per-person iSolved days | `labor_employee_days` (0281): hours + site-local punches by iSolved number, service role only |
| AI suggest | `supabase/functions/suggest-schedule/` (`draft.ts` + `draft_test.ts`), Schedule page modal |
| Crons (0280) | actuals hourly at :20 (2 days) and 10:40 UTC (8 days); snapshot 13:15 + 14:15 UTC |

## Method

- **Baseline**: for each day, the 90 days before it (before today, for days ahead), same weekday,
  hour by hour from `site_hourly_cars` (sources summed, test cars out). Left out: confirmed
  closures, holidays (`holidayName`), bad-weather days (rain ≥ 0.1 in, high under 40°F, snow/ice
  codes), and the day after rain or snow. Missing days are absent, never zeros.
- **Range**: 25th and 75th percentile days; the 75th drives the "busy day" requirement.
- **Weather**: each site's own effect, the median ratio of bad-weather days to the 8 weeks of
  normal same-weekday days before each (4+ samples). Shown, not applied: the handoff says
  weather weights aren't approved. Trend factor 1; no holiday factor (flagged per day).
- **Requirement** per 30 minutes from the family, market triggers and site rules
  (`dayCoverage`). Triggers compare the unrounded forecast for that clock hour.
- **Allotment** = coverage hours + one lunch-relief hour per 8 coverage hours. Planned CPLH =
  forecast cars / allotment. Week CPLH is always a ratio of sums, on matched days only.
- **Actual headcount** from iSolved punch pairs (Central; New Mexico sites shifted to Mountain),
  a person counted once per slot, open punches left out and counted.
- **Schedule check** uses Operator's Schedule page shifts (Lunch blocks are off the clock):
  earliest opener / latest closer, 4-hour minimum, never a third QC (role label "QC"), gaps and
  overages against the requirement, GM 45 hours Tuesday to Saturday (role label or job role "GM").

## AI suggest (Schedule page)

Every Admin or site manager (any account) gets a full draft week from `suggest-schedule`
(`claude-opus-5-5`, effort low, structured output). It never returns an empty
"not enough history" answer: thin data only means more defaults, stated in its notes.
- **Time limit**: the function stops Claude at 6 minutes (Supabase ends it at 400 s). At effort
  medium, with every shift written out in full (person, role, reason), sites with 15 to 24
  people ran past that and always timed out (2026-12-11). Now: effort low, and the answer is
  grouped by person with one reason each and an Opener / Closer label per shift; Operator adds
  the position to make the role. Every response (and each log line) carries `run`: data load
  time, total time and each Claude pass's time and tokens, so a slow run shows where it went.
- **Inputs**: the active roster (no pay rates sent; pay type only, to find management), each
  person's last 6 weeks (iSolved, else Operator time clock, else past schedules; a day without a
  record counts as off only on dates the sources cover), approved time off (never scheduled) and
  pending (avoided), shifts already here (kept) and at other sites (never overlapped, count
  toward 40 hours), and the requirement: the labor plan's people per 30 minutes where the site
  has rules, else typical coverage from history, else 7 AM to 8 PM with 2 on.
- **Handoff rules in the prompt**: coverage first, contiguous shifts of 4+ hours inside earliest
  opener / latest closer, a one-hour lunch for shifts over 6 hours (added mid-shift when missing),
  opening and closing manager, GM Tuesday to Saturday about 45 hours, never a third QC, hourly
  people at most 40.
- **Standard shifts** (`shiftMenu` in `draft.ts`): the shift times from a real Mighty Wash week
  Kevan sent (2026-12-10), set from each site's earliest opener, latest closer and customer
  hours: opener 7:00-4:00, management opener to 4:30, GM day 7:00-5:00, mid 9:30-6:00, closers
  12:00 or 1:00 to 8:30, evenings 3:30 or 4:30 to 8:30, Saturday day 8:00-4:00, MSA 8:00-5:00 and
  12:00-7:00 (only when someone's position is MSA), Sunday opener, full day, mid and closer.
  Claude builds from these, keeps each person on a home shift, and labels shifts
  "<position> - Opener / - Closer". Position is the employee's job role, else their schedule
  position, else GM / AGM / Wash Attendant from pay. Every shift is held to 4 to 10 hours
  after the answer comes back (short ones are lengthened, long ones cut), whatever Claude sends.
- **Checks**: the same schedule checks as the Staffing guide, plus 40 hours and pending time off.
  When they find gaps and there's time, Claude gets one second pass; the better draft is kept.
- **iSolved history** is used only for people who can see iSolved labor (Labor Data admins and
  grants, a Regional Manager for their region's sites). Site GMs get drafts without it.
- Applying adds each shift and its Lunch block to the draft schedule (duplicates skipped);
  publishing stays a separate step.
- **No overtime, allotted hours, fair weeks** (2026-12-29, after Kevan's first real try at MW11 gave
  overtime, more hours than allotted and people with nothing). Claude is told each person's
  hours_so_far, hours_left and aim_for, and the week's allotted hours; then `balance.ts` does the
  arithmetic on whatever comes back: (1) nobody over 40 or their card's limit, (2) down to the
  allotted hours from time the requirement doesn't need, (3) gaps filled by people with room,
  (4) shifts moved, traded or split from people above a fair share to people below it, (5) lunches
  moved off gaps. A fair share is in proportion to usual hours. Coverage is given up only where
  40 hours leaves no other way, and the draft then says the site needs more people.
- **Hours already worked count**: for a week in progress, days that are over count what iSolved
  (only for logins with Labor Data access) or the time clock recorded, else what was scheduled.
- **Who can pass 40**: only salaried management (GM, AGM, manager). A missing pay rate reads as
  salaried, so a Prep or MSA with no rate is still held to 40.
- **Hours on the grid leave lunch out.** Until 2026-12-29 the Schedule page counted the Lunch block's
  hour as work, so five 7:00-4:00 shifts read as 45 hours.
- Tests: `draft_test.ts` and `balance_test.ts`.

## Open questions (from the handoff, not decided here)

- Permian Basin second-prep threshold: left blank (flag + note; never added). Same for
  Central Texas, Panhandle, Big Country QC sites.
- Confirmed customer hours per site: seeded with 7 AM-7 PM and Sunday 11:30 AM-7 PM.
- MW02/MW04 city labels conflict in the source; MW22/MW23 too. Market follows the register.
- MW03 has no cars since 2026-08-10 (remodel) and MW32 none at all: minimum coverage only.
- Christmas Day closure isn't assumed: add it under Closures when confirmed.
- FlexWash's own reports run above Operator's car counts (MW12, Nov 30-Dec 6: 3,801 vs 3,518, 8%); not reconciled.
- iSolved schedules: Operator only knows shifts built on the Schedule page. Whether iSolved's
  API exposes schedules was being probed while iSolved was timing out (2026-12-09).
