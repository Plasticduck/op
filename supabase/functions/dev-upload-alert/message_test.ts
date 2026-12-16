import { assert, assertEquals, assertStringIncludes } from 'jsr:@std/assert@1'
import { composeAlert, composeDeleteAlert, type NewFile } from './message.ts'

const APP = 'https://operator.washlyfe.com'
const when = new Date('2026-12-16T21:05:00Z')
const file = (id: string, name: string, folderId: string | null, folder: string, size = 2048): NewFile => ({ id, name, size, folderId, folder })

Deno.test('one file: name, folder and who, no link in the text', () => {
  const a = composeAlert([file('f1', 'Site plan.pdf', 'd1', 'Development / Lubbock')], 'Kevan Jowers', when, APP)
  assertEquals(a.text, 'New file in Operator: "Site plan.pdf" was added to Development / Lubbock by Kevan Jowers.')
  assertEquals(a.subject, 'New file in Development: Site plan.pdf')
  assert(!/https?:\/\//.test(a.text))
  assertStringIncludes(a.html, `${APP}/app/development?folder=d1&amp;file=f1`)
  assertStringIncludes(a.html, 'Dec 16, 2026, 3:05 PM CST')
})

Deno.test('a file at the top level links without a folder', () => {
  const a = composeAlert([file('f1', 'Budget.xlsx', null, 'Development')], 'Kevan Jowers', when, APP)
  assertEquals(a.text, 'New file in Operator: "Budget.xlsx" was added to Development by Kevan Jowers.')
  assertStringIncludes(a.html, `${APP}/app/development?file=f1`)
})

Deno.test('several files in one folder are listed', () => {
  const a = composeAlert(
    [file('a', 'A.pdf', 'd1', 'Development / Lubbock'), file('b', 'B.docx', 'd1', 'Development / Lubbock')],
    'Kevan Jowers',
    when,
    APP,
  )
  assertEquals(a.text, '2 new files in Operator, added to Development / Lubbock by Kevan Jowers: A.pdf, B.docx.')
  assertEquals(a.subject, '2 new files in Development')
})

Deno.test('a big folder upload stays within two texts and says how many more', () => {
  const many = Array.from({ length: 60 }, (_, i) => file(`f${i}`, `Photo ${i + 1} from the site walk.jpg`, 'd1', 'Development / Lubbock / Photos'))
  const a = composeAlert(many, 'Kevan Jowers', when, APP)
  assert(a.text.length <= 300, `too long: ${a.text.length}`)
  assertStringIncludes(a.text, '60 new files')
  assert(/and \d+ more\.$/.test(a.text))
})

Deno.test('files across folders count per folder', () => {
  const a = composeAlert(
    [file('a', 'A.pdf', 'd1', 'Development / Lubbock'), file('b', 'B.pdf', 'd2', 'Development / Amarillo'), file('c', 'C.pdf', 'd2', 'Development / Amarillo')],
    'Kevan Jowers',
    when,
    APP,
  )
  assertEquals(a.text, '3 new files in Operator, added by Kevan Jowers to Development / Lubbock (1), Development / Amarillo (2).')
})

Deno.test('names are escaped in the email', () => {
  const a = composeAlert([file('f1', '<b>x</b>.txt', null, 'Development')], 'Kevan & Co', when, APP)
  assertStringIncludes(a.html, '&lt;b&gt;x&lt;/b&gt;.txt')
  assertStringIncludes(a.html, 'Kevan &amp; Co')
})

Deno.test('a deleted file: name, where it was, who, and that it can come back', () => {
  const a = composeDeleteAlert([{ kind: 'file', name: 'Plan.docx', from: 'Development / Lubbock' }], 'Kevan Jowers', when, APP)
  assertEquals(a.text, 'File deleted in Operator: "Plan.docx" was removed from Development / Lubbock by Kevan Jowers. It can be restored from the trash.')
  assertEquals(a.subject, 'File deleted in Development: Plan.docx')
  assert(!/https?:\/\//.test(a.text))
  assertStringIncludes(a.html, `${APP}/app/development?view=trash`)
})

Deno.test('a deleted folder says how many files went with it', () => {
  const a = composeDeleteAlert([{ kind: 'folder', name: 'Permits', from: 'Development / Lubbock', filesInside: 12 }], 'Kevan Jowers', when, APP)
  assertEquals(a.text, 'Folder deleted in Operator: "Permits" (12 files) was removed from Development / Lubbock by Kevan Jowers. It can be restored from the trash.')
  assertEquals(a.subject, 'Folder deleted in Development: Permits')
})

Deno.test('several deleted together are one alert, within two texts', () => {
  const items = [
    { kind: 'file' as const, name: 'A.pdf', from: 'Development / Lubbock' },
    { kind: 'folder' as const, name: 'Old drafts', from: 'Development / Lubbock', filesInside: 3 },
  ]
  const a = composeDeleteAlert(items, 'Kevan Jowers', when, APP)
  assertEquals(a.text, '2 items deleted in Operator, removed from Development / Lubbock by Kevan Jowers: "A.pdf", folder "Old drafts" (3 files). They can be restored from the trash.')
  const many = Array.from({ length: 40 }, (_, i) => ({ kind: 'file' as const, name: `Site photo number ${i + 1}.jpg`, from: 'Development / Lubbock / Photos' }))
  const b = composeDeleteAlert(many, 'Kevan Jowers', when, APP)
  assert(b.text.length <= 300, `too long: ${b.text.length}`)
  assert(b.text.endsWith('They can be restored from the trash.'))
  assertStringIncludes(b.text, 'more.')
})
