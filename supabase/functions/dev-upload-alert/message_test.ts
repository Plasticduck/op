import { assert, assertEquals, assertStringIncludes } from 'jsr:@std/assert@1'
import { composeAlert, type NewFile } from './message.ts'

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
