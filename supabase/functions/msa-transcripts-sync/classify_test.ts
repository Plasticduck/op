// DENO_NO_PACKAGE_JSON=1 npx deno test --no-lock supabase/functions/msa-transcripts-sync/classify_test.ts
import { assertEquals } from 'jsr:@std/assert@1'
import { classify, cleanName, localAt, toRow } from './classify.ts'

Deno.test('a coded plan is a membership sale with its tier', () => {
  assertEquals(classify(['341XHY - Mighty Protect UNLMTD', 'Intro plan'], [], 1000), { kind: 'membership_sale', tier: 'Mighty' })
  assertEquals(classify(['AB12CD - Special Group Wonder'], [], 0), { kind: 'membership_sale', tier: 'Wonder' })
  assertEquals(classify(['ZZ99ZZ - MVP UNLMTD'], [], 0), { kind: 'membership_sale', tier: 'Other' })
})

Deno.test('member, fleet, issue, retail and other washes', () => {
  assertEquals(classify(['Wonder Clean UNLMTD'], ['Wonder Clean'], 0).kind, 'member')
  assertEquals(classify(['Fleet Wonder'], ['Fleet Wonder'], 0).kind, 'fleet')
  assertEquals(classify(['Wonder Clean - Issue'], ['Wonder Clean - Issue'], 0).kind, 'issue')
  assertEquals(classify(['Super Shine', 'NM Sales Tax'], ['Super Shine'], 2199).kind, 'retail')
  // A package rung up at $0 (courtesy card, free wash) is not a paying customer.
  assertEquals(classify(['Mighty Protect', 'PB Courtesy Card'], ['Mighty Protect'], 0).kind, 'other')
  assertEquals(classify(['$25 Hustle Interior'], ['$25 Hustle Interior'], 2500).kind, 'other')
})

Deno.test('local time parses and moves out of a wrong FlexWash zone', () => {
  assertEquals(localAt('11/29/2026 7:05 PM', 'America/Chicago', 'America/Chicago'), '2026-11-29T19:05:00')
  assertEquals(localAt('1/2/2026 12:30 AM', 'America/Chicago', 'America/Chicago'), '2026-01-02T00:30:00')
  assertEquals(localAt('1/2/2026 12:30 PM', 'America/Chicago', 'America/Chicago'), '2026-01-02T12:30:00')
  // MW #24 is set to New York in FlexWash; the site is Central.
  assertEquals(localAt('11/29/2026 8:15 AM', 'America/New_York', 'America/Chicago'), '2026-11-29T07:15:00')
  assertEquals(localAt('garbage', 'America/Chicago', 'America/Chicago'), null)
})

Deno.test('one person under several spellings becomes one name', () => {
  assertEquals(cleanName('SHANE MCKINNEY'), 'Shane Mckinney')
  assertEquals(cleanName('shane mckinney'), 'Shane Mckinney')
  assertEquals(cleanName('Shane Mckinney'), 'Shane Mckinney')
  assertEquals(cleanName('Lillie Ann\tYounglove'), 'Lillie Ann Younglove')
  assertEquals(cleanName('russell Nordland'), 'Russell Nordland')
  assertEquals(cleanName('Anna McDonald'), 'Anna McDonald')
  assertEquals(cleanName("mary o'neil-smith"), "Mary O'Neil-Smith")
  assertEquals(cleanName('Maria, Santana'), 'Maria, Santana')
  assertEquals(cleanName('  '), null)
  assertEquals(cleanName(null), null)
})

Deno.test('toRow keeps the transcript and drops unknown fields', () => {
  const row = toRow({
    id: 123, total: 2199, localizedInsertedAt: '11/29/2026 6:49 PM',
    employee: { id: '7', name: ' Pat Doe ' }, customer: null,
    lineItems: [{ id: '1', name: 'Super Shine', priceInCents: 2199, addOnServiceId: null }],
    purchasedItems: ['Super Shine'],
    audioFile: { id: 'a1', url: 'https://example.com/a.webm', audioTranscript: { transcript: 'Hi', audioSegments: [{ speakerLabel: 'spk_0', transcript: 'Hi' }] } },
  }, { site_number: 17, car_wash_id: '352', account_id: 'acc' }, 'America/Denver', 'America/Denver')!
  assertEquals(row.id, '123')
  assertEquals(row.kind, 'retail')
  assertEquals(row.employee_name, 'Pat Doe')
  assertEquals(row.customer_name, null)
  assertEquals(row.local_at, '2026-11-29T18:49:00')
  assertEquals(row.segments, [{ speakerLabel: 'spk_0', transcript: 'Hi' }])
  assertEquals(row.line_items, [{ name: 'Super Shine', priceInCents: 2199 }])
})
