// Service-side aggregate check. No token, network, schema changes or imports
// of modules that initialise game counters.
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { validZone } from '../zone.js'
import { archiveReader } from './history.js'
import { activityFor, historyFor } from './archive.js'

const directory = process.env.PLAYER_DATA_DIR || process.env.RAILWAY_VOLUME_MOUNT_PATH
const zone = validZone(process.argv[2] ?? 'Asia/Kolkata')
if (!directory || !zone) throw Error('Provide a data directory and a valid timezone')
const db = new DatabaseSync(join(directory, 'players.sqlite'), { readOnly: true })
try {
  db.exec('BEGIN')
  const store = archiveReader(db)
  const activity = activityFor(store, zone)
  const note = db.prepare("SELECT value FROM race_notes WHERE key = 'baseline'").get()?.value
  const baseline = note === undefined ? null : Number(note)
  const dated = activity?.earlier.length ? activity.earlier.reduce((n, d) => n + (d.reports ?? 0), 0) : null
  const completed = store.lastRead()
  console.log(
    JSON.stringify(
      {
        zone,
        completed: completed && new Date(completed),
        baseline,
        dated,
        difference: dated == null || baseline == null ? null : dated - baseline,
        ...activity,
        traffic: historyFor(store, zone, Date.now(), 14),
      },
      null,
      2,
    ),
  )
} finally {
  db.close()
}
