import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import {
  ArrowUp,
  Car,
  Database,
  FileText,
  Gauge,
  History,
  Loader2,
  Paperclip,
  SquarePen,
  TrendingDown,
  TriangleAlert,
  Wrench,
} from 'lucide-react'
import {
  askAttachments,
  askHistory,
  askOperator,
  type AiAttachment,
  type AiConversation,
  type AiStoredMessage,
  type AskAction,
  type AskStep,
  type AskTurn,
} from '@/lib/queries/askOperator'
import { useLocations } from '@/lib/locations'
import { washWord, type WashPhase } from '@/features/ask/washWords'
import { ActivityTrail, type Activity } from '@/features/ask/ActivityTrail'
import { AnswerBody } from '@/features/ask/AnswerBody'
import { ChoicePicker } from '@/features/ask/ChoicePicker'
import { ReportCard } from '@/features/ask/ReportCard'
import { buildSiteMatcher } from '@/features/ask/siteLinks'
import { StarMark } from '@/features/ask/StarMark'
import { ConnectionsMenu } from '@/features/ask/ConnectionsMenu'
import { useTypewriter } from '@/features/ask/useTypewriter'
import { HistoryPanel } from '@/features/ask/HistoryPanel'
import { DraftChips, SentFiles, type DraftFile } from '@/features/ask/Attachments'
import { ACCEPT, MAX_ATTACHMENTS, prepareFile } from '@/features/ask/attachFiles'
import { useOnScreenKeyboard } from '@/lib/useOnScreenKeyboard'
import { cn } from '@/lib/utils'

type Msg = {
  role: 'user' | 'assistant'
  content: string
  activities?: Activity[]
  steps?: AskStep[]
  actions?: AskAction[]
  error?: boolean
  attachments?: AiAttachment[]
  // Photos sent from this page, shown from the device by path.
  previews?: Record<string, string>
}

const fromStored = (m: AiStoredMessage): Msg => ({
  role: m.role,
  content: m.content,
  steps: m.steps?.length ? m.steps : undefined,
  actions: m.actions?.length ? m.actions : undefined,
  error: m.error || undefined,
  attachments: m.attachments?.length ? m.attachments : undefined,
})

const SUGGESTIONS = [
  { icon: Car, q: 'Which site washed the most cars last month?' },
  { icon: Wrench, q: 'How many work orders are open, by site?' },
  { icon: Gauge, q: 'Which equipment is overdue for service?' },
  { icon: TrendingDown, q: 'Which site had the lowest churn percentage last month?' },
]

