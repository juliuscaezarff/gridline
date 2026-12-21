import test from 'node:test'
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { openStats, slotOf, SLOT } from '../../server/stats.js'
import { byDay, dayKey, lastDays } from '../../server/admin/public/days.js'

function temp(t) {
  const dir = mkdtempSync(join(tmpdir(), 'rgp-stats-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  return join(dir, 'players.sqlite')
}
const quiet = () => {}
const at = (iso) => Date.parse(iso)

test('slots are half-hour UTC starts', () => {
  assert.equal(SLOT, 1800000)
  assert.equal(slotOf(at('2026-12-16T18:29:59.999Z')), '2026-12-16T18:00Z')
  assert.equal(slotOf(at('2026-12-16T18:30:00.000Z')), '2026-12-16T18:30Z')
  assert.equal(slotOf(at('2026-12-31T23:59:59.000Z')), '2026-12-31T23:30Z')
})

test('counts and peaks aggregate per slot and survive reopening', (t) => {
  const file = temp(t)
  const before = Date.now()
  let store = openStats(file, { log: quiet })
  assert.ok(store.enabled)
  assert.ok(store.since >= before - 1000 && store.since <= Date.now())
  const since = store.since
  for (const time of ['2026-12-16T18:05Z', '2026-12-16T18:29Z', '2026-12-16T18:30Z'])
    assert.equal(store.bump('races.solo', 1, at(time)), true)
  assert.equal(store.bump('players', 3, at('2026-12-16T18:10Z')), true)
  for (const value of [3, 7, 5])
    assert.equal(store.peak('peak.connections', value, at('2026-12-16T18:15Z')), true)
  store.close()
  store = openStats(file, { log: quiet })
  assert.equal(store.since, since, 'tracking keeps its first start time')
  store.bump('races.solo', 1, at('2026-12-16T18:45Z'))
  const series = store.series(
    ['races.solo', 'players', 'peak.connections', 'races.online'],
    at('2026-12-16T18:00Z'),
    at('2026-12-16T19:00Z'),
  )
  assert.deepEqual(series, {
    'races.solo': [
      [at('2026-12-16T18:00Z'), 2],
      [at('2026-12-16T18:30Z'), 2],
    ],
    players: [[at('2026-12-16T18:00Z'), 3]],
    'peak.connections': [[at('2026-12-16T18:00Z'), 7]],
    'races.online': [],
  })
  // The range includes the slot holding `to` and stops before the next one.
  assert.deepEqual(store.series(['races.solo'], at('2026-12-16T18:30Z'), at('2026-12-16T18:31Z')), {
    'races.solo': [[at('2026-12-16T18:30Z'), 2]],
  })
  store.close()
})

test('a metric keeps one rule: counts never take peaks and peaks never add up', (t) => {
  const store = openStats(temp(t), { log: quiet })
  assert.equal(store.bump('peak.connections'), false)
  assert.equal(store.peak('races.solo', 4), false)
  for (const bad of ['', 'Races', 'races solo', 'races..solo', '1races', 'x'.repeat(65), 7, null])
    assert.equal(store.bump(bad), false, String(bad))
  for (const amount of [0, -1, 1.5, NaN, '2'])
    assert.equal(store.bump('players', amount), false, String(amount))
  assert.equal(store.peak('peak.rooms', -1), false)
  assert.equal(store.peak('peak.rooms', 0), true)
  assert.deepEqual(store.series(['peak.connections', 'races.solo', 'players'], 0), {
    'peak.connections': [],
    'races.solo': [],
    players: [],
  })
  store.close()
})

test('a missing volume or a locked database drops counts without throwing', (t) => {
  const missing = openStats(join(temp(t), '..', 'missing', 'players.sqlite'), { log: quiet })
  assert.equal(missing.enabled, false)
  assert.equal(missing.bump('players'), false)
  assert.equal(missing.peak('peak.rooms', 2), false)
  assert.equal(missing.series(['players'], 0), null)

  const file = temp(t)
  const store = openStats(file, { log: quiet })
  const other = new DatabaseSync(file)
  other.exec('BEGIN EXCLUSIVE')
  const started = performance.now()
  assert.equal(store.bump('races.online'), false)
  assert.ok(performance.now() - started < 100, 'a locked database never stalls the caller')
  other.exec('ROLLBACK')
  other.close()
  assert.equal(store.bump('races.online'), true)
  store.close()
})

test('a stats table from another version turns trends off instead of throwing', (t) => {
  for (const schema of [
    'CREATE TABLE stats_slots (x)',
    "CREATE TABLE stats_notes (key TEXT PRIMARY KEY, value TEXT); INSERT INTO stats_notes VALUES ('since', NULL)",
    'CREATE VIEW stats_slots AS SELECT 1 AS slot',
  ]) {
    const file = temp(t)
    const db = new DatabaseSync(file)
    db.exec(schema)
    db.close()
    const logged = []
    let store
    assert.doesNotThrow(() => (store = openStats(file, { log: (...args) => logged.push(args) })), schema)
    assert.equal(store.enabled, false, schema)
    assert.equal(store.bump('players'), false)
    assert.equal(store.series(['players'], 0), null)
    assert.equal(logged[0][0], 'Trend stats disabled')
  }
})

test('slots group into calendar days in the viewer timezone', () => {
  const ist = 'Asia/Kolkata'
  // IST midnight is 18:30 UTC, exactly on a slot boundary.
  assert.equal(dayKey(at('2026-12-16T18:29:59Z'), ist), '2026-12-16')
  assert.equal(dayKey(at('2026-12-16T18:30:00Z'), ist), '2026-12-17')
  const rows = [
    [at('2026-12-16T18:00Z'), 2],
    [at('2026-12-16T18:30Z'), 5],
    [at('2026-12-17T03:00Z'), 1],
  ]
  assert.deepEqual(byDay('races.solo', rows, ist), { '2026-12-16': 2, '2026-12-17': 6 })
  assert.deepEqual(byDay('races.solo', rows, 'UTC'), { '2026-12-16': 7, '2026-12-17': 1 })
  assert.deepEqual(byDay('peak.connections', rows, ist), { '2026-12-16': 2, '2026-12-17': 5 })
  assert.deepEqual(byDay('players', undefined, ist), {})
  assert.deepEqual(lastDays(3, at('2026-12-16T18:30Z'), ist), ['2026-12-15', '2026-12-16', '2026-12-17'])
  assert.deepEqual(lastDays(2, at('2027-03-01T01:00Z'), 'UTC'), ['2027-02-28', '2027-03-01'])
  // A daylight-saving change still yields whole calendar days.
  assert.deepEqual(lastDays(3, at('2026-03-09T12:00Z'), 'America/New_York'), [
    '2026-03-07',
    '2026-03-08',
    '2026-03-09',
  ])
  assert.equal(lastDays(30, Date.now(), ist).length, 30)
})
