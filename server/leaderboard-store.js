// Leaderboard storage in the game volume's players.sqlite. Rows hold a digest
// of a random browser secret, never an IP, account or player-count id.
import { randomInt } from 'node:crypto'
import { join } from 'node:path'
import { weekStart } from '../src/net/leaderboard-week.js'
import { legacyCircuitId } from '../src/circuits/registry.js'

const KEEP_WEEKS = 8
const WEEK = 7 * 86400000
const handle = 'abcdefghjkmnpqrstuvwxyz23456789'
const newId = () => Array.from({ length: 8 }, () => handle[randomInt(handle.length)]).join('')
const date = (at) => new Date(at).toISOString().slice(0, 10)
// Preserve the original Sepang keys so existing records need no rewrite.
// Other circuits use a disjoint namespace inside the indexed board key.
function storageBoard(board, circuitId = legacyCircuitId) {
  if (typeof circuitId !== 'string' || !/^[a-z0-9-]+$/.test(circuitId))
    throw new RangeError('Invalid circuit ID')
  if (typeof board !== 'string' || !/^[a-z0-9-]+$/.test(board)) throw new RangeError('Invalid board')
  return circuitId === legacyCircuitId ? board : `${circuitId}:${board}`
}
function publicBoard(key) {
  const separator = key.indexOf(':')
  return separator < 0
    ? { circuitId: legacyCircuitId, board: key }
    : { circuitId: key.slice(0, separator), board: key.slice(separator + 1) }
}

const schema = `
CREATE TABLE IF NOT EXISTS leaderboard_entries (
  id TEXT PRIMARY KEY,
  board TEXT NOT NULL,
  owner BLOB NOT NULL,
  nickname TEXT NOT NULL,
  ms INTEGER NOT NULL,
  gearbox TEXT NOT NULL,
  input TEXT NOT NULL,
  at INTEGER NOT NULL,
  hidden INTEGER NOT NULL DEFAULT 0,
  UNIQUE (board, owner)
) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS leaderboard_entries_rank ON leaderboard_entries (board, hidden, ms, at, id);
CREATE INDEX IF NOT EXISTS leaderboard_owner ON leaderboard_entries (owner);
CREATE TABLE IF NOT EXISTS leaderboard_weeks (
  board TEXT NOT NULL,
  week INTEGER NOT NULL,
  owner BLOB NOT NULL,
  ms INTEGER NOT NULL,
  gearbox TEXT NOT NULL,
  input TEXT NOT NULL,
  at INTEGER NOT NULL,
  PRIMARY KEY (board, week, owner)
) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS leaderboard_weeks_rank ON leaderboard_weeks (board, week, ms, at);`

// Visible rows: a named browser's entry that the owner has not hidden.
const allTime = `FROM leaderboard_entries e
  WHERE e.board = ? AND e.hidden = 0`
const weekly = `FROM leaderboard_weeks w
  JOIN leaderboard_entries e ON e.board = w.board AND e.owner = w.owner
  WHERE w.board = ? AND w.week = ? AND e.hidden = 0`
const ahead = (t) => `AND (${t}.ms < ? OR (${t}.ms = ? AND (${t}.at < ? OR (${t}.at = ? AND e.id < ?))))`

