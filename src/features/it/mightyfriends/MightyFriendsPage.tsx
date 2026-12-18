import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import { Link } from 'react-router-dom'
import { CheckCircle2, Clapperboard, Clock, Film, Flag, Gamepad2, Loader2, Play, RotateCcw, Sparkles } from 'lucide-react'
import { cn } from '@/lib/utils'
import { shortDate } from '@/lib/format'
import { pageForPath, usePageVisible } from '@/components/layout/Sidebar'
import { mightyFriends, type Episode } from '@/lib/queries/mightyFriends'
import './mightyFriends.css'

// Mighty Friends (IT, Mighty Wash only): the hub for the Mighty Wash cartoon (Kevan,
// 2026-12-16). A banner, a "Now showing" screen with the latest episode, its scenes to jump
// to, the episode guide, and a way into the Super Mighty Maxx game. Episodes and their files
// come from mf_episodes and the mighty-friends bucket (migration 0298). Where each person got
// to in an episode is remembered on their device, so they can pick up where they left off.

const WATCH_KEY = 'operator.mightyFriends.watch'
type Watch = Record<string, { t: number; done?: boolean }>

function readWatch(): Watch {
  try {
    return JSON.parse(localStorage.getItem(WATCH_KEY) ?? '{}') as Watch
  } catch {
    return {}
  }
}

function clock(seconds: number | null | undefined): string {
  const s = Math.max(0, Math.round(seconds ?? 0))
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}

const epCode = (n: number) => `EP ${String(n).padStart(2, '0')}`

// Bubbles for the banner: where each starts, its size, and how it drifts.
const BUBBLES: { left: string; size: number; dur: number; delay: number; sway: number; rest: string }[] = [
  { left: '4%', size: 34, dur: 13, delay: 0, sway: 16, rest: '70%' },
  { left: '14%', size: 18, dur: 10, delay: 3, sway: -12, rest: '30%' },
  { left: '27%', size: 52, dur: 17, delay: 6, sway: 22, rest: '55%' },
  { left: '41%', size: 24, dur: 12, delay: 1.5, sway: -18, rest: '20%' },
  { left: '56%', size: 40, dur: 15, delay: 8, sway: 14, rest: '80%' },
  { left: '66%', size: 16, dur: 9, delay: 4.5, sway: -10, rest: '12%' },
  { left: '77%', size: 60, dur: 19, delay: 2, sway: 26, rest: '40%' },
  { left: '88%', size: 26, dur: 11, delay: 7, sway: -16, rest: '65%' },
  { left: '95%', size: 20, dur: 14, delay: 10, sway: 12, rest: '25%' },
]

