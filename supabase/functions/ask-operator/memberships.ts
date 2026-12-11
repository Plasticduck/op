// Operator AI's active_memberships tool: how many active memberships there are now,
// by site and company-wide, SiteWatch (DRB) and FlexWash added together. Converted
// sites still bill their older members in SiteWatch while new members join in
// FlexWash, so a site can have active members in both. It calls member-lookup's mode
// 'active_counts' (rules in member-lookup/counts.ts) with the person's own login, so
// that function decides which sites they get, as it does for the plate lookup.

import type Anthropic from 'npm:@anthropic-ai/sdk'
import type { SupabaseClient } from 'npm:@supabase/supabase-js@2'

export const MEMBERSHIPS_TOOL: Anthropic.Tool = {
  name: 'active_memberships',
  description:
    'Active memberships right now, per site and in total, from BOTH point-of-sale systems added together: SiteWatch (DRB) and FlexWash. ' +
    'Converted sites still bill their older members in SiteWatch while new members join in FlexWash, so one site can have active members in both; they are different people, so the site total is the sum. ' +
    'SiteWatch has no live member list here, so its number is plans billed in the last monthly cycle (sold or recharged, not voided, from the same date last month through yesterday); FlexWash gives its own count of memberships in active status (frozen ones are separate). ' +
    "Also returns each site's SiteWatch members (different customers), new plans sold, recharges and plans ended in that month, FlexWash's count a month ago, FlexWash's frozen count and package mix. plans: true adds SiteWatch's plan mix by site.",
  input_schema: {
    type: 'object',
    properties: {
      site: { type: 'string', description: 'Optional: one site, by number or name (e.g. "17", "MW05"). Leave out for every site.' },
      plans: { type: 'boolean', description: "Optional: true adds SiteWatch's plan mix (plans sold and recharged by plan name) per site and overall." },
    },
  },
}

export const MEMBERSHIPS_NOTE =
  "Active members or memberships right now (how many, by site or company-wide) come from both point-of-sale systems: use the active_memberships tool, which adds SiteWatch (DRB) and FlexWash together. Never answer an active member count from FlexWash alone or from SiteWatch alone, since converted sites still have older members billing in SiteWatch. Give the SiteWatch part, the FlexWash part and the total, and say in a few words that SiteWatch's number is plans billed in the last month. If one system didn't answer, say so and give the other's number as partial. FlexWash's own endpoints are still the place for FlexWash-only detail (churn and its reasons, one customer's membership, trends over time)."

// deno-lint-ignore no-explicit-any
type Any = any
type Input = { site?: unknown; plans?: unknown }

async function invoke(client: SupabaseClient): Promise<Any> {
  const { data, error } = await client.functions.invoke('member-lookup', { body: { mode: 'active_counts' } })
  if (!error) return data ?? {}
  let message = error.message
  const res = (error as { context?: Response }).context
  if (res && typeof res.json === 'function') {
    try {
      const j = await res.json()
      message = j?.message ?? j?.error ?? message
    } catch { /* keep the generic message */ }
  }
  throw new Error(message)
}

const siteNum = (v: unknown): number | null => {
  const m = String(v ?? '').match(/(\d+)/)
  return m ? parseInt(m[1], 10) : null
}

type Plan = { plan: string; sold: number; recharged: number }

function addPlans(into: Map<string, Plan>, list: Plan[] | undefined) {
  for (const p of list ?? []) {
    const cur = into.get(p.plan) ?? { plan: p.plan, sold: 0, recharged: 0 }
    cur.sold += p.sold
    cur.recharged += p.recharged
    into.set(p.plan, cur)
  }
}

