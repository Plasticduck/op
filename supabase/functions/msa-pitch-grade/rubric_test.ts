// DENO_NO_PACKAGE_JSON=1 npx deno test --no-lock supabase/functions/msa-pitch-grade/rubric_test.ts
import { assertEquals, assertThrows } from 'jsr:@std/assert@1'
import { buildParams, OUTPUT_FORMAT, parseGrade, STEPS, SYSTEM_PROMPT, transcriptText, tooShort } from './rubric.ts'

const grade = (over: Record<string, unknown> = {}) => JSON.stringify({
  gradeable: true, not_gradeable: '', customer: 'new',
  welcome: 'done', answer: 'partial', support: 'missed', hook: 'done',
  hook_points: ['promo_price', 'monthly_price', 'no_contract'],
  quotes: { welcome: 'Welcome to Mighty Wash, first time?', answer: 'we got the Wonder and the Super Shine', support: 'should be empty', hook: '$15 today then $36 a month' },
  note: 'Tell them what each wash does — not just the names.',
  ...over,
})

Deno.test('turns are joined by speaker and numbered from 1', () => {
  const t = transcriptText({
    transcript: 'ignored',
    segments: [
      { speakerLabel: 'spk_0', transcript: 'Hi, welcome in.' },
      { speakerLabel: 'spk_0', transcript: 'First time?' },
      { speakerLabel: 'spk_1', transcript: 'Yes.' },
      { speakerLabel: 'spk_0', transcript: '  ' },
    ],
  })
  assertEquals(t, 'Speaker 1: Hi, welcome in. First time?\nSpeaker 2: Yes.')
})

Deno.test('no segments falls back to the plain transcript', () => {
  assertEquals(transcriptText({ transcript: '  just words ', segments: null }), 'just words')
  assertEquals(transcriptText({ transcript: null, segments: [] }), '')
})

Deno.test('a good grade is kept, with quotes only on steps that were heard', () => {
  const g = parseGrade(grade())
  assertEquals([g.welcome, g.answer, g.support, g.hook], ['done', 'partial', 'missed', 'done'])
  assertEquals(g.not_gradeable, null)
  assertEquals(g.quotes.support, '')
  assertEquals(g.quotes.hook, '$15 today then $36 a month')
  // No em dashes in anything shown on the page.
  assertEquals(g.note, 'Tell them what each wash does, not just the names.')
})

Deno.test('an ungradeable conversation carries no step marks', () => {
  const g = parseGrade(grade({ gradeable: false, not_gradeable: 'member', customer: 'member' }))
  assertEquals(STEPS.map((s) => g[s]), ['unclear', 'unclear', 'unclear', 'unclear'])
  assertEquals(g.hook_points, [])
  assertEquals(g.not_gradeable, 'member')
  assertEquals(Object.values(g.quotes), ['', '', '', ''])
})

Deno.test('unknown hook points and duplicates are dropped; bad values fall back', () => {
  const g = parseGrade(grade({ hook_points: ['promo_price', 'promo_price', 'free_puppy'], customer: 'alien', not_gradeable: 'nope' }))
  assertEquals(g.hook_points, ['promo_price'])
  assertEquals(g.customer, 'unknown')
  assertEquals(g.not_gradeable, null)
  assertEquals(parseGrade(grade({ gradeable: false, not_gradeable: 'nope' })).not_gradeable, 'too_little')
})

Deno.test('anything that is not a grade throws', () => {
  assertThrows(() => parseGrade('not json'))
  assertThrows(() => parseGrade('{}'))
  assertThrows(() => parseGrade(grade({ hook: 'kind of' })))
})

Deno.test('a stray closing brace on the note is dropped', () => {
  assertEquals(parseGrade(grade({ note: 'Pitch the monthly price.}' })).note, 'Pitch the monthly price.')
})

Deno.test('long quotes are cut', () => {
  const g = parseGrade(grade({ quotes: { welcome: 'x'.repeat(500), answer: '', support: '', hook: '' } }))
  assertEquals(g.quotes.welcome.length, 300)
})

Deno.test('the request: cached rubric, structured output, transcript as the only user turn', () => {
  const p = buildParams({ transcript: 'Hello there', segments: null })
  assertEquals(p.system[0].text, SYSTEM_PROMPT)
  assertEquals(p.system[0].cache_control, { type: 'ephemeral' })
  assertEquals(p.output_config.format, OUTPUT_FORMAT)
  assertEquals(p.messages.length, 1)
  assertEquals(p.messages[0].content, 'Transcript of one recorded order:\n\nHello there')
  // Every field the page reads is required in the schema.
  assertEquals([...OUTPUT_FORMAT.schema.required].sort(), ['answer', 'customer', 'gradeable', 'hook', 'hook_points', 'not_gradeable', 'note', 'quotes', 'support', 'welcome'])
})

Deno.test('a too-short recording is a not-gradeable grade', () => {
  const g = tooShort()
  assertEquals(g.gradeable, false)
  assertEquals(g.not_gradeable, 'too_little')
  assertEquals(STEPS.map((s) => g[s]), ['unclear', 'unclear', 'unclear', 'unclear'])
})
