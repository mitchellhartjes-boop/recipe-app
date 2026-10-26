import { Component, type ReactNode } from 'react'
import { recordCrash } from '../lib/crashLog'

// Without this, ANY error thrown while rendering unmounts the whole app and
// leaves a blank white page that only a force-close fixes - reported in
// production on 2026-10-26 as "come back to the app and it's just white".
//
// On a crash we reload once automatically, because the common trigger is
// transient: state that went stale while the app sat in the background. If it
// crashes again within a minute, reloading would just loop, so we stop and show
// a recovery screen instead - with the error itself in small print, so a
// screenshot is enough to diagnose it.

const RELOAD_GUARD = 'dilla.crashReloadAt'
const LOOP_WINDOW_MS = 60_000

type State = { error: Error | null }

export default class ErrorBoundary extends Component<{ children: ReactNode }, State> {
  state: State = { error: null }

  static getDerivedStateFromError(error: Error): State {
    return { error }
  }

  componentDidCatch(error: Error) {
    recordCrash('render', error)
    try {
      const last = Number(sessionStorage.getItem(RELOAD_GUARD) || 0)
      if (Date.now() - last > LOOP_WINDOW_MS) {
        sessionStorage.setItem(RELOAD_GUARD, String(Date.now()))
        window.location.reload()
      }
    } catch {
      /* storage blocked: fall through to the recovery screen */
    }
  }

  render() {
    const { error } = this.state
    if (!error) return this.props.children
    return (
      <div className="grid min-h-full place-items-center px-6 py-16 text-center">
        <div className="max-w-sm">
          <img src="/favicon.svg" alt="" className="mx-auto mb-5 h-14 w-14 rounded-2xl shadow-card" />
          <h1 className="font-display text-2xl font-semibold">Something went wrong</h1>
          <p className="mt-2 text-sm text-stone-500">
            Your recipes are safe — this is just the screen. Reloading usually fixes it.
          </p>
          <button
            onClick={() => window.location.reload()}
            className="mt-6 w-full rounded-xl bg-paprika-700 py-3 text-sm font-semibold text-white shadow-sm transition hover:bg-paprika-800"
          >
            Reload Dilla
          </button>
          <p className="mt-6 break-words font-mono text-[10px] leading-snug text-stone-400">{error.message}</p>
        </div>
      </div>
    )
  }
}
