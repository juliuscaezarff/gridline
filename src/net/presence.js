// Only visible driving tabs beat. Each value lives in this closure for up to
// 90 seconds of play, never in storage, a cookie or the URL.
export const BEAT = 30000
const ROTATE = 3 * BEAT
const CHECK = 3000

/** @param {() => 'solo' | 'online' | null} activity what the tab shows now */
export function trackPresence(activity, env = globalThis) {
  try {
    start(activity, env)
  } catch {}
}

function start(activity, env) {
  const { document } = env
  let tab = null
  let created = 0
  let sent = null
  let at = -Infinity
  let retryAt = 0
  async function post(here) {
    try {
      await env.fetch('/api/here', {
        method: 'POST',
        headers: { 'X-Tab': tab, 'X-Here': here },
        credentials: 'omit',
        referrerPolicy: 'no-referrer',
        mode: 'same-origin',
        cache: 'no-store',
        keepalive: true,
      })
    } catch {}
  }
  function leave() {
    if (!tab) return
    const done = post('gone')
    tab = sent = null
    return done
  }
  function check() {
    try {
      const now = env.performance.now()
      if (now < retryAt) return
      retryAt = 0
      const here = document.visibilityState === 'visible' && activity()
      if (!here) return leave()
      if (tab && now - created >= ROTATE) {
        // Give the server time to retire the old value. Even if that request
        // stalls, the regular check resumes by the next heartbeat.
        const deadline = now + BEAT
        retryAt = deadline
        leave().then(() => {
          if (retryAt !== deadline) return
          retryAt = 0
          check()
        })
        return
      }
      if (here === sent && now - at < BEAT) return
      if (!tab) {
        const bytes = env.crypto.getRandomValues(new Uint8Array(16))
        tab = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')
        created = now
      }
      void post(here)
      sent = here
      at = now
    } catch {}
  }
  env.setInterval(check, CHECK)
  document.addEventListener('visibilitychange', check)
  env.addEventListener('pagehide', leave)
  check()
}