export async function activeMemberships(input: Input, client: SupabaseClient): Promise<{ text: string; rows: number }> {
  const d = await invoke(client)
  const all = (d.sites ?? []) as Any[]
  const want = String(input.site ?? '').trim()
  let sites = all
  if (want) {
    const n = siteNum(want)
    sites = all.filter((s) => (n != null ? s.site_number === n : String(s.site).toLowerCase().includes(want.toLowerCase())))
    if (!sites.length) {
      throw new Error(`No active memberships found for site "${want}". Sites with members: ${all.map((s) => s.site).join(', ') || 'none'}.`)
    }
  }
  const withPlans = input.plans === true || sites.length === 1
  const drbDown = d.errors?.drb ? `SiteWatch didn't answer: ${d.errors.drb}` : null
  const flexDown = d.errors?.flexwash ? `FlexWash didn't answer: ${d.errors.flexwash}` : null

  const rows = sites.map((s) => ({
    site: s.site,
    total_active: s.total_active,
    sitewatch_active: drbDown ? 'unavailable' : (s.drb?.active_memberships ?? 0),
    flexwash_active: flexDown ? 'unavailable' : (s.flexwash?.active ?? 0),
    ...(s.drb
      ? {
        sitewatch_month: {
          members: s.drb.members,
          new_plans_sold: s.drb.sold,
          recharged: s.drb.recharged,
          plans_ended: s.drb.terminated,
        },
      }
      : {}),
    ...(s.flexwash?.month_ago != null ? { flexwash_active_a_month_ago: s.flexwash.month_ago } : {}),
    ...(withPlans && s.drb?.plans?.length ? { sitewatch_plans: (s.drb.plans as Plan[]).slice(0, 15) } : {}),
  }))

  const sum = (f: (s: Any) => number) => sites.reduce((t, s) => t + (Number(f(s)) || 0), 0)
  const other = want ? [] : ((d.other_drb ?? []) as Any[])
  const drbTotal = sum((s) => s.drb?.active_memberships) + other.reduce((t, o) => t + (Number(o.active_memberships) || 0), 0)
  const flexTotal = sum((s) => s.flexwash?.active)

  let overallPlans: Plan[] | undefined
  if (input.plans === true && !want) {
    const m = new Map<string, Plan>()
    for (const s of sites) addPlans(m, s.drb?.plans)
    for (const o of other) addPlans(m, o.plans)
    overallPlans = [...m.values()].sort((a, b) => b.sold + b.recharged - (a.sold + a.recharged)).slice(0, 30)
  }

  const out = {
    as_of: d.as_of,
    sitewatch_month: d.drb_window,
    how_counted: {
      sitewatch: `Plans billed (new plans sold + recharges, not voided) from ${d.drb_window?.start} through ${d.drb_window?.end}. A monthly plan bills once in that span, so this is the paid-up plans; a member who changed plans that month counts twice.`,
      flexwash: "FlexWash's own count of memberships in active status today (frozen ones are separate).",
      total: 'SiteWatch + FlexWash: different members, so they add.',
    },
    totals: {
      sitewatch: drbDown ? 'unavailable' : drbTotal,
      flexwash: flexDown ? 'unavailable' : flexTotal,
      combined: drbTotal + flexTotal,
      ...(drbDown || flexDown ? { combined_is_partial: true } : {}),
    },
    sites: rows,
    ...(other.length
      ? {
        sitewatch_not_at_a_store: other.map((o) => ({ name: o.name, active: o.active_memberships, members: o.members })),
        sitewatch_not_at_a_store_note: 'Billed under a SiteWatch site that is not a store (such as HQ). Included in the SiteWatch total, not in any site.',
      }
      : {}),
    ...(!want && d.flexwash_frozen != null ? { flexwash_frozen: d.flexwash_frozen } : {}),
    ...(!want && d.flexwash_by_package ? { flexwash_by_package: d.flexwash_by_package } : {}),
    ...(overallPlans ? { sitewatch_plans_overall: overallPlans } : {}),
    ...(d.drb_plans_left_out && withPlans ? { sitewatch_plans_note: 'The SiteWatch plan mix was too long to read this time.' } : {}),
    ...(drbDown || flexDown ? { unavailable: [drbDown, flexDown].filter(Boolean) } : {}),
  }
  return { text: JSON.stringify(out), rows: rows.length }
}
