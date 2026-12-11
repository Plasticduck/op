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

const drb = (active: number, plans: { plan: string; active: number }[] = []) => ({
  active, cancelling: 20, declined_today: 3, past_due: 40, plans,
})

const answer = {
  ok: true,
  as_of: '2026-12-11',
  sites: [
    { site_number: 1, site: 'MW01', total_active: 5030, drb: drb(4580, [{ plan: 'Unlimited WONDER', active: 1138 }]), flexwash: { car_wash_id: '352', active: 450, month_ago: 400 } },
    { site_number: 5, site: 'MW05', total_active: 3246, drb: drb(3246, [{ plan: 'Unlimited WONDER', active: 600 }]), flexwash: null },
    { site_number: 17, site: 'MW17', total_active: 300, drb: null, flexwash: { car_wash_id: '301', active: 300, month_ago: 290 } },
  ],
  other_drb: [{ site_id: 98, store: null, name: 'Mighty Wash Headquarters', active: 955, cancelling: 13, declined_today: 2, past_due: 14, plans: [{ plan: 'Unlimited WONDER', active: 900 }] }],
  totals: { drb: 8781, flexwash: 750, combined: 9531 },
  flexwash_frozen: 37,
  flexwash_by_package: [
    { packageTemplateId: 'a', packageTemplateName: 'Flash UNLMTD', count: 17 },
    { packageTemplateId: 'b', packageTemplateName: 'Mighty UNLMTD', count: 500 },
    { packageTemplateId: 'c', packageTemplateName: 'Old', count: 0 },
  ],
}

Deno.test('every site: both systems side by side, Headquarters in the SiteWatch total', async () => {
  const { client, sent } = fakeClient({ data: answer })
  const r = await activeMemberships({}, client)
  assertEquals(sent, [{ fn: 'member-lookup', body: { mode: 'active_counts' } }])
  const out = JSON.parse(r.text)
  assertEquals(r.rows, 3)
  assertEquals(out.totals, {
    sitewatch: 8781, flexwash: 750, combined: 9531,
    sitewatch_cancelling: 20 + 20 + 13, sitewatch_past_due_not_counted: 40 + 40 + 14,
  })
  assertEquals(out.sites[0], {
    site: 'MW01', total_active: 5030, sitewatch_active: 4580, flexwash_active: 450,
    sitewatch_detail: { cancelling: 20, card_declined_today: 3, past_due_not_counted: 40 },
    flexwash_active_30_days_ago: 400,
  })
  assertEquals(out.sites[2].sitewatch_active, 0)
  assertEquals(out.sitewatch_not_at_a_store, [{ name: 'Mighty Wash Headquarters', active: 955, past_due_not_counted: 14 }])
  assertEquals(out.flexwash_frozen, 37)
  // Packages by name, biggest first, empty ones left out.
  assertEquals(out.flexwash_by_package, [{ package: 'Mighty UNLMTD', active: 500 }, { package: 'Flash UNLMTD', active: 17 }])
  assert(out.how_counted.sitewatch.includes('Past-due members'))
  // No plan mix unless asked (or one site).
  assertEquals(out.sites[0].sitewatch_plans, undefined)
  assertEquals(out.sitewatch_plans_overall, undefined)
})

Deno.test('one site, by number or name, with its plan mix', async () => {
  const { client } = fakeClient({ data: answer })
  const byNum = JSON.parse((await activeMemberships({ site: 'MW05' }, client)).text)
  assertEquals(byNum.sites.map((s: { site: string }) => s.site), ['MW05'])
  assertEquals(byNum.totals.sitewatch, 3246)
  assertEquals(byNum.totals.combined, 3246)
  assertEquals(byNum.sites[0].sitewatch_plans, [{ plan: 'Unlimited WONDER', active: 600 }])
  // Headquarters and company-wide FlexWash figures belong to the whole company, not one site.
  assertEquals(byNum.sitewatch_not_at_a_store, undefined)
  assertEquals(byNum.flexwash_frozen, undefined)
  assertEquals(byNum.flexwash_by_package, undefined)
  const byName = JSON.parse((await activeMemberships({ site: 'mw17' }, client)).text)
  assertEquals(byName.totals.combined, 300)
})

Deno.test('plans: true adds the plan mix per site and overall', async () => {
  const { client } = fakeClient({ data: answer })
  const out = JSON.parse((await activeMemberships({ plans: true }, client)).text)
  assertEquals(out.sitewatch_plans_overall, [{ plan: 'Unlimited WONDER', active: 1138 + 600 + 900 }])
  assertEquals(out.sites[1].sitewatch_plans.length, 1)
})

Deno.test('a site that is not theirs or has no members says which ones they have', async () => {
  const { client } = fakeClient({ data: answer })
  await assertRejects(() => activeMemberships({ site: '40' }, client), Error, 'MW01, MW05, MW17')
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
