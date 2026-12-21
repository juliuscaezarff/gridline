import { bump } from './stats.js'
import { recordReportedMix } from './gameplay-mix.js'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const directory = process.env.PLAYER_DATA_DIR || process.env.RAILWAY_VOLUME_MOUNT_PATH
const file = directory && join(directory, 'players.sqlite')
// Browsers report only their own solo driving. The server counts multiplayer races.
const reported = new Set(['solo', 'solo-finish', 'practice'])
let add

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  if (!file) throw Error('Set PLAYER_DATA_DIR or mount a Railway volume to enable counting')
  const at = process.argv.indexOf('--baseline')
  const baseline = at > 0 ? (process.argv[at + 1] ?? '') : undefined
  const { DatabaseSync } = await import('node:sqlite')
  let db, since
  const note = (key) => db.prepare('SELECT value FROM race_notes WHERE key = ?').get(key)?.value
  try {
    db = new DatabaseSync(file, { readOnly: true })
    since = note('since')
  } catch {}
  if (!since) {
    console.error('Race counts are unavailable. Check the data volume and race tracking start time.')
    process.exit(1)
  }
  if (baseline !== undefined) {
    // It can be stored only once, so reject typos that are obviously wrong.
    if (!/^\d{1,7}$/.test(baseline)) {
      console.error('The baseline must be a whole number of driving reports below 10 million.')
      process.exit(1)
    }
    db.close()
    db = new DatabaseSync(file)
    db.exec('PRAGMA busy_timeout=2000')
    const stored = db
      .prepare("INSERT INTO race_notes VALUES ('baseline', ?) ON CONFLICT DO NOTHING")
      .run(baseline)
    if (!stored.changes) {
      console.error('Baseline already recorded: ' + note('baseline'))
      process.exit(1)
    }
  }
  console.log(raceReport(raceSummary(db)))
  db.close()
} else if (file) {
  // A missing or unwritable volume must never prevent races from starting.
  try {
    const { DatabaseSync } = await import('node:sqlite')
    const db = new DatabaseSync(file)
    // No busy timeout: if the database is locked, drop the count, never stall a race tick.
    db.exec('PRAGMA journal_mode=WAL; PRAGMA synchronous=NORMAL')
    db.exec(`CREATE TABLE IF NOT EXISTS races (kind TEXT PRIMARY KEY, total INTEGER NOT NULL) WITHOUT ROWID;
      CREATE TABLE IF NOT EXISTS race_notes (key TEXT PRIMARY KEY, value TEXT NOT NULL) WITHOUT ROWID`)
    // The first start separates the earlier HTTP reports from the race counters.
    db.prepare("INSERT INTO race_notes VALUES ('since', ?) ON CONFLICT DO NOTHING").run(
      new Date().toISOString(),
    )
    const upsert = db.prepare('INSERT INTO races VALUES (?, 1) ON CONFLICT DO UPDATE SET total = total + 1')
    add = (kind) => {
      const at = Date.now()
      upsert.run(kind)
      // The trend bump never throws, so it cannot undo a stored count.
      bump('races.' + kind, 1, at)
      return at
    }
  } catch (error) {
    console.error('Race count disabled', error.code)
  }
}

export function countRace(kind) {
  try {
    return add?.(kind)
  } catch (error) {
    console.error('Race count unavailable', error.code)
  }
}

export function recordRace(req, res) {
  const finish = (status) => res.writeHead(status, { 'Cache-Control': 'no-store' }).end()
  req.resume()
  if (req.method !== 'POST') return finish(405)
  const site = req.headers['sec-fetch-site']
  if (site && site !== 'same-origin') return finish(403)
  if (!reported.has(req.headers['x-race'])) return finish(400)
  if (!add) return finish(file ? 503 : 204)
  let at
  try {
    at = add(req.headers['x-race'])
  } catch (error) {
    console.error('Race count unavailable', error.code)
    return finish(503)
  }
  // Only a stored race gets a mix. It never throws or changes the reply.
  recordReportedMix(req.headers['x-race'], req.headers['x-mix'], at)
  return finish(204)
}

// Shared by the CLI and the admin totals, so both always agree. Returns
// null until the server has started recording races.
export function raceSummary(db) {
  const note = (key) => db.prepare('SELECT value FROM race_notes WHERE key = ?').get(key)?.value
  const since = note('since')
  if (!since) return null
  const totals = Object.fromEntries(
    db
      .prepare('SELECT kind, total FROM races')
      .all()
      .map((r) => [r.kind, r.total]),
  )
  const n = (kind) => totals[kind] ?? 0
  const baseline = note('baseline')
  return {
    since,
    // A successful /api/played report covered a page, including practice.
    drivingReports: baseline === undefined ? null : Number(baseline),
    estimate: null, // Already-open dashboards check this field against null on refresh.
    total: n('solo') + n('online'),
    solo: n('solo'),
    online: n('online'),
    soloFinish: n('solo-finish'),
    onlineFinish: n('online-finish'),
    practice: n('practice'),
  }
}

export function raceReport(r) {
  const time = r.since.slice(0, 19).replace('T', ' ') + ' UTC'
  const lines = [
    'Races: ' + r.total,
    `  ${r.total} since ${time} (counted: ${r.solo} solo, ${r.online} multiplayer)`,
    `Finished since then: ${r.soloFinish + r.onlineFinish} (${r.soloFinish} solo, ${r.onlineFinish} multiplayer)`,
    `Practice sessions since then: ${r.practice}`,
    'Earlier race starts, finishes and practice counts are unknown.',
  ]
  if (r.drivingReports !== null)
    lines.push(
      `Driving reports before ${time}: ${r.drivingReports} (HTTP logs, POST /api/played 204)`,
      'A page could report once when driving began, including practice. The saved count has no start date.',
      'Repeat races could be missed. Several drivers could report the same multiplayer race.',
    )
  return lines.join('\n')
}