export default function AskOperatorPage() {
  const [messages, setMessages] = useState<Msg[]>([])
  const [input, setInput] = useState('')
  const [busy, setBusy] = useState(false)
  // Live state for the answer currently arriving.
  const [draft, setDraft] = useState('')
  const [activities, setActivities] = useState<Activity[]>([])
  const [phase, setPhase] = useState<WashPhase>('thinking')
  const [detail, setDetail] = useState('')
  const [tick, setTick] = useState(0)
  // Filename of a report being assembled right now, shown as a live chip.
  const [writingFile, setWritingFile] = useState<string | null>(null)
  // Held back until the reveal catches up, so the answer never snaps to full
  // length the moment the stream closes.
  const [pending, setPending] = useState<Msg | null>(null)

  // The saved conversation on screen (?c= in the address, so a reload or a link
  // reopens it). convoRef is the one already showing, so setting ?c after the
  // first answer doesn't reload it from the database mid-stream.
  const [params, setParams] = useSearchParams()
  const convoParam = params.get('c')
  const [conversationId, setConversationId] = useState<string | null>(null)
  const convoRef = useRef<string | null>(null)
  const [loadingConvo, setLoadingConvo] = useState(false)
  const [historyOpen, setHistoryOpen] = useState(false)
  const [historyKey, setHistoryKey] = useState(0)
  const [recent, setRecent] = useState<AiConversation[]>([])

  const typed = useTypewriter(draft)
  const scrollRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLTextAreaElement>(null)
  // Below lg the BottomNav covers the foot of the page, except while the phone
  // keyboard is up, when it hides and the composer drops down to the keyboard.
  const keyboardOpen = useOnScreenKeyboard()

  // Photos and documents for the next question. Each is got ready and uploaded as
  // soon as it's picked, so sending doesn't wait on it.
  const [drafts, setDrafts] = useState<DraftFile[]>([])
  const [dragging, setDragging] = useState(false)
  const fileRef = useRef<HTMLInputElement>(null)
  // Taken off while still being got ready: its upload is removed when it lands.
  const dropped = useRef(new Set<string>())
  // One at a time: a phone holding several full-size photos open at once can run
  // out of memory and reload the page.
  const queue = useRef<Promise<void>>(Promise.resolve())

  // Turn site names in answers into links that switch to that site's dashboard.
  const { locations, setActiveId } = useLocations()
  const navigate = useNavigate()
  const siteMatcher = useMemo(() => buildSiteMatcher(locations), [locations])
  const openSite = (id: string) => {
    setActiveId(id)
    navigate('/app/dashboard?view=site')
  }

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: 'smooth' })
  }, [messages, typed, activities, busy])

  // Open the conversation in the address (or a blank one when there is none).
  useEffect(() => {
    if (convoParam === convoRef.current) return
    convoRef.current = convoParam
    setConversationId(convoParam)
    setMessages([])
    if (!convoParam) return
    let live = true
    setLoadingConvo(true)
    askHistory.get(convoParam)
      .then(({ conversation, messages: stored }) => {
        if (!live) return
        if (!conversation) {
          // Deleted, or not theirs: start fresh.
          convoRef.current = null
          setConversationId(null)
          setParams({}, { replace: true })
          return
        }
        setMessages(stored.map(fromStored))
      })
      .catch(() => { if (live) setMessages([{ role: 'assistant', content: "Couldn't load that conversation.", error: true }]) })
      .finally(() => { if (live) setLoadingConvo(false) })
    return () => { live = false }
  }, [convoParam, setParams])

  // A few recent conversations to pick up from the empty screen.
  useEffect(() => {
    askHistory.list(3).then(setRecent).catch(() => setRecent([]))
  }, [historyKey])

  const newConversation = () => {
    convoRef.current = null
    setConversationId(null)
    setMessages([])
    setInput('')
    setParams({})
  }
  const openConversation = (id: string) => {
    if (id !== convoRef.current) setParams({ c: id })
  }

  // Rotate the car wash verb while it works.
  useEffect(() => {
    if (!busy) return
    const t = setInterval(() => setTick((n) => n + 1), 1600)
    return () => clearInterval(t)
  }, [busy])

  // Commit the finished answer once every word has been revealed.
  useEffect(() => {
    if (!pending || typed.length < draft.length) return
    setMessages((m) => [...m, pending])
    setPending(null)
    setDraft('')
    setActivities([])
    setDetail('')
    setWritingFile(null)
    setBusy(false)
  }, [pending, typed, draft])

  // Keep the composer sized to its contents.
  useEffect(() => {
    const el = inputRef.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = `${Math.min(el.scrollHeight, 160)}px`
  }, [input])

  // iOS slides the page up to show the composer where it sat when tapped, before
  // the nav hid and the composer dropped down to take its place. Slide the rest
  // of the way so the foot of the page meets the keyboard, and again whenever
  // the keyboard changes height (emoji, the suggestions bar).
  useEffect(() => {
    if (!keyboardOpen || document.activeElement !== inputRef.current) return
    const vv = window.visualViewport
    const pin = () => window.scrollTo(0, document.documentElement.scrollHeight)
    const frame = requestAnimationFrame(pin)
    vv?.addEventListener('resize', pin)
    return () => {
      cancelAnimationFrame(frame)
      vv?.removeEventListener('resize', pin)
    }
  }, [keyboardOpen])

  const addFiles = (picked: File[]) => {
    if (!picked.length) return
    const taking = picked.slice(0, Math.max(0, MAX_ATTACHMENTS - drafts.length))
    const fresh: DraftFile[] = taking.map((f) => ({ id: crypto.randomUUID(), name: f.name || 'file', status: 'working' }))
    const extra = picked.length - taking.length
    if (extra > 0) {
      fresh.push({
        id: crypto.randomUUID(), name: `${extra} more file${extra === 1 ? '' : 's'}`, status: 'error',
        error: `Up to ${MAX_ATTACHMENTS} files at a time`,
      })
    }
    setDrafts((d) => [...d, ...fresh])
    taking.forEach((file, i) => {
      const id = fresh[i].id
      queue.current = queue.current.then(async () => {
        if (dropped.current.has(id)) return
        try {
          const ready = await prepareFile(file)
          const att = await askAttachments.upload(ready.blob, ready.name, ready.kind, ready.type)
          if (dropped.current.has(id)) {
            void askAttachments.remove([att.path]).catch(() => {})
            return
          }
          const preview = ready.kind === 'image' ? URL.createObjectURL(ready.blob) : undefined
          setDrafts((d) => d.map((x) => (x.id === id ? { ...x, status: 'ready', kind: ready.kind, note: ready.note, preview, att } : x)))
        } catch (e) {
          const error = e instanceof Error ? e.message : "This file couldn't be added."
          setDrafts((d) => d.map((x) => (x.id === id ? { ...x, status: 'error', error } : x)))
        }
      })
    })
  }

  const removeDraft = (id: string) => {
    const d = drafts.find((x) => x.id === id)
    if (!d) return
    dropped.current.add(id)
    if (d.att) void askAttachments.remove([d.att.path]).catch(() => {})
    if (d.preview) URL.revokeObjectURL(d.preview)
    setDrafts((all) => all.filter((x) => x.id !== id))
  }

  const filesWorking = drafts.some((d) => d.status === 'working')
  const filesFailed = drafts.some((d) => d.status === 'error')
  const filesReady = drafts.filter((d) => d.status === 'ready' && d.att)

  const send = async (text: string) => {
    const question = text.trim()
    if ((!question && !filesReady.length) || busy || filesWorking || filesFailed) return
    setInput('')
    const attachments = filesReady.map((d) => d.att!)
    const previews = Object.fromEntries(filesReady.filter((d) => d.preview).map((d) => [d.att!.path, d.preview!]))
    setDrafts([])
    const history: AskTurn[] = messages
      .filter((m) => !m.error)
      .map((m) => ({ role: m.role, content: m.content, ...(m.attachments ? { attachments: m.attachments } : {}) }))
    setMessages((m) => [...m, {
      role: 'user', content: question,
      ...(attachments.length ? { attachments, previews } : {}),
    }])
    setBusy(true)
    setDraft('')
    setActivities([])
    setPhase('thinking')
    setDetail('')
    setWritingFile(null)

    // Events land faster than React state settles, so accumulate in plain
    // locals and mirror them into state for rendering.
    let answer = ''
    let acts: Activity[] = []
    let actId = 0
    let collectedSteps: AskStep[] = []
    const collectedActions: AskAction[] = []
    let settled = false

    const startAct = (label: string) => {
      acts = [
        ...acts.map((a) => (a.state === 'active' ? { ...a, state: 'done' as const } : a)),
        { id: actId++, label, state: 'active' as const },
      ]
      setActivities(acts)
    }
    const closeActs = (patch?: Partial<Activity>) => {
      acts = acts.map((a) => (a.state === 'active' ? { ...a, state: 'done' as const, ...patch } : a))
      setActivities(acts)
    }

    const finish = (content: string, error = false) => {
      settled = true
      closeActs()
      setPending({
        role: 'assistant',
        content,
        activities: acts.length ? acts : undefined,
        steps: collectedSteps.length ? collectedSteps : undefined,
        actions: collectedActions.length ? collectedActions : undefined,
        error,
      })
    }

    try {
      await askOperator.askStream(question, history, (ev) => {
        switch (ev.t) {
          case 'conversation':
            if (ev.id !== convoRef.current) {
              convoRef.current = ev.id
              setConversationId(ev.id)
              setParams({ c: ev.id }, { replace: true })
            }
            break
          case 'phase':
            if (ev.phase === 'tool') {
              setPhase('tool')
              setDetail(ev.detail ?? '')
              startAct(ev.detail ?? 'Working through your data')
            } else {
              setPhase('thinking')
              setDetail('')
              startAct(acts.length === 0 ? 'Working out what to look up' : 'Reading what came back')
            }
            break
          case 'delta':
            answer += ev.text
            setDraft(answer)
            setPhase('writing')
            setDetail('')
            break
          case 'preamble': {
            // That text was narration on the way to a tool, not the answer.
            // It belongs in the activity trail, not the answer body.
            const note = answer.trim()
            if (note) {
              closeActs()
              acts = [...acts, { id: actId++, label: note, state: 'done' as const }]
              setActivities(acts)
            }
            answer = ''
            setDraft('')
            break
          }
          case 'step':
            collectedSteps.push(ev.step)
            closeActs({ rows: ev.step.rowCount, error: ev.step.error })
            break
          case 'action':
            if (ev.kind === 'choices') {
              collectedActions.push({
                kind: 'choices',
                options: ev.payload.options ?? [],
                allow_custom: ev.payload.allow_custom !== false,
              })
            } else if (ev.kind === 'report' && ev.payload?.title) {
              collectedActions.push({ kind: 'report', spec: ev.payload })
              setWritingFile(ev.payload.title)
            }
            break
          case 'done': {
            if (ev.steps) collectedSteps = ev.steps
            // Prefer the text we already revealed: the server's assembled
            // answer is trimmed, and a shorter target would rewind the reveal.
            const full = answer.length ? answer : (ev.answer ?? '')
            setDraft(full)
            finish(full.trim() || 'I could not find an answer.')
            break
          }
          case 'error':
            finish(ev.message ?? 'Something went wrong answering that.', true)
            break
        }
      }, undefined, conversationId, attachments)
      setHistoryKey((k) => k + 1)
      // Stream ended without a terminal event (server restart, dropped
      // connection). Keep whatever text arrived rather than losing it.
      if (!settled) finish(answer.trim() || 'The answer was cut off. Try asking again.')
    } catch (e) {
      finish(e instanceof Error ? e.message : 'Something went wrong answering that.', true)
    }
  }

  const onSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    void send(input)
  }

  const empty = messages.length === 0 && !busy && !loadingConvo

  return (
    <div
      className={cn(
        'relative mx-auto flex h-full min-h-0 w-full max-w-3xl flex-col px-4 lg:px-8',
        keyboardOpen ? 'pb-2 lg:pb-4' : 'pb-[calc(4.5rem+env(safe-area-inset-bottom))] lg:pb-4',
      )}
      onDragOver={(e) => {
        if (!e.dataTransfer.types.includes('Files')) return
        e.preventDefault()
        setDragging(true)
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDragging(false)
      }}
      onDrop={(e) => {
        if (!e.dataTransfer.files.length) return
        e.preventDefault()
        setDragging(false)
        addFiles([...e.dataTransfer.files])
      }}
    >
      {dragging && (
        <div className="pointer-events-none absolute inset-2 z-20 grid place-items-center rounded-3xl border-2 border-dashed border-accent bg-accent-soft/80 text-[15px] font-medium text-accent">
          Drop photos or documents to attach them
        </div>
      )}
      <header className="flex items-center gap-2.5 py-4">
        <StarMark className="size-5 text-accent" />
        <h1 className="text-lg font-semibold tracking-tight text-ink">Operator AI</h1>
        <ConnectionsMenu />
        <div className="flex items-center gap-1">
          <button type="button" onClick={() => setHistoryOpen(true)} disabled={busy} title="Your conversations" aria-label="Your conversations"
            className="inline-flex h-9 items-center gap-1.5 rounded-full px-3 text-sm font-medium text-ink-muted transition hover:bg-card hover:text-ink disabled:opacity-40">
            <History className="size-4" /> <span className="hidden sm:inline">History</span>
          </button>
          <button type="button" onClick={newConversation} disabled={busy || (!conversationId && messages.length === 0)} title="New conversation" aria-label="New conversation"
            className="grid size-9 place-items-center rounded-full text-ink-muted transition hover:bg-card hover:text-ink disabled:opacity-40">
            <SquarePen className="size-4" />
          </button>
        </div>
      </header>
      <HistoryPanel open={historyOpen} onClose={() => setHistoryOpen(false)} currentId={conversationId}
        onOpen={openConversation} onNew={newConversation} refreshKey={historyKey} />

      {/* -mr-4 pr-4 pushes the scrollbar out into the page gutter so it stops
          crowding the text, while the content stays aligned with the header
          and composer. */}
      <div
        ref={scrollRef}
        className="scrollbar-slim -mr-4 flex min-h-0 flex-1 flex-col overflow-y-auto pb-6 pr-4 lg:-mr-6 lg:pr-6"
      >
        {loadingConvo ? (
          <div className="flex flex-1 items-center justify-center gap-2 text-sm text-ink-muted">
            <Loader2 className="size-4 animate-spin" /> Opening your conversation…
          </div>
        ) : empty ? (
          <div className="flex flex-1 flex-col items-center justify-center px-2 py-8 text-center">
            <StarMark active className="size-11 text-accent" />
            <h2 className="mt-5 text-2xl font-semibold tracking-tight text-ink">
              What can I tell you?
            </h2>
            <p className="mt-2 max-w-md text-[15px] leading-relaxed text-ink-muted">
              I read your live Operator data, and photos or documents you attach. Ask in plain
              English, and answers stay scoped to the sites you can see.
            </p>
            <div className="mt-7 grid w-full max-w-xl grid-cols-1 gap-2 sm:grid-cols-2">
              {SUGGESTIONS.map((s) => (
                <button
                  key={s.q}
                  type="button"
                  onClick={() => void send(s.q)}
                  className="group flex items-start gap-3 rounded-2xl border border-border bg-card p-3.5 text-left transition duration-200 hover:-translate-y-0.5 hover:border-accent/50 hover:shadow-lg hover:shadow-accent/5"
                >
                  <span className="grid size-8 shrink-0 place-items-center rounded-xl bg-accent-soft text-accent transition duration-200 group-hover:scale-110">
                    <s.icon className="size-4" />
                  </span>
                  <span className="pt-0.5 text-[13.5px] leading-snug text-ink">{s.q}</span>
                </button>
              ))}
            </div>
            {recent.length > 0 && (
              <div className="mt-7 w-full max-w-xl text-left">
                <h3 className="px-1 text-[11px] font-semibold uppercase tracking-wide text-ink-subtle">Pick up where you left off</h3>
                <ul className="mt-2 divide-y divide-border overflow-hidden rounded-2xl border border-border bg-card">
                  {recent.map((c) => (
                    <li key={c.id}>
                      <button type="button" onClick={() => openConversation(c.id)}
                        className="flex w-full items-center gap-3 px-3.5 py-2.5 text-left transition hover:bg-content">
                        <History className="size-4 shrink-0 text-ink-subtle" />
                        <span className="min-w-0 flex-1 truncate text-[13.5px] text-ink">{c.title}</span>
                        <span className="shrink-0 text-[11px] text-ink-subtle">{new Date(c.last_message_at).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}</span>
                      </button>
                    </li>
                  ))}
                </ul>
                <button type="button" onClick={() => setHistoryOpen(true)} className="mt-2 px-1 text-[12.5px] font-medium text-accent hover:underline">
                  See all conversations
                </button>
              </div>
            )}
          </div>
        ) : (
          <div className="space-y-7">
            {messages.map((m, i) => (
              <Turn
                key={i}
                msg={m}
                sites={siteMatcher}
                onSiteClick={openSite}
                // A picker is spent once anything follows it (the user's pick
                // appends a new turn) or a new answer is streaming in.
                answered={i < messages.length - 1 || busy}
                onPick={(t) => void send(t)}
              />
            ))}

            {busy && (
              <div className="ai-rise flex gap-3">
                <StarMark active className="mt-0.5 size-6 shrink-0 text-accent" />
                <div className="min-w-0 flex-1 space-y-3">
                  <ActivityTrail items={activities} />
                  {typed && (
                    <AnswerBody text={typed} caret sites={siteMatcher} onSiteClick={openSite} />
                  )}
                  {writingFile && <WritingFileChip name={writingFile} />}
                  <p className="flex items-center gap-1.5 text-[13px]">
                    <span className="ai-shimmer font-medium">{washWord(phase, tick)}</span>
                    {detail && <span className="text-ink-subtle">· {detail}</span>}
                  </p>
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      <form onSubmit={onSubmit} className="mt-auto">
        <div className="rounded-[28px] border border-border bg-card p-2 shadow-sm transition duration-200 focus-within:border-accent/60 focus-within:shadow-md">
          <DraftChips files={drafts} onRemove={removeDraft} />
          <div className="flex items-end gap-1.5">
            <button
              type="button"
              onClick={() => fileRef.current?.click()}
              disabled={drafts.length >= MAX_ATTACHMENTS}
              title="Attach photos or documents"
              aria-label="Attach photos or documents"
              className="mb-0.5 grid size-10 shrink-0 place-items-center rounded-full text-ink-muted transition hover:bg-content hover:text-ink disabled:opacity-40"
            >
              <Paperclip className="size-5" />
            </button>
            <input
              ref={fileRef}
              type="file"
              multiple
              accept={ACCEPT}
              className="hidden"
              onChange={(e) => {
                // Copied first: clearing the input (so the same file can be picked
                // again) empties its list.
                const picked = e.target.files ? [...e.target.files] : []
                e.target.value = ''
                addFiles(picked)
              }}
            />
            {/* border-0 + focus:ring-0 + px-0 undo @tailwindcss/forms, which runs
                in base strategy and otherwise draws a square 1px box with
                border-radius 0 inside this pill. */}
            <textarea
              ref={inputRef}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault()
                  void send(input)
                }
              }}
              onPaste={(e) => {
                const pasted = [...e.clipboardData.files]
                if (!pasted.length) return
                e.preventDefault()
                addFiles(pasted)
              }}
              rows={1}
              placeholder="Ask about cars washed, work orders, inventory, staff…"
              className="max-h-40 min-h-11 flex-1 resize-none border-0 bg-transparent px-0 py-2.5 text-[15px] leading-relaxed text-ink outline-none placeholder:text-ink-subtle focus:ring-0"
            />
            <button
              type="submit"
              disabled={busy || (!input.trim() && !filesReady.length) || filesWorking || filesFailed}
              title={filesFailed ? "Remove the files that couldn't be added" : filesWorking ? 'Getting your files ready' : undefined}
              className="mb-0.5 grid size-10 shrink-0 place-items-center rounded-full bg-accent text-white transition duration-200 hover:bg-accent-hover active:scale-95 disabled:opacity-40"
              aria-label={busy ? 'Working' : 'Send'}
            >
              {busy ? <StarMark active className="size-5" /> : <ArrowUp className="size-5" />}
            </button>
          </div>
        </div>
        <p className={cn('mt-2 px-1 text-center text-[11px] text-ink-subtle', keyboardOpen && 'hidden lg:block')}>
          Answers are AI-generated from your data and can occasionally be off. Double-check anything
          you act on.
        </p>
      </form>
    </div>
  )
}

