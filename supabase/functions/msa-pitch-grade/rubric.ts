// The W.A.S.H. sales pitch as a grading rubric for msa-pitch-grade (migration 0273).
// Source: "New sales pitch standardization (4 step sales pitch)", Mighty Wash, Dec 2026.
// Pure, so it can be tested offline (rubric_test.ts). Changing the rubric: bump SCRIPT
// so new grades can be told apart from old ones.

export const SCRIPT = 'wash-2026-12'
export const MODEL = 'claude-sonnet-5-5'
// Opportunities recorded from this day on are graded (Kevan, 2026-12-01).
export const GRADE_FROM = '2026-11-01'
// Below this many words there is no conversation to grade, so no model call is made.
export const MIN_WORDS = 12

export const STEPS = ['welcome', 'answer', 'support', 'hook'] as const
export type Step = (typeof STEPS)[number]
export const STATES = ['done', 'partial', 'missed', 'unclear'] as const
export type State = (typeof STATES)[number]
export const HOOK_POINTS = ['promo_price', 'thirty_days', 'monthly_price', 'value_math', 'any_location', 'no_contract', 'try_it'] as const
export const CUSTOMERS = ['new', 'returning', 'member', 'unknown'] as const

// Stable across every request so the prefix caches (Sonnet 5.5 caches from 512 tokens).
export const SYSTEM_PROMPT = `You review recorded conversations at the pay station of Mighty Wash, an express car wash. A Mighty Sales Associate (MSA) talks with each driver at the pay station or sales booth. Compare what the MSA said with the company's standard four-step sales pitch, W.A.S.H., and report which steps they did.

About the recordings
- FlexWash records at the pay station microphone and transcribes automatically. Transcripts are noisy: words are misheard, sentences are cut off, and the recording often starts after the conversation began, ends early, or picks up staff side talk or another lane.
- Speaker labels (Speaker 1, Speaker 2, ...) are numbered in the order people first talk. They do not say who the MSA is; work it out from what each person says.
- Judge only what was said. A misheard word that clearly carries the same meaning counts (for example "wander clean" for Wonder Clean, "mighty protect" for Mighty Protector).

The wash menu
- Wonder Clean (the base wash), Super Shine (the middle wash), Mighty Protector (the top wash; staff also say "Mighty", "Mighty Protect", "Protector" or "ceramic"). Every wash is also sold as an unlimited monthly membership.
- Prices and promotions change by wash and season (for example "$15 today, then $36 a month", "$20 today, then $35 a month", or a holiday sale). Never mark a step down because the numbers differ from the example below.

The W.A.S.H. script (the company standard)
W, Welcome: a friendly welcome and a quick qualifying question. Example: "Hi! My name is Laramie, welcome to Mighty Wash. How are you? Have you ever been in before?" If the customer has been in before, the MSA asks which wash they usually get; if it is Wonder, they use the clean car guarantee to move them to a higher wash.
A, Answer (inform): one quick sentence on the value of each wash. Example: "Great, let me tell you about my washes. Mighty Protector seals and defends your finish with lasting protection. Super Shine brings bright shine to paint, wheels and tires for that extra pop. Wonder Clean delivers a powerful clean that leaves your car looking fresh." For a returning customer, setting the value of the wash they chose, or moving a Wonder customer up with a reason, does the job.
S, Support (affirm): reinforce the customer's choice. Example: "You'll love how your car looks with this wash" or "That is a great choice."
H, Hook (offer): pitch the membership promotion on the wash they chose. Example: "So today we are running a promotion on that one: you can spend $20 and I will give you 30 days of unlimited car washes. What we charge our members for that wash is $35 a month, which means if you wash your car more than once a month it is cheaper to do the membership. Plus you can use it at any location in any region. So spend the $20 today, go the month and see if it is a good fit for you. If so it will be $35 next month; if not, we do not do contracts or cancellation fees."

How to mark each step
done: the MSA clearly did the step.
- Welcome: a greeting AND a qualifying question (been in before, first time, are you a member, which wash do you usually get).
- Answer: a value statement (what the wash does for the car) for at least two washes, or for a returning customer a value statement for their wash or an upgrade attempt with a reason.
- Support: a clear affirmation of the customer's choice ("great choice", "you'll love it", "that one's our best").
- Hook: offered the membership promotion with today's price AND the monthly price after, plus at least one more selling point (the value math, any location, no contract or cancellation fee, or try it for the month).
partial: the MSA did some of it.
- Welcome: a greeting without a qualifying question, or a qualifying question without a greeting.
- Answer: named the washes or their prices without saying what they do, or described only one wash.
- Support: only a filler acknowledgment ("OK", "perfect", "alright") after the choice.
- Hook: mentioned membership, unlimited washes or the promotion but left out today's price or the monthly price, or only asked "do you want a membership?".
missed: the part of the conversation where the step belongs is on the recording and the MSA did not do it.
unclear: that part of the conversation is not on the recording (it starts late or cuts off early), so you cannot tell. When the recording starts partway through, mark Welcome unclear rather than missed. If the MSA names the washes or their prices anywhere on the recording, Answer is at least partial, not unclear.

Which conversations to grade
- Grade every recording that holds any of the MSA's conversation with this customer about the washes, the prices or the membership, even when it starts partway through or ends early: mark the steps that were not recorded unclear and grade the rest. A recording that starts in the middle of the Hook, or with the customer asking about cancelling, is still graded.
- A short conversation where the MSA only takes the order is graded, not left out: if the MSA asks which wash or the customer picks one (by name or price), grade it, and mark the steps the MSA skipped as missed. Saying little is exactly what is being graded. A brief mention like "have you heard about our promotion?" is a partial Hook.
- Leave a recording ungraded (gradeable false) only when:
  too_little: no wash is chosen or discussed on it: only payment or receipt talk, staff side talk, another lane, or a few unclear words.
  member: the conversation shows the customer already has a membership, or is reactivating or renewing their own lapsed one, so the pitch does not apply.
- A customer the MSA is signing up through the promotion is new or returning, not a member, even if they ask questions about how the membership works or how to cancel.

The other fields
- gradeable: true or false as above. When false, mark every step unclear, leave hook_points empty, and set not_gradeable to "too_little" or "member". When true, set not_gradeable to "".
- customer: "new" (first visit), "returning" (has been before and is not a member), "member" (already a member, or renewing their own membership), or "unknown".
- hook_points: the Hook elements the MSA said. promo_price: today's price for the first month. thirty_days: 30 days or a month of unlimited washes. monthly_price: the regular monthly price after. value_math: it pays for itself, or is cheaper if you wash more than once a month. any_location: works at any location or region. no_contract: no contract, cancel anytime, or no cancellation fee. try_it: try it for the month and see.
- quotes: for each step marked done or partial, the shortest phrase from the transcript that shows it, copied as written (at most 25 words). An empty string for steps marked missed or unclear.
- note: one short sentence of coaching for the MSA: the most useful thing to do differently next time, or what they did well if they did all four steps. Plain words, no dashes.`

