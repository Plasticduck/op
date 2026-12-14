// deno test supabase/functions/poll-invoices-mailbox/utility_report_test.ts
// deno-lint-ignore-file no-explicit-any
import { assertEquals, assertRejects } from 'jsr:@std/assert@1'
import { fileUtilityReport, isUtilityReport, reportFiles } from './utility_report.ts'

Deno.test('only the report subject is sent to Utility Accruals', () => {
  for (const s of [
    'Report from MIGHTYWASH OPERATIONS, LLC',
    ' report from  MightyWash Operations, LLC ',
    'FW: Report from MIGHTYWASH OPERATIONS, LLC',
    'Re: Fwd: Report from MIGHTYWASH OPERATIONS, LLC',
  ]) assertEquals(isUtilityReport(s), true, s)
  for (const s of ['Invoice 1042 from MIGHTYWASH OPERATIONS, LLC', 'Report from Acme Supply', 'Your water bill', '', null]) assertEquals(isUtilityReport(s), false, String(s))
})

Deno.test('keeps report files, drops logos, and names a file that has no extension', () => {
  const files = reportFiles([
    { name: 'logo.png', contentType: 'image/png', contentBytes: 'AA==' },
    { name: 'Utilities.XLSX', contentType: 'application/octet-stream', contentBytes: 'AA==' },
    { name: 'October', contentType: 'application/pdf', contentBytes: 'AA==' },
  ])
  assertEquals(files.map((f) => f.name), ['Utilities.XLSX', 'October.pdf'])
  const twin = { name: 'Report.pdf', contentBytes: 'AA==' }
  assertEquals(reportFiles([twin, twin, twin]).map((f) => f.name), ['Report.pdf', '(2) Report.pdf', '(3) Report.pdf'])
})

function fake(opts: { failInsert?: boolean } = {}) {
  const rows: any[] = []
  const files = new Map<string, Uint8Array>()
  const svc = {
    from: () => ({
      select: () => ({ eq: () => ({ eq: (_c: string, id: string) => Promise.resolve({ data: rows.filter((r) => r.message_id === id).map((r) => ({ file_name: r.file_name ?? '' })), error: null }) }) }),
      insert: (r: any) => { if (opts.failInsert) return Promise.resolve({ error: { message: 'no' } }); rows.push(r); return Promise.resolve({ error: null }) },
    }),
    storage: { from: () => ({
      upload: (p: string, b: Uint8Array) => { files.set(p, b); return Promise.resolve({ error: null }) },
      remove: (ps: string[]) => { ps.forEach((p) => files.delete(p)); return Promise.resolve({ error: null }) },
    }) },
  }
  return { svc, rows, files }
}
const email = { messageId: '<1@x>', subject: 'Report from MIGHTYWASH OPERATIONS, LLC', receivedAt: '2026-12-14T12:00:00Z', from: { name: 'Pat', email: 'pat@example.com' } }
const csv = { name: 'Utilities (Nov).csv', contentType: 'text/csv', contentBytes: btoa('a,b') }

Deno.test('a report is kept once, even when the email is read twice', async () => {
  const f = fake()
  assertEquals(await fileUtilityReport(f.svc, 'acct', email, [csv]), ['Utilities (Nov).csv'])
  assertEquals(await fileUtilityReport(f.svc, 'acct', email, [csv]), [])
  assertEquals([f.rows.length, f.files.size, f.rows[0].file_size], [1, 1, 3])
  assertEquals(/^acct\/[0-9a-f-]+\/Utilities_Nov_\.csv$/.test(f.rows[0].file_path), true)
})

Deno.test('an email with no report file is still listed, and a failed save leaves nothing behind', async () => {
  const f = fake()
  assertEquals(await fileUtilityReport(f.svc, 'acct', email, []), [])
  assertEquals([f.rows.length, f.rows[0].file_path], [1, undefined])
  const bad = fake({ failInsert: true })
  await assertRejects(() => fileUtilityReport(bad.svc, 'acct', email, [csv]))
  assertEquals(bad.files.size, 0)
})
