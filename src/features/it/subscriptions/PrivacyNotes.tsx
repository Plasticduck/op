import { ShieldCheck } from 'lucide-react'

// What Find in Gmail does with someone's mailbox and personal information, in plain words.
// It has to stay true to subs-gmail-scan, _shared/redact.ts and _shared/subs_extract.ts;
// the full account for IT and management is docs/subscriptions/SECURITY.md.
const SECTIONS: { title: string; points: string[] }[] = [
  {
    title: 'Your mailbox',
    points: [
      'You sign in with Google yourself and allow read-only access, each time you scan. Operator can never send, change or delete mail.',
      'That access is used for the one scan, then cancelled with Google. Operator keeps no password, token or way back into your mailbox.',
      'Only a Mighty Wash Google account can sign in to it.',
    ],
  },
  {
    title: 'What is read, and what is never opened',
    points: [
      'Only emails from the last 13 months whose subjects look like bills: receipts, invoices and renewal notices.',
      'Anything that looks personal or sensitive is left out by its sender and subject before it is opened: banks and cards, pay and HR, health and insurance, taxes and government, and sign-in or security codes. Mail from coworkers and personal email addresses is left out too.',
    ],
  },
  {
    title: 'The AI',
    points: [
      'Claude, the AI Operator already uses to read invoices, reads the newest few bills from each vendor to fill in the vendor, price and dates.',
      'Card numbers, Social Security numbers, bank routing and account numbers, passwords and codes are taken out before it reads anything.',
      'It can only fill in those fields. It has no tools, can\'t act on anything, ignores any instructions written in an email, and leaves personal documents blank.',
      'Under Anthropic\'s commercial terms, what Operator sends isn\'t used to train their AI.',
    ],
  },
  {
    title: 'What is kept, and who sees it',
    points: [
      'Only what was worked out: the vendor, cost, dates, the sender, the newest subject (numbers removed) and a link to the email in your Gmail. No email text, attachments or Google access are saved.',
      'Only you can see what your scan finds. Nothing is added to Subscriptions until you add it, and you can dismiss anything.',
    ],
  },
]

export function GmailPrivacy() {
  return (
    <section className="rounded-md border border-ok/30 bg-ok-soft/40 p-4" aria-labelledby="subs-gmail-privacy" data-testid="subs-gmail-privacy">
      <h3 id="subs-gmail-privacy" className="flex items-center gap-2 text-sm font-semibold text-ink">
        <ShieldCheck className="size-4 text-ok" /> How your information is protected
      </h3>
      <div className="mt-3 grid grid-cols-1 gap-x-8 gap-y-4 md:grid-cols-2">
        {SECTIONS.map((s) => (
          <div key={s.title}>
            <h4 className="text-xs font-semibold uppercase tracking-wide text-ink-muted">{s.title}</h4>
            <ul className="mt-1.5 flex flex-col gap-1.5 text-xs text-ink">
              {s.points.map((p) => (
                <li key={p} className="flex items-start gap-1.5"><span aria-hidden className="mt-1.5 size-1 shrink-0 rounded-full bg-ok" /> {p}</li>
              ))}
            </ul>
          </div>
        ))}
      </div>
    </section>
  )
}

export function ReceiptPrivacy() {
  return (
    <p className="flex items-start gap-1.5 text-xs text-ink-muted">
      <ShieldCheck className="mt-0.5 size-3.5 shrink-0 text-ok" />
      <span>
        Card numbers, Social Security numbers, bank numbers, passwords and codes in pasted text are taken out before Claude reads it,
        and the AI only fills in this form. The file is attached to the subscription when you save; nothing else is kept.
        Don't use this for pay stubs, medical bills or other personal documents.
      </span>
    </p>
  )
}
