// Remember the last crash, so a white screen leaves evidence behind.
//
// There is no error reporting service in Dilla, and from a Windows machine the
// iOS web view's console is unreachable. So when something blows up, the only
// record that survives a force-close is what we write to localStorage here -
// surfaced in Settings' triple-tap diagnostics panel.

const KEY = 'dilla.lastCrash'

export type CrashRecord = {
  at: string
  kind: 'render' | 'error' | 'rejection'
  message: string
  path: string
  stack?: string
}

export function recordCrash(kind: CrashRecord['kind'], err: unknown) {
  try {
    const e = err instanceof Error ? err : new Error(String(err))
    const rec: CrashRecord = {
      at: new Date().toISOString(),
      kind,
      message: e.message.slice(0, 300),
      path: window.location.pathname,
      stack: e.stack?.split('\n').slice(0, 6).join('\n'),
    }
    localStorage.setItem(KEY, JSON.stringify(rec))
  } catch {
    /* storage blocked - nothing more we can do */
  }
}

export function lastCrash(): CrashRecord | null {
  try {
    const raw = localStorage.getItem(KEY)
    return raw ? (JSON.parse(raw) as CrashRecord) : null
  } catch {
    return null
  }
}

/** Errors outside React's render (event handlers, timers, stray promises)
 *  don't unmount the app, but they're still worth a record. */
export function installGlobalCrashLog() {
  window.addEventListener('error', (ev) => recordCrash('error', ev.error ?? ev.message))
  window.addEventListener('unhandledrejection', (ev) => recordCrash('rejection', ev.reason))
}