export default function MightyFriendsPage() {
  const [episodes, setEpisodes] = useState<Episode[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [links, setLinks] = useState<Record<string, string>>({})
  const [currentId, setCurrentId] = useState<string | null>(null)
  const [watch, setWatch] = useState<Watch>(readWatch)
  const [started, setStarted] = useState(false)
  const video = useRef<HTMLVideoElement>(null)
  const theater = useRef<HTMLElement>(null)
  const lastSaved = useRef(0)
  const visible = usePageVisible()
  const gamePage = pageForPath('/app/super-mighty-maxx')
  const canPlayGame = !!gamePage && visible(gamePage)
  const cartPage = pageForPath('/app/mighty-kart')
  const canPlayCart = !!cartPage && visible(cartPage)

  useEffect(() => {
    let live = true
    void (async () => {
      const { data, error } = await mightyFriends.episodes()
      if (!live) return
      setEpisodes(data)
      setError(error)
      const paths = data.flatMap((e) => [e.video_path, e.poster_path ?? '', e.hero_path ?? '', ...e.scenes.map((s) => s.path)])
      const signed = await mightyFriends.links(paths)
      if (live) setLinks(signed)
    })()
    return () => {
      live = false
    }
  }, [])

  const current = useMemo(() => episodes?.find((e) => e.id === currentId) ?? episodes?.[0] ?? null, [episodes, currentId])
  const latest = episodes?.[0] ?? null
  const videoUrl = current ? links[current.video_path] : undefined
  const posterUrl = current?.poster_path ? links[current.poster_path] : undefined
  const saved = current ? watch[current.id] : undefined
  const resumeAt = saved && !saved.done && saved.t > 10 && (!current?.duration_seconds || saved.t < current.duration_seconds - 10) ? saved.t : null

  const remember = (id: string, entry: { t: number; done?: boolean }) => {
    setWatch((w) => {
      const next = { ...w, [id]: entry }
      try {
        localStorage.setItem(WATCH_KEY, JSON.stringify(next))
      } catch {
        /* private mode: just don't remember */
      }
      return next
    })
  }

  // Plays the episode on screen from a moment (or where it is), bringing the screen into view.
  const playAt = (t?: number) => {
    const v = video.current
    theater.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
    if (!v) return
    const go = () => {
      if (t !== undefined) v.currentTime = t
      void v.play().catch(() => {})
    }
    if (t !== undefined && v.readyState < 1) v.addEventListener('loadedmetadata', go, { once: true })
    else go()
    setStarted(true)
  }

  const choose = (e: Episode) => {
    if (e.id !== current?.id) {
      setCurrentId(e.id)
      setStarted(false)
    }
    theater.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }

  if (error)
    return (
      <div className="mx-auto max-w-6xl">
        <p className="rounded-md bg-danger-soft px-4 py-3 text-sm text-danger">{error}</p>
      </div>
    )

  return (
    <div className="mx-auto flex max-w-6xl flex-col gap-8 pb-8">
      {/* ------------------------------------------------------------ banner */}
      <section className="relative isolate overflow-hidden rounded-2xl bg-shell text-ink-invert shadow-xl">
        {latest?.poster_path && links[latest.poster_path] && (
          <img src={links[latest.poster_path]} alt="" className="absolute inset-0 -z-10 size-full scale-105 object-cover opacity-45 blur-[2px]" />
        )}
        <div className="absolute inset-0 -z-10 bg-gradient-to-r from-shell via-shell/85 to-shell/20" />
        {BUBBLES.map((b, i) => (
          <span
            key={i}
            aria-hidden
            className="mf-bubble"
            style={
              {
                left: b.left,
                width: b.size,
                height: b.size,
                '--mf-dur': `${b.dur}s`,
                '--mf-delay': `-${b.delay}s`,
                '--mf-sway': `${b.sway}px`,
                '--mf-rest': b.rest,
              } as CSSProperties
            }
          />
        ))}
        <div className="relative grid items-center gap-8 px-6 py-10 sm:px-10 lg:grid-cols-[1.15fr_1fr] lg:py-14">
          <div>
            <p className="flex items-center gap-2 text-xs font-bold uppercase tracking-[0.35em] text-sky-300">
              <Sparkles className="size-4" /> Mighty Wash presents
            </p>
            <h1 className="mf-title mt-4 text-6xl sm:text-7xl lg:text-8xl">
              <span className="mf-title-mighty">Mighty</span>
              <br />
              Friends
            </h1>
            <p className="mt-5 max-w-md text-base text-ink-invert/85 sm:text-lg">
              The Mighty Wash cartoon. Maxx and his friends, one episode at a time. Grab some popcorn.
            </p>
            <div className="mt-7 flex flex-wrap gap-3">
              <button
                type="button"
                onClick={() => {
                  if (!latest) return
                  // Another episode on screen: bring the newest up (its own play button starts it).
                  if (latest.id !== current?.id) choose(latest)
                  else playAt(resumeAt ?? undefined)
                }}
                disabled={!latest || !links[latest.video_path]}
                className="inline-flex h-11 items-center gap-2 rounded-full bg-red-600 px-6 text-sm font-bold text-white shadow-lg shadow-red-900/40 transition hover:bg-red-500 disabled:opacity-50"
              >
                <Play className="size-4 fill-current" /> {latest ? `Watch episode ${latest.number}` : 'Watch'}
              </button>
              <a
                href="#episode-guide"
                className="inline-flex h-11 items-center gap-2 rounded-full border border-white/25 bg-white/10 px-6 text-sm font-semibold text-white backdrop-blur transition hover:bg-white/20"
              >
                <Film className="size-4" /> Episode guide
              </a>
            </div>
          </div>
          <div className="relative mx-auto w-full max-w-xs sm:max-w-sm">
            <div className="aspect-square overflow-hidden rounded-full bg-sky-950 shadow-2xl ring-8 ring-white/10">
              {latest?.hero_path && links[latest.hero_path] ? (
                <img src={links[latest.hero_path]} alt="Mighty Maxx" className="size-full object-cover object-[45%_center]" />
              ) : (
                <div className="grid size-full place-items-center">
                  <Clapperboard className="size-16 text-white/40" />
                </div>
              )}
            </div>
            {latest && (
              <span className="mf-sticker absolute -right-1 top-4 rounded-full px-4 py-2 text-sm sm:-right-3">
                {latest.is_test ? 'Test episode!' : 'New episode!'}
              </span>
            )}
          </div>
        </div>
      </section>

      {/* ------------------------------------------------------------ now showing */}
      {episodes === null ? (
        <p className="flex items-center gap-2 text-sm text-ink-muted">
          <Loader2 className="size-4 animate-spin" /> Loading episodes…
        </p>
      ) : !current ? (
        <div className="rounded-2xl border-2 border-dashed border-border bg-card px-6 py-12 text-center">
          <Clapperboard className="mx-auto size-10 text-ink-subtle" />
          <p className="mt-3 font-semibold text-ink">Episodes are on the way</p>
          <p className="mt-1 text-sm text-ink-muted">When the first one is ready, it plays right here.</p>
        </div>
      ) : (
        <section ref={theater} id="now-showing" className="scroll-mt-4 overflow-hidden rounded-2xl bg-shell text-ink-invert shadow-xl">
          <div className="mf-bulbs mx-4 mt-3" aria-hidden />
          <div className="flex flex-wrap items-center justify-between gap-2 px-5 pb-3 pt-2 sm:px-8">
            <span className="text-xs font-black uppercase tracking-[0.35em] text-amber-300">Now showing</span>
            <span className="flex items-center gap-1.5 text-xs text-ink-invert/70">
              <Clock className="size-3.5" /> {clock(current.duration_seconds)}
            </span>
          </div>
          <div className="relative mx-3 aspect-video overflow-hidden rounded-xl bg-black ring-1 ring-white/10 sm:mx-6">
            {videoUrl ? (
              <video
                key={current.id}
                ref={video}
                src={videoUrl}
                poster={posterUrl}
                controls={started}
                playsInline
                preload="metadata"
                className="size-full"
                onPlay={() => setStarted(true)}
                onTimeUpdate={(e) => {
                  const t = e.currentTarget.currentTime
                  if (Math.abs(t - lastSaved.current) >= 3) {
                    lastSaved.current = t
                    remember(current.id, { t })
                  }
                }}
                onPause={(e) => remember(current.id, { t: e.currentTarget.currentTime })}
                onEnded={() => remember(current.id, { t: 0, done: true })}
              />
            ) : (
              posterUrl && <img src={posterUrl} alt="" className="size-full object-cover opacity-60" />
            )}
            {!started && (
              <div className="absolute inset-0 grid place-items-center bg-gradient-to-t from-black/70 via-black/20 to-black/10">
                {videoUrl ? (
                  <div className="flex flex-col items-center gap-3">
                    <button
                      type="button"
                      onClick={() => playAt(resumeAt ?? undefined)}
                      aria-label={resumeAt ? `Resume at ${clock(resumeAt)}` : `Play episode ${current.number}`}
                      className="grid size-20 place-items-center rounded-full bg-red-600 text-white shadow-2xl ring-8 ring-white/20 transition hover:scale-105 hover:bg-red-500 sm:size-24"
                    >
                      <Play className="ml-1 size-9 fill-current sm:size-10" />
                    </button>
                    <span className="rounded-full bg-black/60 px-4 py-1.5 text-sm font-semibold text-white">
                      {resumeAt ? `Resume at ${clock(resumeAt)}` : `Play episode ${current.number}`}
                    </span>
                    {resumeAt && (
                      <button type="button" onClick={() => playAt(0)} className="flex items-center gap-1.5 text-xs text-white/80 underline-offset-2 hover:underline">
                        <RotateCcw className="size-3.5" /> Start from the beginning
                      </button>
                    )}
                  </div>
                ) : (
                  <p className="flex items-center gap-2 rounded-full bg-black/60 px-4 py-2 text-sm text-white">
                    <Loader2 className="size-4 animate-spin" /> {Object.keys(links).length ? 'This episode is still being uploaded.' : 'Getting the episode ready…'}
                  </p>
                )}
              </div>
            )}
          </div>
          <div className="flex flex-wrap items-start justify-between gap-4 px-5 pb-2 pt-5 sm:px-8">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <span className="mf-ep px-2 py-0.5 text-xs">{epCode(current.number)}</span>
                {current.is_test && <span className="rounded-full bg-amber-300/20 px-2.5 py-0.5 text-xs font-semibold text-amber-200">Test episode</span>}
              </div>
              <h2 className="mt-2 text-2xl font-bold tracking-tight sm:text-3xl">{current.title}</h2>
              {current.description && <p className="mt-1 max-w-2xl text-sm text-ink-invert/75">{current.description}</p>}
            </div>
            <p className="text-xs text-ink-invert/60">Added {shortDate(current.published_at)}</p>
          </div>
          <div className="mf-bulbs mx-4 mb-3 mt-3" aria-hidden />
        </section>
      )}

      {/* ------------------------------------------------------------ scenes */}
      {current && current.scenes.length > 0 && (
        <section>
          <SectionTitle icon={Film} title="Jump to a scene" note={`From ${epCode(current.number)}`} />
          <div className="mf-film mt-3 overflow-hidden rounded-xl px-3 py-6 shadow-lg">
            <div className="flex snap-x gap-3 overflow-x-auto pb-1">
              {current.scenes.map((s, i) => (
                <button
                  key={`${s.path}-${i}`}
                  type="button"
                  onClick={() => playAt(s.t)}
                  disabled={!videoUrl}
                  className="group relative w-44 shrink-0 snap-start overflow-hidden rounded-md bg-black ring-2 ring-transparent transition hover:ring-amber-300 disabled:cursor-not-allowed sm:w-52"
                  aria-label={`Play from ${clock(s.t)}`}
                >
                  {links[s.path] ? (
                    <img src={links[s.path]} alt="" loading="lazy" className="aspect-video w-full object-cover transition group-hover:scale-105" />
                  ) : (
                    <div className="aspect-video w-full bg-white/5" />
                  )}
                  <span className="absolute inset-0 grid place-items-center bg-black/0 transition group-hover:bg-black/35">
                    <Play className="size-8 fill-white text-white opacity-0 drop-shadow transition group-hover:opacity-100" />
                  </span>
                  <span className="absolute bottom-1.5 left-1.5 rounded bg-black/75 px-1.5 py-0.5 font-mono text-[11px] font-semibold text-white">{clock(s.t)}</span>
                </button>
              ))}
            </div>
          </div>
        </section>
      )}

      {/* ------------------------------------------------------------ episode guide */}
      {episodes && episodes.length > 0 && (
        <section id="episode-guide" className="scroll-mt-4">
          <SectionTitle icon={Clapperboard} title="Episode guide" note={`${episodes.length} ${episodes.length === 1 ? 'episode' : 'episodes'}`} />
          <div className="mt-3 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {episodes.map((e) => {
              const w = watch[e.id]
              const pct = w?.done ? 100 : e.duration_seconds && w?.t ? Math.min(100, (w.t / e.duration_seconds) * 100) : 0
              const showing = e.id === current?.id
              return (
                <button
                  key={e.id}
                  type="button"
                  onClick={() => {
                    choose(e)
                    if (showing) playAt(resumeAt ?? undefined)
                  }}
                  className={cn(
                    'group overflow-hidden rounded-xl border bg-card text-left shadow-sm transition hover:-translate-y-0.5 hover:shadow-lg',
                    showing ? 'border-accent ring-2 ring-accent/30' : 'border-border',
                  )}
                >
                  <div className="relative aspect-video bg-content">
                    {e.poster_path && links[e.poster_path] && <img src={links[e.poster_path]} alt="" loading="lazy" className="size-full object-cover" />}
                    <span className="mf-ep absolute left-3 top-3 px-2 py-0.5 text-xs">{epCode(e.number)}</span>
                    {e.is_test && <span className="absolute right-3 top-3 rounded-full bg-amber-300 px-2 py-0.5 text-[11px] font-bold text-amber-950">TEST</span>}
                    <span className="absolute bottom-2 right-2 rounded bg-black/75 px-1.5 py-0.5 font-mono text-[11px] font-semibold text-white">{clock(e.duration_seconds)}</span>
                    <span className="absolute inset-0 grid place-items-center opacity-0 transition group-hover:opacity-100">
                      <span className="grid size-14 place-items-center rounded-full bg-red-600 text-white shadow-xl">
                        <Play className="ml-0.5 size-6 fill-current" />
                      </span>
                    </span>
                    {pct > 0 && (
                      <span className="absolute inset-x-0 bottom-0 h-1 bg-black/40">
                        <span className="block h-full bg-red-600" style={{ width: `${pct}%` }} />
                      </span>
                    )}
                  </div>
                  <div className="p-4">
                    <h3 className="font-semibold text-ink">{e.title}</h3>
                    {e.description && <p className="mt-1 line-clamp-2 text-sm text-ink-muted">{e.description}</p>}
                    <p className="mt-2 flex items-center gap-1.5 text-xs text-ink-subtle">
                      {w?.done ? (
                        <>
                          <CheckCircle2 className="size-3.5 text-ok" /> Watched
                        </>
                      ) : w?.t && w.t > 10 ? (
                        `Watched to ${clock(w.t)}`
                      ) : showing ? (
                        'Now showing'
                      ) : (
                        'New'
                      )}
                      <span aria-hidden>·</span> Added {shortDate(e.published_at)}
                    </p>
                  </div>
                </button>
              )
            })}
            <div className="flex flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed border-border bg-card/50 p-6 text-center">
              <span className="relative grid size-14 place-items-center">
                <span className="mf-bubble !static !animate-none size-14" aria-hidden />
                <Sparkles className="absolute size-5 text-accent" />
              </span>
              <p className="font-semibold text-ink">New episodes show up here</p>
              <p className="text-sm text-ink-muted">Check back for more Mighty Friends.</p>
            </div>
          </div>
        </section>
      )}

      {/* ------------------------------------------------------------ the game */}
      {canPlayGame && (
        <section className="flex flex-col items-start justify-between gap-4 rounded-2xl border border-border bg-gradient-to-r from-accent-soft to-card p-6 sm:flex-row sm:items-center">
          <div className="flex items-center gap-4">
            <span className="grid size-12 shrink-0 place-items-center rounded-xl bg-accent text-white shadow">
              <Gamepad2 className="size-6" />
            </span>
            <div>
              <p className="font-bold text-ink">Want more Maxx?</p>
              <p className="text-sm text-ink-muted">Play Super Mighty Maxx, the 8-bit game, right here in IT.</p>
            </div>
          </div>
          <Link to="/app/super-mighty-maxx" className="inline-flex h-10 items-center gap-2 rounded-full bg-accent px-5 text-sm font-semibold text-white transition hover:bg-accent-hover">
            <Gamepad2 className="size-4" /> Play the game
          </Link>
        </section>
      )}
      {canPlayCart && (
        <section className="flex flex-col items-start justify-between gap-4 rounded-2xl border border-border bg-gradient-to-r from-danger-soft to-card p-6 sm:flex-row sm:items-center">
          <div className="flex items-center gap-4">
            <span className="grid size-12 shrink-0 place-items-center rounded-xl bg-red-600 text-white shadow">
              <Flag className="size-6" />
            </span>
            <div>
              <p className="font-bold text-ink">Race the whole gang</p>
              <p className="text-sm text-ink-muted">Mighty Kart: Maxx, Tilly, Bubbles, Dusty, Sunny and Muddy, racing at eight Mighty Wash sites.</p>
            </div>
          </div>
          <Link to="/app/mighty-kart" className="inline-flex h-10 items-center gap-2 rounded-full bg-red-600 px-5 text-sm font-semibold text-white transition hover:bg-red-500">
            <Flag className="size-4" /> Start your engines
          </Link>
        </section>
      )}
    </div>
  )
}

function SectionTitle({ icon: Icon, title, note }: { icon: typeof Film; title: string; note?: string }) {
  return (
    <div className="flex items-end justify-between gap-3">
      <h2 className="flex items-center gap-2 text-lg font-bold tracking-tight text-ink">
        <Icon className="size-5 text-red-600" /> {title}
      </h2>
      {note && <span className="text-xs font-medium uppercase tracking-wide text-ink-subtle">{note}</span>}
    </div>
  )
}
