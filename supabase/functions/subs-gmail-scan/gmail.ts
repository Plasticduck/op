// Pure helpers for subs-gmail-scan: the search, who sent what, grouping senders, reading a
// message's text and finding its PDF. No network here, so it's all tested in gmail_test.ts.

import { redactSensitive } from '../_shared/redact.ts'

// Receipts, invoices and renewal notices from about the last 13 months. Chats, social and
// promotions are left out: vendors' marketing isn't a bill. "Statement" is left out of the
// subjects on purpose: it's mostly bank, card and pay statements.
export const SEARCH_QUERY = 'newer_than:400d -in:chats -category:social -category:promotions ' +
  '{subject:receipt subject:invoice subject:renewal subject:renew subject:renews subject:subscription subject:billing ' +
  'subject:payment subject:"your order" subject:"order confirmation" subject:charged subject:expire subject:expires ' +
  'subject:expiring subject:"auto-renew" subject:license subject:plan subject:trial}'

export const MAX_MESSAGES = 400
export const MAX_GROUPS = 40
export const MESSAGES_PER_GROUP = 3
export const MAX_BODY_CHARS = 5000
export const MAX_PDF_BYTES = 4 * 1024 * 1024

// ------------------------------------------------------------------ senders
export type From = { name: string; address: string }

export function parseFrom(header: string): From {
  const h = (header ?? '').trim()
  const angle = h.match(/^(.*?)<\s*([^<>\s]+@[^<>\s]+)\s*>\s*$/)
  if (angle) {
    const name = angle[1].trim().replace(/^"(.*)"$/, '$1').replace(/\\"/g, '"').trim()
    return { name, address: angle[2].toLowerCase() }
  }
  const bare = h.match(/([^\s<>"]+@[^\s<>"]+)/)
  if (bare) {
    const paren = h.match(/\(([^)]*)\)/)
    return { name: paren ? paren[1].trim() : '', address: bare[1].toLowerCase() }
  }
  return { name: h.replace(/^"(.*)"$/, '$1').trim(), address: '' }
}

export const domainOfAddress = (address: string) => (address.split('@')[1] ?? '').toLowerCase().replace(/\.$/, '')

// Second-level labels that come before a 2-letter country code (example.co.uk).
const CC_SECOND = new Set(['co', 'com', 'org', 'net', 'gov', 'ac', 'edu', 'ltd', 'plc', 'me', 'or', 'ne', 'go'])

// The domain a company registered: mail.billing.spot.ai -> spot.ai, notices.acme.co.uk -> acme.co.uk.
export function registrableDomain(domain: string): string {
  const labels = domain.toLowerCase().replace(/\.$/, '').split('.').filter(Boolean)
  if (labels.length <= 2) return labels.join('.')
  const tld = labels[labels.length - 1]
  const second = labels[labels.length - 2]
  const keep = tld.length === 2 && CC_SECOND.has(second) ? 3 : 2
  return labels.slice(-keep).join('.')
}

// Billing platforms that send for many different sellers: their mail is grouped by the
// seller's name, not by the platform's domain.
export const PLATFORM_DOMAINS = new Set([
  'stripe.com', 'intuit.com', 'quickbooks.com', 'bill.com', 'paypal.com', 'squareup.com', 'square.com', 'invoice2go.com',
  'freshbooks.com', 'chargebee.com', 'recurly.com', 'paddle.com', 'paddle.net', 'fastspring.com', 'zoho.com', 'xero.com',
])
const PLATFORM_NAMES = /^(stripe|quickbooks|intuit|intuit quickbooks|quickbooks online|bill com|bill|paypal|square|squareup|invoice2go|freshbooks|chargebee|recurly|paddle|fastspring|zoho|zoho invoice|zoho billing|zoho subscriptions|xero|billing|receipts|invoices|notifications|no reply|noreply)$/

