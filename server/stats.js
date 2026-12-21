import { join } from 'node:path'

// Half-hour totals for the admin trends. Rows hold a UTC slot start, a metric
// name and a number, never a player, IP or room. All-time totals stay in the
// counters. Half hours split exactly at midnight in IST (UTC+5:30) and every
// whole-hour zone. Callers never choose a slot: they bump a metric.
const directory = process.env.PLAYER_DATA_DIR || process.env.RAILWAY_VOLUME_MOUNT_PATH
export const dataFile = directory && join(directory, 'players.sqlite')
export const SLOT = 30 * 60000
// Names starting with `peak.` keep the slot's highest value. Every other name
// counts events, so a daily roll-up sums them. The prefix decides, never a caller.
const metricName = /^[a-z][a-z0-9-]*(?:\.[a-z0-9-]+)*$/
export const isPeak = (metric) => metric.startsWith('peak.')

let sqlite
try {
  sqlite = await import('node:sqlite')
} catch {}

// `2026-12-16T18:30Z`: sortable text that reads well in the sqlite3 shell.
export function slotOf(at) {
  return new Date(Math.floor(at / SLOT) * SLOT).toISOString().slice(0, 16) + 'Z'
}

const disabled = Object.freeze({
  enabled: false,
  since: null,
  bump: () => false,
  bumpAll: () => false,
  peak: () => false,
  series: () => null,
  close() {},
})

export function openStats(file, { log = console.error } = {}) {
  // Everything up to the prepared statements can fail (missing volume, locked
  // file, a table from another version). Any failure leaves trends off.
  let db, since, add, high, range
  try {
    db = new sqlite.DatabaseSync(file)
    // No busy timeout: a locked database drops the bump instead of stalling a race tick.
    db.exec('PRAGMA journal_mode=WAL; PRAGMA synchronous=NORMAL')
    db.exec(`CREATE TABLE IF NOT EXISTS stats_slots (
        slot TEXT NOT NULL, metric TEXT NOT NULL, total INTEGER NOT NULL,
        PRIMARY KEY (slot, metric)) WITHOUT ROWID;
      CREATE TABLE IF NOT EXISTS stats_notes (key TEXT PRIMARY KEY, value TEXT NOT NULL) WITHOUT ROWID`)
    // Days before the first start were never tracked. The UI must not show them as zero.
    db.prepare("INSERT INTO stats_notes VALUES ('since', ?) ON CONFLICT DO NOTHING").run(
      new Date().toISOString(),
    )
    since = Date.parse(db.prepare("SELECT value FROM stats_notes WHERE key = 'since'").get().value)
    if (!Number.isFinite(since)) throw Error('Unreadable trend start time')
    add = db.prepare(
      'INSERT INTO stats_slots VALUES (?, ?, ?) ON CONFLICT DO UPDATE SET total = total + excluded.total',
    )
    high = db.prepare(
      'INSERT INTO stats_slots VALUES (?, ?, ?) ON CONFLICT DO UPDATE SET total = max(total, excluded.total)',
    )
    range = db.prepare(
      'SELECT slot, metric, total FROM stats_slots WHERE slot >= ? AND slot < ? ORDER BY slot',
    )
  } catch (error) {
    log('Trend stats disabled', error?.code ?? error?.message)
    try {
      db?.close()
    } catch {}
    return disabled
  }
  // Multiplayer can ship long after trends. Its own first deployment
  // marks the beginning of coverage, even if nobody opens a room that day.
  try {
    db.prepare("INSERT INTO stats_notes VALUES ('multiplayer-since', ?) ON CONFLICT DO NOTHING").run(
      new Date().toISOString(),
    )
  } catch {}
  // Gameplay categories may start later than trends. A failed note must
  // leave the counters, the older trend start and gameplay unaffected.
  try {
    db.prepare("INSERT INTO stats_notes VALUES ('mix-since', ?) ON CONFLICT DO NOTHING").run(
      new Date().toISOString(),
    )
  } catch (error) {
    log('Gameplay mix start unavailable', error?.code)
  }
  const valid = (metric, amount) =>
    typeof metric === 'string' &&
    metric.length <= 64 &&
    metricName.test(metric) &&
    Number.isSafeInteger(amount) &&
    amount >= 0
  // Never throws: counting must not reach a request or the race loop.
  function write(statement, metric, amount, at) {
    try {
      statement.run(slotOf(at), metric, amount)
      return true
    } catch (error) {
      log('Trend stats unavailable', error?.code ?? error?.message)
      return false
    }
  }
  return {
    enabled: true,
    since,
    // Add `by` events to the slot that contains `at`.
    bump(metric, by = 1, at = Date.now()) {
      if (!valid(metric, by) || by === 0 || isPeak(metric)) {
        log('Trend stats refused', metric)
        return false
      }
      return write(add, metric, by, at)
    },
    // All dimensions of one start must land together. BEGIN IMMEDIATE
    // fails immediately on a busy writer, just like a single bump.
    bumpAll(counts, at = Date.now()) {
      let started = false
      try {
        db.exec('BEGIN IMMEDIATE')
        started = true
        for (const [name, amount] of counts) {
          if (!this.bump(name, amount, at)) {
            db.exec('ROLLBACK')
            return false
          }
        }
        db.exec('COMMIT')
        return true
      } catch (error) {
        if (started) {
          try {
            db.exec('ROLLBACK')
          } catch {}
        }
        log('Trend batch unavailable', error?.code)
        return false
      }
    },
    // Keep the highest `value` seen in the slot that contains `at`.
    peak(metric, value, at = Date.now()) {
      if (!valid(metric, value) || !isPeak(metric)) {
        log('Trend stats refused', metric)
        return false
      }
      return write(high, metric, value, at)
    },
    // Rows from `from` up to `to` as { metric: [[slotStartMs, total], ...] }, oldest first.
    series(metrics, from, to = Date.now()) {
      try {
        const wanted = new Set(metrics)
        const out = Object.fromEntries(metrics.map((m) => [m, []]))
        for (const row of range.all(slotOf(from), slotOf(to + SLOT)))
          if (wanted.has(row.metric)) out[row.metric].push([Date.parse(row.slot), row.total])
        return out
      } catch (error) {
        log('Trend stats unavailable', error?.code ?? error?.message)
        return null
      }
    },
    close() {
      db.close()
    },
  }
}

// The server's shared store opens on first use, so the read-only CLIs that
// import the counters never create tables or files.
let shared
export function stats() {
  return (shared ??= dataFile && sqlite ? openStats(dataFile) : disabled)
}
export const bump = (metric, by, at) => stats().bump(metric, by, at)
export const bumpAll = (counts, at) => stats().bumpAll(counts, at)
export const peak = (metric, value, at) => stats().peak(metric, value, at)
