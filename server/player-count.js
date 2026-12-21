import { bump, stats } from './stats.js'
import { openPlayerCounter } from './retention.js'
import { createHash } from 'node:crypto'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const directory = process.env.PLAYER_DATA_DIR || process.env.RAILWAY_VOLUME_MOUNT_PATH
const file = directory && join(directory, 'players.sqlite')
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/
let count

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  if (!file) throw Error('Set PLAYER_DATA_DIR or mount a Railway volume to enable counting')
  const { DatabaseSync } = await import('node:sqlite')
  const db = new DatabaseSync(file, { readOnly: true })
  console.log(countPlayers(db))
  db.close()
} else if (file) {
  // A missing or unwritable volume must never prevent races from starting.
  try {
    const { DatabaseSync } = await import('node:sqlite')
    const db = new DatabaseSync(file)
    db.exec('PRAGMA journal_mode=WAL; PRAGMA synchronous=NORMAL')
    db.exec('CREATE TABLE IF NOT EXISTS players (digest BLOB PRIMARY KEY) WITHOUT ROWID')
    count = openPlayerCounter(db, stats())
  } catch (error) {
    console.error('Player count disabled', error.code)
  }
}

export function recordPlayer(req, res) {
  const finish = (status) => res.writeHead(status, { 'Cache-Control': 'no-store' }).end()
  req.resume()
  if (req.method !== 'POST') return finish(405)
  const id = req.headers['x-player-id']
  const site = req.headers['sec-fetch-site']
  if (site && site !== 'same-origin') return finish(403)
  if (!uuid.test(id)) return finish(400)
  if (!count) return finish(file ? 503 : 204)
  try {
    const changes = count(createHash('sha256').update(id).digest())
    // Only a browser seen for the first time is a new player in the trends.
    if (changes) bump('players')
    return finish(204)
  } catch (error) {
    console.error('Player count unavailable', error.code)
    return finish(503)
  }
}

// Shared by the CLI and the admin totals, so both always agree.
export function countPlayers(db) {
  return db.prepare('SELECT count(*) AS total FROM players').get().total
}
