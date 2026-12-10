import { useCallback, useMemo, useState } from 'react'

// The layout being edited, with undo and redo. A drag records one step when it starts
// (checkpoint) and then changes the layout as it goes without recording, so one drag is
// one undo.

const HISTORY = 100
type State<T> = { present: T; past: T[]; future: T[]; saved: string }

const key = (v: unknown) => JSON.stringify(v)

export function useLayoutEditor<T>(initial: T) {
  const [s, setS] = useState<State<T>>(() => ({ present: initial, past: [], future: [], saved: key(initial) }))

  // A freshly loaded layout: nothing to undo, nothing unsaved.
  const reset = useCallback((v: T) => setS({ present: v, past: [], future: [], saved: key(v) }), [])
  const markSaved = useCallback((v: T) => setS((p) => ({ ...p, present: v, saved: key(v) })), [])

  const apply = useCallback((fn: (v: T) => T, record = true) => {
    setS((p) => {
      const next = fn(p.present)
      if (next === p.present) return p
      return record
        ? { ...p, present: next, past: [...p.past, p.present].slice(-HISTORY), future: [] }
        : { ...p, present: next }
    })
  }, [])
  const checkpoint = useCallback(() => setS((p) => ({ ...p, past: [...p.past, p.present].slice(-HISTORY), future: [] })), [])
  const undo = useCallback(() => setS((p) => {
    if (!p.past.length) return p
    return { ...p, present: p.past[p.past.length - 1], past: p.past.slice(0, -1), future: [p.present, ...p.future] }
  }), [])
  const redo = useCallback(() => setS((p) => {
    if (!p.future.length) return p
    return { ...p, present: p.future[0], past: [...p.past, p.present], future: p.future.slice(1) }
  }), [])

  const dirty = useMemo(() => key(s.present) !== s.saved, [s.present, s.saved])
  return { doc: s.present, dirty, canUndo: s.past.length > 0, canRedo: s.future.length > 0, reset, markSaved, apply, checkpoint, undo, redo }
}
