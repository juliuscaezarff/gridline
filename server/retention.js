import { bump } from './stats.js'
import { isBot } from './admin/traffic/classify.js'

const DAY = 86400000
const IST = 330 * 60000
const dayOf = (ms) => Math.floor((ms + IST) / DAY)
const key = (day) => new Date(day * DAY).toISOString().slice(0, 10)
const range = 14

// Visits and the existing race counters share UTC half-hour boundaries with IST midnight.
function funnel(stats, first, now) {
  const metrics = ['visits', 'races.solo', 'races.online', 'races.solo-finish', 'races.online-finish']
  const series = stats.series(metrics, first * DAY - IST, now)
  if (!series) return null
  const days = new Map()
  for (const [metric, slots] of Object.entries(series)) {
    const field = metric === 'visits' ? 'visits' : metric.endsWith('-finish') ? 'finishes' : 'starts'
    for (const [ms, total] of slots) {
      const day = dayOf(ms)
      if (!days.has(day)) days.set(day, { visits: 0, starts: 0, finishes: 0 })
      days.get(day)[field] += total
    }
  }
  return days
}

// No changes to the players schema. Only a successful first insert starts a cohort.
// Legacy digests get a NULL first day on their next drive.
export function openPlayerCounter(db, stats, now = Date.now()) {
  const insert = db.prepare('INSERT INTO players VALUES (?) ON CONFLICT DO NOTHING')
  const count = (digest) => insert.run(digest).changes
  let previous, active, daily, d1, d7
  try {
    db.exec(`CREATE TABLE IF NOT EXISTS retention_profiles (
        digest BLOB PRIMARY KEY, first_day INTEGER, last_day INTEGER NOT NULL
      ) WITHOUT ROWID;
      CREATE INDEX IF NOT EXISTS retention_active ON retention_profiles(last_day);
      CREATE TABLE IF NOT EXISTS retention_days (
        day INTEGER PRIMARY KEY, newcomers INTEGER NOT NULL DEFAULT 0, returning_count INTEGER NOT NULL DEFAULT 0,
        d1 INTEGER NOT NULL DEFAULT 0, d7 INTEGER NOT NULL DEFAULT 0,
        prior_starts INTEGER DEFAULT 0, prior_finishes INTEGER DEFAULT 0
      )`)
    if (!db.prepare('SELECT day FROM retention_days LIMIT 1').get()) {
      // Mark the start even on a quiet day. Exclude races from before this deploy.
      const day = dayOf(now)
      const slots = funnel(stats, day, now)
      // A quiet day has zero earlier races. An unreadable day has no safe
      // baseline, even if the earlier slots become readable after a restart.
      const prior = slots?.get(day) ?? { starts: 0, finishes: 0 }
      db.prepare(
        'INSERT OR IGNORE INTO retention_days (day, prior_starts, prior_finishes) VALUES (?, ?, ?)',
      ).run(day, slots ? prior.starts : null, slots ? prior.finishes : null)
    }
    previous = db.prepare('SELECT first_day, last_day FROM retention_profiles WHERE digest = ?')
    active = db.prepare(`INSERT INTO retention_profiles VALUES (?, ?, ?)
      ON CONFLICT DO UPDATE SET last_day = excluded.last_day`)
    daily = db.prepare(`INSERT INTO retention_days (day, newcomers, returning_count) VALUES (?, ?, ?)
      ON CONFLICT DO UPDATE SET newcomers = newcomers + excluded.newcomers,
        returning_count = returning_count + excluded.returning_count`)
    d1 = db.prepare('UPDATE retention_days SET d1 = d1 + 1 WHERE day = ?')
    d7 = db.prepare('UPDATE retention_days SET d7 = d7 + 1 WHERE day = ?')
  } catch {
    return count
  }

  return (digest, at = Date.now()) => {
    const day = dayOf(at)
    try {
      db.exec('BEGIN IMMEDIATE')
      const added = count(digest)
      const prior = previous.get(digest)
      if (!prior || prior.last_day < day) {
        active.run(digest, added ? day : null, day)
        daily.run(day, added, 1 - added)
        if (prior?.first_day != null) {
          const age = day - prior.first_day
          if (age === 1) d1.run(prior.first_day)
          // Once a return in days 2–7 is recorded, last_day is already in that window.
          if (age >= 2 && age <= 7 && prior.last_day < prior.first_day + 2) d7.run(prior.first_day)
        }
      }
      db.exec('COMMIT')
      return added
    } catch {
      try {
        db.exec('ROLLBACK')
      } catch {}
      // Drop the whole activity update and preserve the original all-time count.
      return count(digest)
    }
  }
}

export function retentionSummary(db, stats, now) {
  const today = dayOf(now)
  const first = today - range + 1
  const since = db.prepare('SELECT min(day) AS day FROM retention_days').get().day
  if (since == null) return null
  const wau = db
    .prepare('SELECT count(*) AS n FROM retention_profiles WHERE last_day BETWEEN ? AND ?')
    .get(today - 6, today).n
  const totals = (window) => {
    const { returned, eligible } = db
      .prepare(
        `SELECT sum(d${window}) AS returned, sum(newcomers) AS eligible
      FROM retention_days WHERE day < ?`,
      )
      .get(today - window)
    return { returned: returned ?? 0, eligible: eligible ?? 0 }
  }
  const cohorts = db
    .prepare(
      `SELECT day, newcomers, d1, d7 FROM retention_days
    WHERE newcomers > 0 AND day <= ? ORDER BY day DESC LIMIT ?`,
    )
    .all(today, range)
    .map((row) => ({
      day: key(row.day),
      new: row.newcomers,
      d1: row.day + 1 < today ? row.d1 : null,
      d7: row.day + 7 < today ? row.d7 : null,
    }))
  const activity = db
    .prepare(
      `SELECT day, newcomers, returning_count, prior_starts, prior_finishes
    FROM retention_days WHERE day BETWEEN ? AND ?`,
    )
    .all(first, today)
  const events = funnel(stats, Math.max(first, since), now)
  const days = Array.from({ length: range }, (_, i) => {
    const day = first + i
    const row = activity.find((r) => r.day === day)
    const totals = events?.get(day)
    const tracked = day >= since
    const available = tracked && events
    const races = available && row?.prior_starts !== null && row?.prior_finishes !== null
    return {
      day: key(day),
      tracked,
      new: row?.newcomers ?? 0,
      returning: row?.returning_count ?? 0,
      visits: available ? (totals?.visits ?? 0) : null,
      starts: races ? (totals?.starts ?? 0) - (row?.prior_starts ?? 0) : null,
      finishes: races ? (totals?.finishes ?? 0) - (row?.prior_finishes ?? 0) : null,
    }
  })
  return { since: key(since), wau, d1: totals(1), d7: totals(7), cohorts, days }
}

export function recordVisit(req, res) {
  req.resume()
  const finish = (status) => res.writeHead(status, { 'Cache-Control': 'no-store' }).end()
  if (req.method !== 'POST') return finish(405)
  const site = req.headers['sec-fetch-site']
  if (site && site !== 'same-origin') return finish(403)
  if (!isBot(req.headers['user-agent'])) bump('visits')
  return finish(204)
}
