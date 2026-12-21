// Keep one best per UTC week. All-time records are maintained by the server.
// Nothing retries on a timer, and a missed submission never stops a race.
import { difficulties } from '../race/difficulty.js'
import { loadName } from './driver-name.js'
import { weekStart } from './leaderboard-week.js'
import { defaultCircuit, getCircuit, legacyCircuitId } from '../circuits/registry.js'

const TOKEN = 'rgp1-leaderboard-token'
const BEST = 'rgp1-board-weekly'
const PENDING = 'rgp1-board-pending'
const boards = Object.keys(difficulties)
const secretShape = /^[0-9a-f]{32}$/

function read(key) {
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}
function write(key, value) {
  try {
    if (value == null) localStorage.removeItem(key)
    else localStorage.setItem(key, value)
  } catch {}
}
function readJson(key) {
  try {
    const value = JSON.parse(read(key))
    return value && typeof value === 'object' && !Array.isArray(value) ? value : {}
  } catch {
    return {}
  }
}
// A random secret, separate from the player-count id. Without storage there
// is no lasting identity, so nothing is submitted.
function secret(create) {
  let value = read(TOKEN)
  if (secretShape.test(value || '')) return value
  if (!create) return null
  value = Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join(
    '',
  )
  write(TOKEN, value)
  return read(TOKEN) === value ? value : null
}
async function call(path, { body, token, method = body ? 'POST' : 'GET' } = {}) {
  const response = await fetch(path, {
    method,
    headers: {
      ...(token && { 'X-Leaderboard-Token': token }),
      ...(body && { 'Content-Type': 'application/json' }),
    },
    body: body && JSON.stringify(body),
    credentials: 'omit',
    referrerPolicy: 'no-referrer',
    mode: 'same-origin',
    signal: AbortSignal.timeout(8000),
  })
  let json = null
  try {
    json = await response.json()
  } catch {}
  return { status: response.status, json }
}

// One tracker per session. Ignore laps that predate taking the seat, and
// consume each finish once even if it appears in many network snapshots.
export function lapTracker() {
  let seat
  let seen = 0
  let qualified = false
  return {
    bind(car) {
      // The first snapshot after a reconnect can contain an unseen finish.
      // A rematch gets a new tracker even when the seat ID stays the same.
      if (car.id && car.id === seat) return
      seat = car.id
      seen = car.validLap?.number ?? 0
    },
    take(state, car) {
      if (!state || !car || car.bot) return
      if (!qualified) {
        const flying =
          state.phase === 'qualifying'
            ? car.finish && !car.invalid && car.last
            : !car.qualifying?.invalid && car.qualifying?.time
        if (flying) {
          qualified = true
          return flying
        }
      }
      if (car.validLap?.number > seen) {
        seen = car.validLap.number
        return car.validLap.time
      }
    },
  }
}

// Each board has its own keys. Never rewrite another tab's pending laps
// from a snapshot taken at page load. Carry over the first release's cache.
function migrate(key, week) {
  if (!read(key)) return
  const old = readJson(key)
  for (const board of boards) {
    const lap = old[board]
    if (lap?.week !== week) continue
    const dest = key + '-' + board
    const existing = readJson(dest)
    if (existing.week === week && existing.ms <= lap.ms) continue
    const value = JSON.stringify(lap)
    write(dest, value)
    if (read(dest) !== value) return
  }
  write(key, null)
}