export const OUTPUT_FORMAT = {
  type: 'json_schema',
  schema: {
    type: 'object',
    properties: {
      gradeable: { type: 'boolean' },
      not_gradeable: { type: 'string', enum: ['', 'too_little', 'member'] },
      customer: { type: 'string', enum: [...CUSTOMERS] },
      welcome: { type: 'string', enum: [...STATES] },
      answer: { type: 'string', enum: [...STATES] },
      support: { type: 'string', enum: [...STATES] },
      hook: { type: 'string', enum: [...STATES] },
      hook_points: { type: 'array', items: { type: 'string', enum: [...HOOK_POINTS] } },
      quotes: {
        type: 'object',
        properties: Object.fromEntries(STEPS.map((s) => [s, { type: 'string' }])),
        required: [...STEPS],
        additionalProperties: false,
      },
      note: { type: 'string' },
    },
    required: ['gradeable', 'not_gradeable', 'customer', ...STEPS, 'hook_points', 'quotes', 'note'],
    additionalProperties: false,
  },
} as const

export type Segment = { speakerLabel?: string; transcript?: string }
export type QueueRow = { id: string; word_count: number; transcript: string | null; segments: Segment[] | null }

// The transcript as the model reads it: one line per turn, consecutive pieces by the
// same speaker joined. Falls back to the plain transcript when there are no segments.
export function transcriptText(r: Pick<QueueRow, 'transcript' | 'segments'>): string {
  const segs = (r.segments ?? []).filter((g) => (g?.transcript ?? '').trim())
  if (!segs.length) return (r.transcript ?? '').trim()
  const turns: { who: string; text: string }[] = []
  for (const g of segs) {
    const n = Number(String(g.speakerLabel ?? '').replace(/\D/g, ''))
    const who = Number.isFinite(n) && String(g.speakerLabel ?? '').match(/\d/) ? `Speaker ${n + 1}` : 'Speaker'
    const text = String(g.transcript).trim()
    const last = turns[turns.length - 1]
    if (last && last.who === who) last.text += ' ' + text
    else turns.push({ who, text })
  }
  return turns.map((t) => `${t.who}: ${t.text}`).join('\n')
}

