import { DatabaseSync } from 'node:sqlite'
import { deployment, row, date } from './railway-traffic.js'

const day = 86400000
export const midnight = Date.parse('2026-04-04T00:00:00+05:30')
export const since = midnight + 3600123
export const trends = since + 2400000
export const now = midnight + 4 * 3600000
const played = { path: '/api/played', method: 'POST', httpStatus: 204 }
const raced = { ...played, path: '/api/raced' }

export function fixture() {
  const overlap = row(9, midnight - 1, played)
  const prior = [
    row(1, midnight - 3 * day + 1),
    row(2, midnight - 3 * day + 100, played),
    row(3, midnight - 3 * day + 101, played),
    // April 2 is a covered zero. No activity on the service that day.
    row(4, midnight - 500),
    row(5, midnight - 402, { ...played, method: 'GET' }),
    row(6, midnight - 401, { ...played, httpStatus: 400 }),
    row(7, midnight - 400, { ...played, path: '/api/played/extra' }),
    row(8, midnight - 301, raced),
    overlap,
  ]
  const current = [
    overlap,
    row(10, midnight, played),
    row(11, midnight + 2, { ...played, path: '/api/played?private-query' }),
    row(12, midnight + 3, { path: '/race', httpStatus: 101 }),
    row(13, since - 1, { ...played, timestamp: date(since - 1).replace('Z', '999999Z') }),
    row(14, since, { ...played, timestamp: date(since) }),
    row(15, since + 1, raced),
    row(16, trends - 1, raced),
    row(17, trends, { ...raced, timestamp: date(trends) }),
    row(18, trends + 1, played),
    row(19, trends + 2),
    row(20, trends + 3, { ...played, httpStatus: 503 }),
  ]
  return {
    deployments: [
      deployment('current', midnight - 100),
      deployment('prior', midnight - 3 * day - 2000, midnight),
    ],
    logs: { prior, current },
  }
}
export function seed(file) {
  const db = new DatabaseSync(file)
  db.exec(`CREATE TABLE race_notes (key TEXT PRIMARY KEY, value TEXT NOT NULL);
    CREATE TABLE stats_notes (key TEXT PRIMARY KEY, value TEXT NOT NULL);
    CREATE TABLE races (kind TEXT PRIMARY KEY, total INTEGER NOT NULL);
    INSERT INTO race_notes VALUES ('since', '${date(since)}'), ('baseline','7');
    INSERT INTO stats_notes VALUES ('since', '${date(trends)}');
    INSERT INTO races VALUES ('solo',3),('practice',4),('online',2);`)
  db.close()
}