// `timeout` is for the CLI only. The server never waits for a lock, because
// SQLite runs on the same thread as every room's race clock.
export function openStore(file, { readOnly = false, timeout = 0 } = {}) {
  const { DatabaseSync } = process.getBuiltinModule('node:sqlite')
  const db = new DatabaseSync(file, { readOnly })
  try {
    if (timeout) db.exec('PRAGMA busy_timeout=' + Math.round(timeout))
    if (!readOnly) db.exec('PRAGMA journal_mode=WAL; PRAGMA synchronous=NORMAL;' + schema)
  } catch (error) {
    db.close()
    throw error
  }
  const sql = {}
  const query = (key, text) => (sql[key] ??= db.prepare(text))
  const rankOf = (row, week) =>
    week === undefined
      ? query('rankAll', `SELECT count(*) AS n ${allTime} ${ahead('e')}`).get(
          row.board,
          row.ms,
          row.ms,
          row.at,
          row.at,
          row.id,
        ).n + 1
      : query('rankWeek', `SELECT count(*) AS n ${weekly} ${ahead('w')}`).get(
          row.board,
          week,
          row.ms,
          row.ms,
          row.at,
          row.at,
          row.id,
        ).n + 1
  const entryOf = (owner, board) =>
    query(
      'entry',
      `SELECT e.id, e.board, e.ms, e.gearbox, e.input, e.at, e.hidden, e.nickname
       FROM leaderboard_entries e
       WHERE e.board = ? AND e.owner = ?`,
    ).get(board, owner)
  const weekOf = (owner, board, week) =>
    query(
      'weekEntry',
      `SELECT e.id, w.board, w.ms, w.gearbox, w.input, w.at, e.hidden, e.nickname
       FROM leaderboard_weeks w
       JOIN leaderboard_entries e ON e.board = w.board AND e.owner = w.owner
       WHERE w.board = ? AND w.week = ? AND w.owner = ?`,
    ).get(board, week, owner)
  const publicRow = (row, rank) => ({
    rank,
    nickname: row.nickname,
    ms: row.ms,
    gearbox: row.gearbox,
    input: row.input,
    date: date(row.at),
  })
  function transaction(work) {
    db.exec('BEGIN IMMEDIATE')
    try {
      const result = work()
      db.exec('COMMIT')
      return result
    } catch (error) {
      try {
        db.exec('ROLLBACK')
      } catch {}
      throw error
    }
  }

  return {
    // One entry per browser per board, replaced only by a faster lap. The
    // weekly row follows the same rule within the current UTC week.
    submit(
      owner,
      { board: requestedBoard, circuitId = legacyCircuitId, ms, gearbox, input, nickname },
      now = Date.now(),
    ) {
      const board = storageBoard(requestedBoard, circuitId)
      const week = weekStart(now)
      return transaction(() => {
        // The browser owns the name. Only lap entries carry a copy.
        query('rename', 'UPDATE leaderboard_entries SET nickname = ? WHERE owner = ? AND nickname <> ?').run(
          nickname,
          owner,
          nickname,
        )
        let improved
        for (let attempt = 0; ; attempt++) {
          try {
            improved = query(
              'upsertEntry',
              `INSERT INTO leaderboard_entries (id, board, owner, nickname, ms, gearbox, input, at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
               ON CONFLICT (board, owner) DO UPDATE SET ms = excluded.ms, gearbox = excluded.gearbox,
                 input = excluded.input, at = excluded.at
               WHERE excluded.ms < leaderboard_entries.ms`,
            ).run(newId(), board, owner, nickname, ms, gearbox, input, now).changes
            break
          } catch (error) {
            // A clash of random handles is retried. Anything else is real.
            if (attempt > 2 || !/UNIQUE.*\.id\b/.test(error.message)) throw error
          }
        }
        const weekImproved = query(
          'upsertWeek',
          `INSERT INTO leaderboard_weeks VALUES (?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT (board, week, owner) DO UPDATE SET ms = excluded.ms, gearbox = excluded.gearbox,
             input = excluded.input, at = excluded.at
           WHERE excluded.ms < leaderboard_weeks.ms`,
        ).run(board, week, owner, ms, gearbox, input, now).changes
        query('prune', 'DELETE FROM leaderboard_weeks WHERE board = ? AND week < ?').run(
          board,
          week - KEEP_WEEKS * WEEK,
        )
        const entry = entryOf(owner, board)
        const current = weekOf(owner, board, week)
        return {
          board: requestedBoard,
          circuitId,
          best: entry.ms,
          improved: improved > 0,
          rank: entry.hidden ? null : rankOf(entry),
          week: {
            improved: weekImproved > 0,
            best: current.ms,
            rank: entry.hidden ? null : rankOf(current, week),
          },
        }
      })
    },
    // Top entries plus the viewer's own row, even below the top 50.
    board(
      { board: requestedBoard, circuitId = legacyCircuitId, period = 'all', owner, limit = 50 },
      now = Date.now(),
    ) {
      const board = storageBoard(requestedBoard, circuitId)
      const week = weekStart(now)
      const rows =
        period === 'week'
          ? query(
              'topWeek',
              `SELECT e.id, w.ms, w.gearbox, w.input, w.at, e.nickname ${weekly} ORDER BY w.ms, w.at, e.id LIMIT ?`,
            ).all(board, week, limit)
          : query(
              'topAll',
              `SELECT e.id, e.ms, e.gearbox, e.input, e.at, e.nickname ${allTime} ORDER BY e.ms, e.at, e.id LIMIT ?`,
            ).all(board, limit)
      const total =
        period === 'week'
          ? query('countWeek', `SELECT count(*) AS n ${weekly}`).get(board, week).n
          : query('countAll', `SELECT count(*) AS n ${allTime}`).get(board).n
      let you = null
      if (owner) {
        const own = period === 'week' ? weekOf(owner, board, week) : entryOf(owner, board)
        if (own && !own.hidden)
          you = publicRow({ ...own, board }, rankOf({ ...own, board }, period === 'week' ? week : undefined))
      }
      return {
        board: requestedBoard,
        circuitId,
        period,
        week,
        total,
        entries: rows.map((row, i) => publicRow(row, i + 1)),
        you,
      }
    },
    // Owner tools. The handle is not secret, but no public view shows it.
    list({ board, circuitId, hidden } = {}) {
      const key = board === undefined ? null : storageBoard(board, circuitId)
      return query(
        'list',
        `SELECT e.id, e.board, e.nickname, e.ms, e.gearbox, e.input, e.at, e.hidden
         FROM leaderboard_entries e
         WHERE (? IS NULL OR e.board = ?) AND (? IS NULL OR e.hidden = ?)
         ORDER BY e.board, e.ms, e.at, e.id`,
      )
        .all(key, key, hidden === undefined ? null : 1, hidden ? 1 : 0)
        .map((row) => ({ ...row, ...publicBoard(row.board), hidden: row.hidden === 1 }))
        .filter((row) => circuitId === undefined || row.circuitId === circuitId)
    },
    hide(id) {
      return (
        query('hide', 'UPDATE leaderboard_entries SET hidden = 1 WHERE id = ?').run(String(id)).changes > 0
      )
    },
    unhide(id) {
      return (
        query('unhide', 'UPDATE leaderboard_entries SET hidden = 0 WHERE id = ?').run(String(id)).changes > 0
      )
    },
    close() {
      db.close()
    },
  }
}

// The game server's own connection, opened on first use. A missing or
// unwritable volume leaves the leaderboard unavailable and races untouched.
const directory = process.env.PLAYER_DATA_DIR || process.env.RAILWAY_VOLUME_MOUNT_PATH
export const dataFile = directory ? join(directory, 'players.sqlite') : null
let shared
let retryAfter = 0
export function sharedStore() {
  if (!dataFile || Date.now() < retryAfter) return null
  if (!shared) {
    try {
      shared = openStore(dataFile)
    } catch (error) {
      // A lock on the first request must not disable ranking until restart.
      // Reopen only on a later request, never in a timer or busy loop.
      retryAfter = Date.now() + 1000
      console.error('Leaderboard unavailable', error.code)
      return null
    }
  }
  return shared
}
function owned() {
  const store = sharedStore()
  if (!store) throw Error('Leaderboard storage is unavailable')
  return store
}

// For the admin panel (L7). Each call uses the server's connection and throws
// if the volume is unavailable. Entries carry their handle and hidden flag.
export const listEntries = (options) => owned().list(options)
export const hideEntry = (id) => owned().hide(id)
export const unhideEntry = (id) => owned().unhide(id)
