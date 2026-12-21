import { registerPanel } from './admin/registry.js'
import { peak, SLOT } from './stats.js'
import { createPresence, presenceRoute, WINDOW } from './live-presence.js'

// The admin "Live now" panel. Everything is counted when the panel asks, from
// state the server already keeps, never per race tick. The panel receives
// integers and half-hour totals only: no room code, player, nickname or IP.
const DAY = 86400000
const OPEN = 1
export const RECENT = 15 * 60000
export const SAMPLE = 10000
export const METRICS = ['races.solo', 'races.online', 'peak.connections', 'peak.site']

export const openCount = (sockets) => {
  let n = 0
  for (const ws of sockets) if (ws.readyState === OPEN) n++
  return n
}

// A room counts while someone is connected to it. The race tick skips a room
// whose humans all dropped, and its seats show as held until they return or
// expire. A closing socket stays in a room until its close event, so only
// open sockets count.
export function roomCounts(rooms, clients, at = Date.now()) {
  const open = { lobby: 0, racing: 0, results: 0 }
  const people = { lobby: 0, racing: 0, results: 0 }
  let held = 0
  let drivers = 0
  for (const room of rooms.values()) {
    for (const seat of room.away.values()) if (seat.until > at) held++
    const here = openCount(room.sockets)
    if (!here) continue
    const stage = !room.state ? 'lobby' : room.state.done ? 'results' : 'racing'
    open[stage]++
    people[stage] += here
    if (stage === 'racing') {
      // A car that crossed the line stays parked until the room reaches results.
      for (const ws of room.sockets) {
        if (ws.readyState !== OPEN) continue
        const car = room.state.cars.find((c) => c.id === ws.player.id)
        if (car && !car.bot && !car.finish) drivers++
      }
    }
  }
  return { connected: openCount(clients), rooms: open, people, held, drivers }
}

// One slot per second keeps memory bounded and each start constant-time,
// even if many solo reports arrive together. Only a panel read sums them.
export function createRecent({ now = Date.now } = {}) {
  const slots = new Array(RECENT / 1000)
  const second = () => Math.floor(now() / 1000)
  return {
    note(kind) {
      if (kind !== 'solo' && kind !== 'online') return
      const at = second()
      const index = at % slots.length
      if (slots[index]?.at !== at) slots[index] = { at, solo: 0, online: 0 }
      slots[index][kind]++
    },
    counts() {
      const at = second()
      const totals = { solo: 0, online: 0 }
      for (const slot of slots) {
        if (!slot || slot.at <= at - slots.length || slot.at > at) continue
        totals.solo += slot.solo
        totals.online += slot.online
      }
      return totals
    },
  }
}

// Writes a `peak.` metric only when it beats the current half hour's high, so a
// busy server writes once per new high, not once per event. A failed write is
// retried by the next event or sample. `write` is stats' peak(), which never throws.
export function peakKeeper({ write = peak, now = Date.now } = {}) {
  const highs = new Map()
  return function keep(metric, value) {
    const at = now()
    const slot = Math.floor(at / SLOT)
    const high = highs.get(metric)
    if (high?.slot === slot) {
      if (high.stored && high.value >= value) return false
      value = Math.max(value, high.value)
    }
    if (!(value > 0)) return false
    const next = { slot, value, stored: false }
    highs.set(metric, next)
    try {
      next.stored = write(metric, value, at)
      return next.stored
    } catch {
      return false
    }
  }
}

/**
 * Registers the panel with closures over the server's rooms and sockets.
 * Returns the hooks server/index.js calls; none of them ever throws.
 */
export function trackLive({
  wss,
  rooms,
  now = Date.now,
  keep = peakKeeper({ now }),
  register = registerPanel,
  sample = SAMPLE,
  presence = createPresence({ now }),
}) {
  const recent = createRecent({ now })
  const started = now()
  const safe =
    (fn) =>
    (...args) => {
      try {
        return fn(...args)
      } catch (error) {
        console.error('Live stats unavailable', error?.message)
      }
    }
  const connected = safe(() => keep('peak.connections', openCount(wss.clients)))
  // Sample at slot boundaries too. A connection that spans midnight and
  // closes a few seconds later still contributes to the new day's peak.
  const collect = safe(() => {
    presence.purge()
    connected()
    keep('peak.site', presence.size)
  })
  let timer
  function schedule() {
    timer = setTimeout(
      () => {
        collect()
        schedule()
      },
      Math.min(sample, SLOT - (now() % SLOT)),
    )
    timer.unref?.()
  }
  schedule()
  register({
    id: 'live',
    title: 'Live now',
    order: 50,
    refresh: 10,
    data: ({ stats, now: at }) => ({
      now: at,
      started,
      window: WINDOW / 1000,
      recentMinutes: RECENT / 60000,
      ...roomCounts(rooms, wss.clients, at),
      site: presence.counts(),
      recent: recent.counts(),
      since: stats.since,
      // Two UTC days cover the viewer's whole local day in every timezone.
      series: stats.series(METRICS, at - 2 * DAY, at),
    }),
  })
  return {
    here: presenceRoute(
      presence,
      safe((n) => keep('peak.site', n)),
    ),
    connected,
    // A room's host started an online race.
    started: safe((kind) => recent.note(kind)),
    // After recordRace answered: a stored or accepted solo report is a start.
    reported: safe((req, res) => {
      if (res.statusCode === 204 && req.headers['x-race'] === 'solo') recent.note('solo')
    }),
    stop: () => clearTimeout(timer),
  }
}