// Live blob shown while the model assembles a report, before the download card
// takes over. Filename + extension, a spinner, and a status line.
function WritingFileChip({ name }: { name: string }) {
  return (
    <div className="ai-rise flex w-fit max-w-full items-center gap-3 rounded-2xl border border-accent/25 bg-accent-soft/50 p-2.5 pr-4">
      <span className="relative grid size-9 shrink-0 place-items-center rounded-xl bg-card text-accent">
        <FileText className="size-4.5" />
        <Loader2 className="absolute -bottom-1 -right-1 size-4 animate-spin rounded-full bg-card p-0.5 text-accent" />
      </span>
      <div className="min-w-0">
        <div className="truncate text-[13.5px] font-medium text-ink">
          {name}
          <span className="text-ink-subtle">.pdf</span>
        </div>
        <div className="text-[12px] text-ink-muted">Writing to file…</div>
      </div>
    </div>
  )
}

function Turn({
  msg,
  sites,
  onSiteClick,
  answered,
  onPick,
}: {
  msg: Msg
  sites: ReturnType<typeof buildSiteMatcher>
  onSiteClick: (id: string) => void
  answered: boolean
  onPick: (text: string) => void
}) {
  if (msg.role === 'user') {
    return (
      <div className="ai-rise flex flex-col items-end gap-2">
        {msg.attachments && <SentFiles files={msg.attachments} previews={msg.previews} />}
        {msg.content && (
          <div className="max-w-[85%] rounded-3xl rounded-br-lg bg-accent px-4 py-2.5 text-[15px] leading-relaxed text-white">
            {msg.content}
          </div>
        )}
      </div>
    )
  }

  return (
    <div className="ai-rise flex gap-3">
      <StarMark className={cn('mt-0.5 size-6 shrink-0', msg.error ? 'text-danger' : 'text-accent')} />
      <div className="min-w-0 flex-1 space-y-3">
        {msg.activities && msg.activities.length > 0 && <ActivityTrail items={msg.activities} />}
        {msg.error ? (
          <div className="rounded-2xl border border-danger/25 bg-danger-soft px-4 py-3 text-[14px] text-danger">
            <div className="mb-1 flex items-center gap-1.5 font-medium">
              <TriangleAlert className="size-4" /> Something went wrong
            </div>
            {msg.content}
          </div>
        ) : (
          <AnswerBody text={msg.content} sites={sites} onSiteClick={onSiteClick} />
        )}
        {msg.actions?.map((a, i) =>
          a.kind === 'choices' ? (
            <ChoicePicker
              key={i}
              options={a.options}
              allowCustom={a.allow_custom ?? true}
              answered={answered}
              onPick={onPick}
            />
          ) : (
            <ReportCard key={i} spec={a.spec} />
          ),
        )}
        {msg.steps && msg.steps.length > 0 && <QueryDetails steps={msg.steps} />}
      </div>
    </div>
  )
}

function QueryDetails({ steps }: { steps: AskStep[] }) {
  const [open, setOpen] = useState(false)
  const withSql = steps.filter((s) => s.sql)
  if (withSql.length === 0) return null

  return (
    <div>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="inline-flex items-center gap-1.5 rounded-full border border-border bg-card px-2.5 py-1 text-[11px] text-ink-subtle transition hover:border-accent/40 hover:text-ink-muted"
      >
        <Database className="size-3" />
        {open ? 'Hide' : 'Show'} {withSql.length} quer{withSql.length === 1 ? 'y' : 'ies'}
      </button>
      {open && (
        <div className="mt-2 space-y-2">
          {withSql.map((s, i) => (
            <div key={i} className="overflow-hidden rounded-xl border border-border bg-content">
              <pre className="overflow-x-auto whitespace-pre-wrap break-words px-3 py-2.5 font-mono text-[11.5px] leading-relaxed text-ink-muted">
                {s.sql}
              </pre>
              <p className="border-t border-border px-3 py-1.5 text-[11px] text-ink-subtle">
                {s.error ? `error: ${s.error}` : `${s.rowCount ?? 0} row(s)`}
              </p>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
