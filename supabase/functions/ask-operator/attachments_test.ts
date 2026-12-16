import { assert, assertEquals, assertRejects } from 'jsr:@std/assert@1'
import { BUDGET_BYTES, MAX_FILES, NO_TEXT, cleanAttachments, fitBudget, turnContent, type Attachment } from './attachments.ts'

const UID = '11111111-2222-3333-4444-555555555555'
const file = (name: string, kind: Attachment['kind'], size = 1000, owner = UID): Attachment => ({
  path: `${owner}/abc/${name}`,
  name,
  kind,
  type: kind === 'image' ? 'image/jpeg' : kind === 'pdf' ? 'application/pdf' : 'text/plain',
  size,
})

Deno.test('a question with no files has no attachments', () => {
  assertEquals(cleanAttachments(undefined, UID, true), [])
  assertEquals(cleanAttachments(null, UID), [])
})

Deno.test('files in the person\'s own folder are taken as they are', () => {
  const list = [file('a.jpg', 'image'), file('b.pdf', 'pdf'), file('c.xlsx.txt', 'text')]
  assertEquals(cleanAttachments(list, UID, true), list)
})

Deno.test('someone else\'s file is refused now and dropped from earlier turns', () => {
  const theirs = file('x.pdf', 'pdf', 10, '99999999-2222-3333-4444-555555555555')
  assert('error' in cleanAttachments([theirs], UID, true))
  assertEquals(cleanAttachments([theirs, file('ok.pdf', 'pdf')], UID), [file('ok.pdf', 'pdf')])
})

Deno.test('a path that climbs out of the folder is refused', () => {
  assert('error' in cleanAttachments([{ ...file('a.pdf', 'pdf'), path: `${UID}/../other/a.pdf` }], UID, true))
})

Deno.test('a kind and type that do not match are refused', () => {
  assert('error' in cleanAttachments([{ ...file('a.pdf', 'pdf'), type: 'image/jpeg' }], UID, true))
  assert('error' in cleanAttachments([{ ...file('a.heic', 'image'), type: 'image/heic' }], UID, true))
  assert('error' in cleanAttachments([{ ...file('a.exe', 'pdf'), kind: 'binary' }], UID, true))
})

Deno.test('too many files, or too much together, is refused', () => {
  const many = Array.from({ length: MAX_FILES + 1 }, (_, i) => file(`${i}.jpg`, 'image'))
  assert('error' in cleanAttachments(many, UID, true))
  assertEquals((cleanAttachments(many, UID) as Attachment[]).length, MAX_FILES)
  const big = [file('a.pdf', 'pdf', BUDGET_BYTES), file('b.pdf', 'pdf', 1)]
  assert('error' in cleanAttachments(big, UID, true))
})

Deno.test('earlier files fit newest turn first, after the files asked about now', () => {
  const old = [file('old.pdf', 'pdf', 600)]
  const mid = [file('mid1.jpg', 'image', 300), file('mid2.jpg', 'image', 300)]
  const fresh = [file('new.pdf', 'pdf', 300)]
  const keep = fitBudget([old, mid, fresh], 100, 1000)
  assertEquals([...keep].sort(), [fresh[0].path, mid[0].path, mid[1].path].sort())
  // A file too big for what's left is skipped, but a smaller older one still fits.
  const keep2 = fitBudget([[file('small.jpg', 'image', 50)], [file('huge.pdf', 'pdf', 5000)]], 0, 100)
  assertEquals([...keep2], [`${UID}/abc/small.jpg`])
})

const blobs: Record<string, Blob> = {
  [`${UID}/abc/a.jpg`]: new Blob([new Uint8Array([1, 2, 3])], { type: 'image/jpeg' }),
  [`${UID}/abc/b.pdf`]: new Blob([new TextEncoder().encode('%PDF-1.7')], { type: 'application/pdf' }),
  [`${UID}/abc/c.xlsx.txt`]: new Blob(['## Sheet: Sales\nsite,cars\nMW01,120'], { type: 'text/plain' }),
}
const load = (path: string) => blobs[path] ? Promise.resolve(blobs[path]) : Promise.reject(new Error('gone'))

Deno.test('a turn is each file, then the words', async () => {
  const content = await turnContent('What does this show?', [file('a.jpg', 'image'), file('b.pdf', 'pdf'), file('c.xlsx.txt', 'text')], load)
  assertEquals(content.map((b) => b.type), ['text', 'image', 'document', 'document', 'text'])
  assertEquals(content[0], { type: 'text', text: 'Attached photo: a.jpg' })
  assertEquals(content[1], { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: 'AQID' } })
  assertEquals(content[2], { type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: 'JVBERi0xLjc=' }, title: 'b.pdf' })
  assertEquals(content[3], { type: 'document', source: { type: 'text', media_type: 'text/plain', data: '## Sheet: Sales\nsite,cars\nMW01,120' }, title: 'c.xlsx.txt' })
  assertEquals(content[4], { type: 'text', text: 'What does this show?' })
})

Deno.test('files with no words ask what they show', async () => {
  const content = await turnContent('  ', [file('a.jpg', 'image')], load)
  assertEquals(content[content.length - 1], { type: 'text', text: NO_TEXT })
})

Deno.test('a file that cannot be read now is an error; in an earlier turn it is named', async () => {
  await assertRejects(() => turnContent('x', [file('missing.pdf', 'pdf')], load, { strict: true }), Error, 'missing.pdf')
  const content = await turnContent('x', [file('missing.pdf', 'pdf')], load)
  assertEquals(content[0].type, 'text')
  assert((content[0] as { text: string }).text.includes("missing.pdf was attached here but couldn't be opened"))
})

Deno.test('an earlier file past the budget is named, not sent', async () => {
  const content = await turnContent('x', [file('a.jpg', 'image'), file('b.pdf', 'pdf')], load, { include: new Set([`${UID}/abc/b.pdf`]) })
  assertEquals(content.map((b) => b.type), ['text', 'document', 'text'])
  assert((content[0] as { text: string }).text.includes("a.jpg was attached here but isn't included"))
})
