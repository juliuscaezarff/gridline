// Daily traffic totals kept after Railway's logs expire. One row per timezone
// and calendar day, in the existing players.sqlite. Rows hold counts, rates
// and response times only, never an address, user agent or path.

import { counts } from './archive.js'

let sqlite
try {
  sqlite = await import('node:sqlite')
} catch {}

const disabled = Object.freeze({
  enabled: false,
  save: () => false,
  load: () => [],
  zones: () => [],
  lastSaved: () => null,
  close() {},
  boundaries: () => ({}),
  slots: () => [],
  lastRead: () => null,
})

const COLUMNS = [
  'visits',
  'visitors',
  'requests',
  'client_errors',
  'app_client_errors',
  'server_errors',
  'probes',
  'p50',
  'p95',
]
const fields = {
  visits: 'visits',
  visitors: 'visitors',
  requests: 'requests',
  client_errors: 'clientErrors',
  app_client_errors: 'appClientErrors',
  server_errors: 'serverErrors',
  probes: 'probes',
  p50: 'p50',
  p95: 'p95',
}

// A missing or malformed note disables just that split. No CLI imports here:
// importing the game counters can initialise their tables.
export function archiveReader(db) {
  function since(table) {
    try {
      const value = db.prepare(`SELECT value FROM ${table} WHERE key = 'since'`).get()?.value
      const t = Date.parse(value)
      return Number.isFinite(t) && new Date(t).toISOString() === value ? t : null
    } catch {
      return null
    }
  }
  const days = db.prepare(
    `SELECT day, ${COLUMNS.join(', ')} FROM traffic_days WHERE zone = ? AND day >= ? AND day <= ? ORDER BY day`,
  )
  const range = db.prepare('SELECT * FROM traffic_slots WHERE slot >= ? AND slot < ? ORDER BY slot')
  return {
    load(zone, from, to) {
      return days.all(zone, from, to).map((row) => ({
        day: row.day,
        ...Object.fromEntries(COLUMNS.map((c) => [fields[c], row[c]])),
      }))
    },
    boundaries() {
      const start = since('race_notes')
      const trends = since('stats_notes')
      return { since: start, trends: start && trends > start ? trends : null }
    },
    slots(from, to) {
      return range.all(from, to)
    },
    lastRead() {
      return db.prepare('SELECT completed FROM traffic_sync WHERE id = 1').get()?.completed ?? null
    },
  }
}

export function openHistory(file, { log = console.error, now = Date.now } = {}) {
  if (!file || !sqlite) return disabled
  const all = ['full', 'raceKnown', 'trendsKnown', ...counts]
  let db, upsert, oldest, latest, reader, writeSlot, finish
  try {
    db = new sqlite.DatabaseSync(file)
    // No busy timeout, like the counters: a locked file skips this save, and
    // the next refresh saves the same days again.
    db.exec('PRAGMA journal_mode=WAL; PRAGMA synchronous=NORMAL')
    db.exec(`CREATE TABLE IF NOT EXISTS traffic_days (
        zone TEXT NOT NULL, day TEXT NOT NULL,
        visits INTEGER NOT NULL, visitors INTEGER NOT NULL, requests INTEGER NOT NULL,
        client_errors INTEGER NOT NULL, app_client_errors INTEGER NOT NULL,
        server_errors INTEGER NOT NULL, probes INTEGER NOT NULL,
        p50 INTEGER, p95 INTEGER, saved TEXT NOT NULL,
        PRIMARY KEY (zone, day)) WITHOUT ROWID`)
    db.exec(`CREATE TABLE IF NOT EXISTS traffic_slots (
        slot INTEGER PRIMARY KEY,
        ${all.map((c) => c + ' INTEGER NOT NULL').join(', ')});
      CREATE TABLE IF NOT EXISTS traffic_sync (id INTEGER PRIMARY KEY, completed INTEGER NOT NULL)`)
    reader = archiveReader(db)
    // Replace a snapshot, never add overlapping reads. A smaller or conflicting
    // slice (expiry, a restart under a cap) must not erase a better observation.
    writeSlot = db.prepare(`INSERT INTO traffic_slots (slot, ${all.join(', ')})
      VALUES (?, ${all.map(() => '?').join(', ')})
      ON CONFLICT(slot) DO UPDATE SET ${all.map((c) => c + ' = excluded.' + c).join(', ')}
      WHERE ${all.map((c) => c + ' <= excluded.' + c).join(' AND ')}
      AND (${all.map((c) => c + ' < excluded.' + c).join(' OR ')})`)
    finish = db.prepare('INSERT OR REPLACE INTO traffic_sync VALUES (1, ?)')
    upsert = db.prepare(
      `INSERT INTO traffic_days (zone, day, ${COLUMNS.join(', ')}, saved)
       VALUES (?, ?, ${COLUMNS.map(() => '?').join(', ')}, ?)
       ON CONFLICT (zone, day) DO UPDATE SET ${COLUMNS.map((c) => `${c} = excluded.${c}`).join(', ')}, saved = excluded.saved
       WHERE requests <= excluded.requests AND visits <= excluded.visits AND visitors <= excluded.visitors
         AND client_errors <= excluded.client_errors AND server_errors <= excluded.server_errors`,
    )
    oldest = db.prepare('SELECT zone FROM traffic_days GROUP BY zone ORDER BY max(saved) ASC LIMIT ?')
    latest = db.prepare('SELECT max(saved) AS saved FROM traffic_days WHERE ? IS NULL OR zone = ?')
  } catch (error) {
    log('Traffic history disabled', error?.code ?? error?.message)
    try {
      db?.close()
    } catch {}
    return disabled
  }
  const count = (value) => (Number.isSafeInteger(value) && value >= 0 ? value : 0)
  const duration = (value) => (Number.isFinite(value) && value >= 0 ? Math.round(value) : null)
  function transaction(write) {
    try {
      db.exec('BEGIN')
      write()
      db.exec('COMMIT')
      return true
    } catch (error) {
      try {
        db.exec('ROLLBACK')
      } catch {}
      log('Traffic history unavailable', error?.code)
      return false
    }
  }
  return {
    ...reader,
    enabled: true,
    archive(slots, completed) {
      return transaction(() => {
        for (const s of slots) writeSlot.run(s.slot, ...all.map((c) => s[c]))
        if (completed) finish.run(completed)
      })
    },
    /** Upsert observed days: [{ day, visits, visitors, ... }]. Never throws. */
    save(zone, days, readAt = now()) {
      if (!days.length) return true
      const saved = new Date(readAt).toISOString()
      return transaction(() => {
        for (const d of days)
          upsert.run(
            zone,
            d.day,
            ...COLUMNS.map((c) =>
              c === 'p50' || c === 'p95' ? duration(d[fields[c]]) : count(d[fields[c]]),
            ),
            saved,
          )
      })
    },
    /** Saved days for `zone` from `from` to `to` (YYYY-MM-DD, inclusive), oldest first. */
    load(zone, from, to) {
      try {
        return reader.load(zone, from, to)
      } catch (error) {
        log('Traffic history unavailable', error?.code ?? error?.message)
        return []
      }
    },
    /** Timezones with saved days, least recently saved first. */
    zones(limit = 4) {
      try {
        return oldest.all(limit).map((row) => row.zone)
      } catch {
        return []
      }
    },
    lastSaved(zone = null) {
      try {
        const value = Date.parse(latest.get(zone, zone)?.saved)
        return Number.isFinite(value) ? value : null
      } catch {
        return null
      }
    },
    close() {
      db.close()
    },
  }
}