export function lapReporter(changed = () => {}, now = Date.now, circuitId = defaultCircuit.id) {
  const circuit = getCircuit(circuitId)
  // Existing Sepang local storage keys remain unchanged.
  const bestKey = circuit.id === legacyCircuitId ? BEST : BEST + '-' + circuit.id
  const pendingKey = circuit.id === legacyCircuitId ? PENDING : PENDING + '-' + circuit.id
  if (circuit.id === legacyCircuitId) {
    migrate(BEST, weekStart(now()))
    migrate(PENDING, weekStart(now()))
  }
  let outcomes = {}
  const sending = {}
  const queued = {}
  const refused = new Set()
  function current(key, board) {
    const lap = readJson(key + '-' + board)
    return lap.week === weekStart(now()) ? lap : null
  }

  function retry(board) {
    const lap = current(pendingKey, board)
    if (lap) return send(board, lap, outcomes)
    // Monday or another tab can clear the waiting lap while the panel
    // stays open. Retire the action without guessing what happened.
    if (['pending', 'needs-name', 'offline'].includes(outcomes[board]?.state)) {
      outcomes[board] = { state: 'cleared' }
      changed(board)
    }
  }

  async function send(board, lap, session) {
    if (!lap) return
    if (sending[board]) {
      // Only a new offer from this tab can queue a follow-up. A retry
      // during a request must not reassign the result to a later race.
      const active = sending[board]
      if (active.week !== lap.week || active.ms > lap.ms) queued[board] = { lap, session }
      return
    }
    function notify(outcome) {
      if (session !== outcomes) return
      outcomes[board] = outcome
      changed(board)
    }
    const { ms, gearbox, input } = lap
    const token = secret(true)
    const nickname = loadName()
    if (!token || !nickname) return notify({ state: token ? 'needs-name' : 'storage', ms })
    sending[board] = lap
    notify({ state: 'sending', ms })
    let result
    try {
      result = await call('/api/leaderboard/laps', {
        token,
        body: { board, circuitId: circuit.id, ms, gearbox, input, invalid: false, nickname },
      })
    } catch {
      result = { status: 0 }
    }
    delete sending[board]
    const { status, json } = result
    const pending = current(pendingKey, board)
    const sameWeek = pending?.week === lap.week
    if (status === 200 && json?.week?.best) {
      const best = current(bestKey, board)
      if (lap.week === weekStart(now()) && (!best || json.week.best < best.ms))
        write(bestKey + '-' + board, JSON.stringify({ week: lap.week, ms: json.week.best }))
      if (sameWeek && pending.ms >= json.week.best) write(pendingKey + '-' + board, null)
      notify({ state: 'ranked', ms, result: json })
    } else if (status === 422 && json?.error === 'nickname') {
      // Keep the lap. Never clear the game-wide name or retry in a loop.
      notify({ state: 'needs-name', ms })
    } else if (status === 422) {
      refused.add(board + ms)
      if (sameWeek && pending.ms === ms) write(pendingKey + '-' + board, null)
      notify({ state: 'rejected', ms, error: json?.error })
    } else notify({ state: 'offline', ms })

    const next = queued[board]
    delete queued[board]
    if (next && current(pendingKey, board)?.ms === next.lap.ms && next.lap.week === weekStart(now()))
      await send(board, next.lap, next.session)
  }

  return {
    offer(board, seconds, { manual, input }) {
      const ms = Math.round(seconds * 1000)
      if (!Number.isSafeInteger(ms) || ms <= 0 || refused.has(board + ms)) return
      const best = current(bestKey, board)?.ms ?? Infinity
      const pending = current(pendingKey, board)?.ms ?? Infinity
      if (ms >= Math.min(best, pending)) {
        // A new race clears the panel, but a faster lap may still need a
        // name or an explicit retry. Keep any result from this race.
        if (!outcomes[board] && !sending[board]) {
          outcomes[board] =
            pending < best
              ? { state: loadName() ? 'pending' : 'needs-name', ms: pending }
              : { state: 'unchanged', ms: best }
          changed(board)
        }
        return
      }
      const lap = { ms, gearbox: manual ? 'manual' : 'automatic', input, week: weekStart(now()) }
      write(pendingKey + '-' + board, JSON.stringify(lap))
      void send(board, lap, outcomes)
    },
    outcome: (board) => outcomes[board] ?? null,
    begin() {
      outcomes = {}
    },
    retry: () => Promise.all(boards.map(retry)),
    // One read for the in-game screen. null means unavailable.
    async board(board, period) {
      const token = secret(false)
      try {
        const { status, json } = await call(
          `/api/leaderboard?board=${board}&period=${period}&circuit=${encodeURIComponent(circuit.id)}`,
          { token },
        )
        if (status !== 200 || !json) return null
        return json
      } catch {
        return null
      }
    },
  }
}