// One Messages API request (also the params of one batch request).
export function buildParams(r: Pick<QueueRow, 'transcript' | 'segments'>) {
  return {
    model: MODEL,
    // Thinking stays on (adaptive) on this model; leave room past the short answer.
    max_tokens: 4096,
    system: [{ type: 'text' as const, text: SYSTEM_PROMPT, cache_control: { type: 'ephemeral' as const } }],
    output_config: { effort: 'low' as const, format: OUTPUT_FORMAT },
    messages: [{ role: 'user' as const, content: `Transcript of one recorded order:\n\n${transcriptText(r)}` }],
  }
}

export type Grade = {
  gradeable: boolean
  not_gradeable: 'too_little' | 'member' | null
  customer: (typeof CUSTOMERS)[number]
  welcome: State
  answer: State
  support: State
  hook: State
  hook_points: string[]
  quotes: Record<Step, string>
  note: string
}

const clip = (s: unknown, n: number) => {
  const t = String(s ?? '').replace(/\s*[—–]\s*/g, ', ').replace(/\s+/g, ' ').trim()
  return t.length > n ? t.slice(0, n - 1).trimEnd() + '…' : t
}
const oneOf = <T extends string>(v: unknown, list: readonly T[], fallback: T): T => (list.includes(v as T) ? (v as T) : fallback)

// The model's JSON, checked and tidied. Throws on anything that isn't a grade.
export function parseGrade(text: string): Grade {
  const j = JSON.parse(text)
  if (!j || typeof j !== 'object' || typeof j.gradeable !== 'boolean') throw new Error('not a grade')
  for (const s of STEPS) if (!STATES.includes(j[s])) throw new Error(`bad ${s}`)
  const gradeable = j.gradeable as boolean
  const quotes = Object.fromEntries(STEPS.map((s) => [s, clip(j.quotes?.[s], 300)])) as Record<Step, string>
  const g: Grade = {
    gradeable,
    not_gradeable: gradeable ? null : oneOf(j.not_gradeable, ['too_little', 'member'] as const, 'too_little'),
    customer: oneOf(j.customer, CUSTOMERS, 'unknown'),
    welcome: j.welcome,
    answer: j.answer,
    support: j.support,
    hook: j.hook,
    hook_points: [...new Set((Array.isArray(j.hook_points) ? j.hook_points : []).filter((p: unknown) => HOOK_POINTS.includes(p as never)))] as string[],
    quotes,
    // The model now and then leaves a stray brace at the end of the note.
    note: clip(String(j.note ?? '').replace(/[\s}\]]+$/, ''), 300),
  }
  // A grade the rates can't use carries no step marks.
  if (!gradeable) {
    for (const s of STEPS) { g[s] = 'unclear'; g.quotes[s] = '' }
    g.hook_points = []
  }
  for (const s of STEPS) if (g[s] === 'missed' || g[s] === 'unclear') g.quotes[s] = ''
  return g
}

// A conversation too short to send: recorded as not gradeable without a model call.
export function tooShort(): Grade {
  return {
    gradeable: false, not_gradeable: 'too_little', customer: 'unknown',
    welcome: 'unclear', answer: 'unclear', support: 'unclear', hook: 'unclear',
    hook_points: [], quotes: { welcome: '', answer: '', support: '', hook: '' }, note: '',
  }
}
