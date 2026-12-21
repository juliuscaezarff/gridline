// Who has a race on screen right now, for the admin "Live now" panel. A game
// tab beats while a race is visible. Its rotating value stays in memory.
// Only totals reach the admin page and the database.
export const WINDOW = 90000
export const MAX_AGE = 110000
export const CAP = 5000
const tabPattern = /^[0-9a-f]{32}$/
const kinds = new Set(['solo', 'online'])

export function createPresence({ now = Date.now, window = WINDOW, cap = CAP } = {}) {
  // Keep expiry order for both limits. Even continuous beats cannot extend a
  // value past MAX_AGE. Purging costs only the number of expired entries.
  const tabs = new Map()
  const deadlines = new Map()
  function gone(tab) {
    tabs.delete(tab)
    deadlines.delete(tab)
  }
  function purge(at = now()) {
    for (const [tab, deadline] of deadlines) {
      if (deadline > at) break
      gone(tab)
    }
    for (const [tab, seen] of tabs) {
      if (seen.until > at) break
      gone(tab)
    }
  }
  return {
    // 'new' for a tab not seen in the window, 'known' for a repeat beat and
    // 'full' when the map refused a new tab.
    beat(tab, here) {
      const at = now()
      purge(at)
      const known = tabs.delete(tab)
      if (!known && tabs.size >= cap) return 'full'
      if (!known) deadlines.set(tab, at + MAX_AGE)
      tabs.set(tab, { until: at + window, here })
      return known ? 'known' : 'new'
    },
    gone,
    purge,
    // Totals only, never the tab ids.
    counts() {
      purge()
      let solo = 0
      for (const { here } of tabs.values()) if (here === 'solo') solo++
      return { total: tabs.size, solo, online: tabs.size - solo }
    },
    get size() {
      purge()
      return tabs.size
    },
  }
}

// POST /api/here with X-Tab and X-Here headers and no body. Calls
// onArrive(total) when a new tab appears, so the caller can keep a peak.
export function presenceRoute(presence, onArrive = () => {}) {
  return function here(req, res) {
    const finish = (status, headers = {}) =>
      res.writeHead(status, { 'Cache-Control': 'no-store', ...headers }).end()
    if (req.method !== 'POST') {
      req.resume()
      return finish(405, { Allow: 'POST' })
    }
    const site = req.headers['sec-fetch-site']
    const origin = req.headers.origin
    const scheme =
      req.socket.encrypted || req.headers['x-forwarded-proto']?.split(',')[0].trim() === 'https'
        ? 'https'
        : 'http'
    // A POST with no-referrer can carry Origin: null. Use the browser's
    // fetch metadata in that case, and check explicit origins too.
    const opaque = origin === 'null' && site === 'same-origin'
    if (
      (site !== undefined && site !== 'same-origin') ||
      (origin !== undefined && !opaque && origin !== `${scheme}://${req.headers.host}`)
    ) {
      req.resume()
      return finish(403)
    }
    // A beat never has a body. Refuse one without reading it.
    const length = req.headers['content-length']
    if ((length !== undefined && length !== '0') || req.headers['transfer-encoding'] !== undefined) {
      req.resume()
      return finish(413, { Connection: 'close' })
    }
    req.resume()
    const tab = req.headers['x-tab']
    const kind = req.headers['x-here']
    if (typeof tab !== 'string' || !tabPattern.test(tab)) return finish(400)
    if (kind === 'gone') {
      presence.gone(tab)
      return finish(204)
    }
    if (!kinds.has(kind)) return finish(400)
    const seen = presence.beat(tab, kind)
    if (seen === 'full') return finish(429)
    if (seen === 'new')
      try {
        onArrive(presence.size)
      } catch {}
    return finish(204)
  }
}
