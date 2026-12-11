// deno test --no-lock supabase/functions/ask-operator/memberships_test.ts
import { assert, assertEquals, assertRejects } from 'jsr:@std/assert@1'
import type { SupabaseClient } from 'npm:@supabase/supabase-js@2'
import { activeMemberships } from './memberships.ts'

function fakeClient(answer: { data?: unknown; error?: unknown }) {
  const sent: { fn: string; body: unknown }[] = []
  const client = {
    functions: {
      invoke: (fn: string, opts: { body: unknown }) => {
        sent.push({ fn, body: opts.body })
        return Promise.resolve({ data: null, error: null, ...answer })
      },
    },
  } as unknown as SupabaseClient
  return { client, sent }
}

const drb = (active: number, plans: { plan: string; sold: number; recharged: number }[] = []) => ({
  active_memberships: active, members: active - 5, sold: 20, recharged: active - 20, terminated: 8, plans,
})

const answer = {
  ok: true,
  as_of: '2026-12-11',
  drb_window: { start: '2026-11-11', end: '2026-12-10' },
  sites: [
    { site_number: 1, site: 'MW01 Amarillo', total_active: 2370, drb: drb(1920, [{ plan: 'Mighty Recharge', sold: 0, recharged: 1000 }]), flexwash: { car_wash_id: '352', active: 450, month_ago: 400 } },
    { site_number: 5, site: 'MW05 Canyon', total_active: 900, drb: drb(900, [{ plan: 'Mighty Recharge', sold: 0, recharged: 600 }]), flexwash: null },
    { site_number: 17, site: 'MW17 Lubbock', total_active: 300, drb: null, flexwash: { car_wash_id: '301', active: 300, month_ago: 290 } },
  ],
  other_drb: [{ site_id: 98, store: null, name: 'Mighty Wash HQ', active_memberships: 40, members: 39, sold: 0, recharged: 40, terminated: 0, plans: [{ plan: 'Mighty Recharge', sold: 0, recharged: 40 }] }],
  totals: { drb: 2860, flexwash: 750, combined: 3610 },
  flexwash_frozen: 12,
  flexwash_by_package: [{ name: 'Mighty', count: 500 }],
}

Deno.test('every site: both systems side by side, HQ billing in the SiteWatch total', async () => {
  const { client, sent } = fakeClient({ data: answer })
  const r = await activeMemberships({}, client)
  assertEquals(sent, [{ fn: 'member-lookup', body: { mode: 'active_counts' } }])
  const out = JSON.parse(r.text)
  assertEquals(r.rows, 3)
  assertEquals(out.totals, { sitewatch: 2860, flexwash: 750, combined: 3610 })
  assertEquals(out.sites[0], {
    site: 'MW01 Amarillo', total_active: 2370, sitewatch_active: 1920, flexwash_active: 450,
    sitewatch_month: { members: 1915, new_plans_sold: 20, recharged: 1900, plans_ended: 8 },
    flexwash_active_a_month_ago: 400,
  })
  assertEquals(out.sites[2].sitewatch_active, 0)
  assertEquals(out.sitewatch_not_at_a_store, [{ name: 'Mighty Wash HQ', active: 40, members: 39 }])
  assertEquals(out.flexwash_frozen, 12)
  assert(out.how_counted.sitewatch.includes('2026-11-11 through 2026-12-10'))
  // No plan mix unless asked (or one site).
  assertEquals(out.sites[0].sitewatch_plans, undefined)
  assertEquals(out.sitewatch_plans_overall, undefined)
})

Deno.test('one site, by number or name, with its plan mix', async () => {
  const { client } = fakeClient({ data: answer })
  const byNum = JSON.parse((await activeMemberships({ site: 'MW05' }, client)).text)
  assertEquals(byNum.sites.map((s: { site: string }) => s.site), ['MW05 Canyon'])
  assertEquals(byNum.totals, { sitewatch: 900, flexwash: 0, combined: 900 })
  assertEquals(byNum.sites[0].sitewatch_plans, [{ plan: 'Mighty Recharge', sold: 0, recharged: 600 }])
  // HQ and company-wide FlexWash figures belong to the whole company, not one site.
  assertEquals(byNum.sitewatch_not_at_a_store, undefined)
  assertEquals(byNum.flexwash_frozen, undefined)
  const byName = JSON.parse((await activeMemberships({ site: 'lubbock' }, client)).text)
  assertEquals(byName.totals.combined, 300)
})

Deno.test('plans: true adds the plan mix per site and overall', async () => {
  const { client } = fakeClient({ data: answer })
  const out = JSON.parse((await activeMemberships({ plans: true }, client)).text)
  assertEquals(out.sitewatch_plans_overall, [{ plan: 'Mighty Recharge', sold: 0, recharged: 1640 }])
  assertEquals(out.sites[1].sitewatch_plans.length, 1)
})

Deno.test('a site that is not theirs or has no members says which ones they have', async () => {
  const { client } = fakeClient({ data: answer })
  await assertRejects(() => activeMemberships({ site: '40' }, client), Error, 'MW01 Amarillo, MW05 Canyon, MW17 Lubbock')
})

Deno.test('one system down: the other still answers, marked partial', async () => {
  const down = {
    ...answer,
    sites: answer.sites.map((s) => ({ ...s, drb: null, total_active: s.flexwash?.active ?? 0 })).filter((s) => s.flexwash),
    other_drb: [],
    totals: { drb: null, flexwash: 750, combined: 750 },
    errors: { drb: 'custom_query failed (502)' },
  }
  const { client } = fakeClient({ data: down })
  const out = JSON.parse((await activeMemberships({}, client)).text)
  assertEquals(out.totals, { sitewatch: 'unavailable', flexwash: 750, combined: 750, combined_is_partial: true })
  assertEquals(out.sites[0].sitewatch_active, 'unavailable')
  assertEquals(out.unavailable, ["SiteWatch didn't answer: custom_query failed (502)"])
})

Deno.test('a refusal from member-lookup comes through as the error', async () => {
  const res = new Response(JSON.stringify({ error: 'forbidden' }), { status: 403 })
  const { client } = fakeClient({ error: Object.assign(new Error('Edge Function returned a non-2xx status code'), { context: res }) })
  await assertRejects(() => activeMemberships({}, client), Error, 'forbidden')
})