export function normalizeName(name: string): string {
  return name.toLowerCase()
    .replace(/\s+(via|through|on behalf of)\s+.*$/, '')
    .replace(/[^a-z0-9& ]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 60)
}

// "Invoice 1042 from Acme Fiber" / "Payment receipt from Acme Fiber, Inc." -> acme fiber inc
export function sellerFromSubject(subject: string): string {
  const m = (subject ?? '').match(/\bfrom\s+(.+?)(?:\s+[-–|(:]|[|(:]|\s+for\s+|\s+due\s+|$)/i)
  return m ? normalizeName(m[1]) : ''
}

// Which group a message belongs to: its sender's registered domain, or for a billing
// platform, the platform plus the seller's name (from the display name, else the subject).
export function groupKey(from: From, subject: string): string {
  const reg = registrableDomain(domainOfAddress(from.address))
  if (!reg) return ''
  if (!PLATFORM_DOMAINS.has(reg)) return reg
  let seller = normalizeName(from.name)
  if (!seller || PLATFORM_NAMES.test(seller)) seller = sellerFromSubject(subject)
  if (!seller || PLATFORM_NAMES.test(seller)) seller = 'unknown'
  return `${reg}:${seller}`
}

export const PERSONAL_DOMAINS = new Set([
  'gmail.com', 'googlemail.com', 'yahoo.com', 'outlook.com', 'hotmail.com', 'live.com', 'msn.com', 'icloud.com', 'me.com',
  'mac.com', 'aol.com', 'proton.me', 'protonmail.com', 'gmx.com', 'ymail.com',
])

// The company's own domains: mail from colleagues is never a vendor's bill.
export function ownDomains(googleEmail: string): Set<string> {
  const own = new Set(['washlyfe.com', 'mighty-wash.com'])
  const d = registrableDomain(domainOfAddress(googleEmail ?? ''))
  if (d && !PERSONAL_DOMAINS.has(d)) own.add(d)
  return own
}

// Left out: no address, the company's own mail, people's personal mail, and vendors that
// are already in Subscriptions (their vendor_domain).
export function skipSender(address: string, own: Set<string>, known: Set<string>): boolean {
  const domain = domainOfAddress(address)
  if (!domain) return true
  const reg = registrableDomain(domain)
  if (own.has(reg) || PERSONAL_DOMAINS.has(reg)) return true
  if (PLATFORM_DOMAINS.has(reg)) return false
  return known.has(domain) || known.has(reg)
}

// ------------------------------------------------------------------ never opened
// Sensitive personal mail is left out by its sender and subject alone, before any message is
// opened, so its contents never reach the AI or the database: banks and card issuers, pay and
// HR, health and insurance, taxes and government, and sign-in or security codes. None of it
// is a vendor's bill for IT.
export const SENSITIVE_DOMAINS = new Set([
  // banks, cards, investments
  'chase.com', 'jpmorgan.com', 'bankofamerica.com', 'bofa.com', 'wellsfargo.com', 'capitalone.com', 'citi.com', 'citibank.com',
  'americanexpress.com', 'aexp.com', 'discover.com', 'usbank.com', 'pnc.com', 'truist.com', 'ally.com', 'schwab.com',
  'fidelity.com', 'vanguard.com', 'synchrony.com', 'synchronybank.com', 'barclaycardus.com', 'barclays.com', 'navyfederal.org',
  'usaa.com', 'tdbank.com', 'regions.com', 'frostbank.com', 'firstfinancial.com', 'americannational.com', 'prosperitybankusa.com',
  'robinhood.com', 'coinbase.com', 'etrade.com', 'morganstanley.com', 'edwardjones.com', 'venmo.com', 'zellepay.com', 'cash.app',
  'experian.com', 'equifax.com', 'transunion.com', 'creditkarma.com',
  // pay and HR
  'isolved.com', 'isolvedhcm.com', 'myisolved.com', 'adp.com', 'paychex.com', 'gusto.com', 'paylocity.com', 'paycom.com',
  'paycor.com', 'rippling.com', 'workday.com', 'myworkday.com', 'trinet.com', 'justworks.com', 'ultipro.com', 'ukg.com',
  'principal.com', 'empower.com', 'empower-retirement.com', 'guideline.com',
  // health and insurance
  'bcbs.com', 'bcbstx.com', 'bcbsok.com', 'bcbsnm.com', 'hcsc.com', 'uhc.com', 'unitedhealthcare.com', 'optum.com', 'aetna.com',
  'cigna.com', 'humana.com', 'anthem.com', 'kp.org', 'cvs.com', 'cvshealth.com', 'walgreens.com', 'goodrx.com', 'mychart.com',
  'mychart.org', 'labcorp.com', 'questdiagnostics.com', 'healthequity.com', 'hsabank.com', 'deltadental.com', 'vsp.com',
  'metlife.com', 'aflac.com', 'guardianlife.com', 'lincolnfinancial.com',
  // taxes
  'turbotax.com', 'hrblock.com', 'taxact.com',
])

const SENSITIVE_SUBJECT = new RegExp('\\b(' + [
  'pay ?stubs?', 'pay ?statements?', 'pay ?checks?', 'earnings statement', 'direct deposit', 'w-?2', 'w-?4', '1099s?',
  'tax (?:return|form|document|refund)s?', 'irs', 'medical', 'prescriptions?', 'pharmacy', 'patients?', 'diagnos\\w*',
  'lab results?', 'health (?:plan|insurance|savings|benefits?)', 'dental', 'vision plan', 'benefits? enrollment',
  'open enrollment', '401 ?\\(?k\\)?', 'bank statement', 'account statement', '(?:credit )?card statement', 'loans?',
  'mortgage', 'credit score', 'credit report', 'passwords?', 'passcode', 'verification code', 'security code',
  'one-time code', 'sign-?in (?:code|attempt|alert)', 'security alert', 'verify your (?:identity|email|account)',
  'ssn', 'social security',
].join('|') + ')\\b', 'i')

export function looksSensitive(m: { from: From; subject: string }): boolean {
  const domain = domainOfAddress(m.from.address)
  if (/\.(gov|mil)$/.test(domain)) return true
  if (SENSITIVE_DOMAINS.has(registrableDomain(domain))) return true
  return SENSITIVE_SUBJECT.test(m.subject ?? '')
}

// ------------------------------------------------------------------ grouping
export type Meta = { id: string; from: From; subject: string; date: number }
export type Group = { key: string; name: string; address: string; messages: Meta[] }

// Messages by sender group, newest first in each.
export function buildGroups(metas: Meta[], own: Set<string>, known: Set<string>): Group[] {
  const known2 = new Set([...known].map((d) => d.toLowerCase()).flatMap((d) => [d, registrableDomain(d)]))
  const by = new Map<string, Group>()
  for (const m of metas) {
    if (skipSender(m.from.address, own, known2)) continue
    const key = groupKey(m.from, m.subject)
    if (!key) continue
    let g = by.get(key)
    if (!g) {
      g = { key, name: m.from.name, address: m.from.address, messages: [] }
      by.set(key, g)
    }
    g.messages.push(m)
  }
  for (const g of by.values()) {
    g.messages.sort((a, b) => b.date - a.date)
    // The newest message's sender is the one shown.
    g.name = g.messages[0].from.name
    g.address = g.messages[0].from.address
  }
  return [...by.values()]
}

// The senders worth reading first: most messages (a bill every month), then most recent.
export function chooseGroups(groups: Group[], cap = MAX_GROUPS): Group[] {
  return [...groups]
    .sort((a, b) => b.messages.length - a.messages.length || b.messages[0].date - a.messages[0].date)
    .slice(0, cap)
}

// ------------------------------------------------------------------ message bodies
export type Part = {
  mimeType?: string
  filename?: string
  headers?: { name: string; value: string }[]
  body?: { data?: string; attachmentId?: string; size?: number }
  parts?: Part[]
}

export function b64urlToB64(data: string): string {
  const s = data.replace(/-/g, '+').replace(/_/g, '/').replace(/\s+/g, '')
  return s + '='.repeat((4 - (s.length % 4)) % 4)
}

export function decodeB64Url(data: string): string {
  const bin = atob(b64urlToB64(data))
  const bytes = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i)
  return new TextDecoder('utf-8', { fatal: false }).decode(bytes)
}

const ENTITIES: Record<string, string> = { nbsp: ' ', amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", '#39': "'", copy: '(c)', reg: '(R)', trade: '(TM)', mdash: '-', ndash: '-', hellip: '...', rsquo: "'", lsquo: "'", rdquo: '"', ldquo: '"' }

export function htmlToText(html: string): string {
  return html
    .replace(/<(head|style|script|title)[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|tr|li|h[1-6]|table|section)>/gi, '\n')
    .replace(/<\/(td|th)>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
    .replace(/&([a-z]+|#39);/gi, (m, e) => ENTITIES[e.toLowerCase()] ?? m)
    .replace(/[ \t\r\f\v ]+/g, ' ')
    .replace(/ *\n */g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

const isAttachment = (p: Part) => !!p.filename && p.filename.length > 0

function walk(p: Part | undefined, visit: (p: Part) => void) {
  if (!p) return
  visit(p)
  for (const c of p.parts ?? []) walk(c, visit)
}

// The message's text: its plain-text part when it has a real one, else its HTML as text.
export function bodyText(payload: Part | undefined, max = MAX_BODY_CHARS): string {
  let plain = ''
  let html = ''
  walk(payload, (p) => {
    if (isAttachment(p) || !p.body?.data) return
    const type = (p.mimeType ?? '').toLowerCase()
    if (type === 'text/plain' && !plain) plain = decodeB64Url(p.body.data)
    else if (type === 'text/html' && !html) html = decodeB64Url(p.body.data)
  })
  const plainText = plain.replace(/\r/g, '').replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim()
  const text = plainText.length >= 40 ? plainText : (html ? htmlToText(html) : plainText)
  return text.slice(0, max)
}

export type PdfRef = { attachmentId: string; size: number; filename: string }

// The first PDF attached to the message, if any.
export function firstPdf(payload: Part | undefined): PdfRef | null {
  let found: PdfRef | null = null
  walk(payload, (p) => {
    if (found || !p.body?.attachmentId) return
    const type = (p.mimeType ?? '').toLowerCase()
    const name = p.filename ?? ''
    if (type === 'application/pdf' || (/\.pdf$/i.test(name) && (type === 'application/octet-stream' || type === ''))) {
      found = { attachmentId: p.body.attachmentId, size: p.body.size ?? 0, filename: name }
    }
  })
  return found
}

export const header = (headers: { name: string; value: string }[] | undefined, name: string) =>
  headers?.find((h) => h.name.toLowerCase() === name.toLowerCase())?.value ?? ''

// ------------------------------------------------------------------ what goes to the model
const attr = (s: string) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/\s+/g, ' ').slice(0, 300)

// Card numbers, SSNs, bank numbers and codes are taken out before the AI reads it.
export function emailBlock(m: { from: From; subject: string; date: string }, body: string): string {
  const from = m.from.name ? `${m.from.name} <${m.from.address}>` : m.from.address
  // The body can't close the wrapper early.
  const safe = redactSensitive(body).replace(/<\/?email\b[^>]*>/gi, ' ')
  return `<email from="${attr(from)}" date="${attr(m.date)}" subject="${attr(redactSensitive(m.subject))}">\n${safe}\n</email>`
}

export function dateIn(ms: number, timeZone: string): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone }).format(new Date(ms))
}
