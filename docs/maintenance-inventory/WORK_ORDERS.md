# Work orders and machines (migration 0304)

The goal: every maintenance work order in Operator, every machine logged with its install
date and the cars it has washed, and the tunnel showing what's running and what's down.

## A work order moves its machine

`work_orders.machine_state` says what a work order means for its machine:

| Value | Meaning | Machine shows |
| --- | --- | --- |
| `running` | Needs work, still running | no change |
| `broken` | Broken down | Broken down (`offline_unplanned`) |
| `maintenance` | Down on purpose | Down for maintenance (`offline_planned`) |
| `no_machine` | A person said it isn't about a machine | n/a |
| null | Nobody has said | no change |

`mi__wo_machine_state` (trigger on `work_orders`) acts only on a change:

- While a work order is open with `broken` or `maintenance`, its machine carries that status. With
  several, broken beats maintenance.
- When the last one is closed, moved to another machine or changed to `running`, the machine goes
  back to Running. Closing it from Operator asks first; "No, leave it down" sends `still_down`.
- A status set by hand on the machine stays until a work order that took it down closes or changes.
- A work order with no `machine_state` never touches a machine. MaintainX has no such field, so
  nothing imported takes a machine down until a person says so here.

`mi__equipment_downtime` (trigger on `equipment.status`) writes `downtime_events`, with the work
order that caused it, for accounts that have `mi_settings`. Broken to planned (or back) starts a new
row. `reason_category = 'planned'` is left out of the repair-time report. The Downtime page writes
its own row first and then the status, so it never makes two.

## Screens

- **Work orders**: Open, No machine yet, Machine down, No site (director and admins), Done
  (`?show=`). "No machine yet" offers the likely machine from the title (`machineMatch.ts`), Another,
  and Not a machine.
- **One work order** (`WorkOrderMachine.tsx`): the machine, Is it running?, and for work orders run
  in Operator the status and priority.
- **New work order** (`WorkOrderDialog.tsx`): shared by the tab, a machine's page and the tunnel's
  panel. With a machine picked, "Is it running?" has to be answered.
- **Tunnel**: a machine that runs with a component down is flagged amber as "Part down"
  (`stateOf` in `tunnel/tones.ts`), and its open work orders include its components'.
- **Equipment**: Select, then Install date, sets many at once (`mi_equipment_bulk` ops `installed`
  and `installed_blank`, which leaves existing dates alone).
- **Setup progress** (`/setup`, in the More menu, rank 2 and up): the four steps per site.

`machineMatch.ts` was measured in Dec 2026 on 134 work orders that already named a machine: it made
a suggestion for 78 and 66 were right. It only suggests; a person taps.

## Numbers

Work orders made in Operator start above 20000. MaintainX numbers its own (6,542 in Dec 2026) and
`(account_id, number)` is unique, so the old counter (84) collided with imported ones.

## MaintainX

`sync-maintainx` runs hourly and stays the source of status, priority, title and description for the
work orders it brings in; `mi_work_order_set` refuses to change status or priority on those.
A machine or site picked in Operator is kept (`machine_by_hand`), unless MaintainX moves the work
order to a different site. A work order that came in without a site sits in the archived
"Mighty Wash (Unassigned)" location, which only the director and admins see here.

**Turning MaintainX off:** set `mi_settings.maintainx_sync = false` for the account. The sync stops
bringing anything in and every work order, old ones included, can be run in Operator. Then unschedule
the `sync-maintainx-hourly` cron job. Don't do it before the people who write work orders have access.

## Car counts

A machine's count is every car at its site (DRB less test cars, plus FlexWash, by day from
`site_daily_metrics`) since its install date or last replacement. Daily counts start in 2023 or when
the site joined, so an earlier install date undercounts; the machine's page says so.

Tests: `supabase/tests/mi_work_orders.sql`. Try the screens without signing in on the dev page
(`dev/tunnel3d-page.html`, see TUNNEL.md): it serves work orders, Setup progress and Equipment too.
