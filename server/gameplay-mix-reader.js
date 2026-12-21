// One read-only snapshot per refresh. Only the most recent 32 days need
// individual slots for the viewer's last 30 local calendar days.
import { DatabaseSync } from 'node:sqlite'
import { parentPort, workerData } from 'node:worker_threads'
import { metrics } from './gameplay-mix.js'
import { slotOf, SLOT } from './stats.js'

const { file, now } = workerData
const db = new DatabaseSync(file, { readOnly: true })
try {
  const since = db.prepare("SELECT value FROM stats_notes WHERE key = 'mix-since'").get()?.value ?? null
  const totals = {}
  const series = Object.fromEntries(metrics.map((metric) => [metric, []]))
  const from = slotOf(now - 32 * 86400000)
  const to = slotOf(now + SLOT)
  db.exec('BEGIN')
  const history = db.prepare(
    "SELECT metric, SUM(total) AS total FROM stats_slots WHERE metric >= 'mix.' AND metric < 'mix/' AND slot < ? GROUP BY metric",
  )
  for (const row of history.iterate(from)) {
    if (Object.hasOwn(series, row.metric)) totals[row.metric] = row.total
  }
  const recent = db.prepare(
    'SELECT slot, metric, total FROM stats_slots WHERE slot >= ? AND slot < ? ORDER BY slot',
  )
  for (const { metric, slot, total } of recent.iterate(from, to)) {
    if (!Object.hasOwn(series, metric)) continue
    series[metric].push([Date.parse(slot), total])
    totals[metric] = (totals[metric] ?? 0) + total
  }
  db.exec('COMMIT')
  parentPort.postMessage({ now, since, totals, series })
} finally {
  db.close()
}
