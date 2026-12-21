// The historical scan can grow without bound. Keep it off the simulation
// thread, and read the earlier totals and recent slots in one snapshot.
import { DatabaseSync } from 'node:sqlite'
import { parentPort, workerData } from 'node:worker_threads'
import { metrics } from './multiplayer-stats.js'
import { SLOT, slotOf } from './stats.js'

const { file, now } = workerData
const db = new DatabaseSync(file, { readOnly: true })
try {
  db.exec('BEGIN')
  const since = Date.parse(
    db.prepare("SELECT value FROM stats_notes WHERE key = 'multiplayer-since'").get()?.value,
  )
  if (!Number.isFinite(since)) throw Error('Missing multiplayer tracking date')

  // Thirty local days can span more than thirty UTC dates.
  const first = slotOf(since)
  const from = slotOf(now - 32 * 86400000)
  const to = slotOf(now + SLOT)
  const wanted = metrics.map(() => '?').join(',')
  const history = db.prepare(
    `SELECT metric, SUM(total) AS n FROM stats_slots WHERE slot >= ? AND slot < ? AND metric IN (${wanted}) GROUP BY metric`,
  )
  const totals = Object.fromEntries(history.all(first, from, ...metrics).map(({ metric, n }) => [metric, n]))
  const series = Object.fromEntries(metrics.map((metric) => [metric, []]))
  const recent = db.prepare(
    `SELECT slot, metric, total FROM stats_slots WHERE slot >= ? AND slot < ? AND metric IN (${wanted}) ORDER BY slot`,
  )
  for (const { metric, slot, total } of recent.iterate(first > from ? first : from, to, ...metrics)) {
    series[metric].push([Date.parse(slot), total])
    totals[metric] = (totals[metric] ?? 0) + total
  }
  db.exec('COMMIT')
  parentPort.postMessage({ now, since, totals, series })
} finally {
  db.close()
}
