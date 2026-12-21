import test from 'node:test'
import assert from 'node:assert/strict'
import { byDay, coverage } from '../../server/admin/public/days.js'

const ist = 'Asia/Kolkata'
const now = Date.parse('2026-01-03T11:17Z')
const start = Date.parse('2025-12-31T18:30Z')

test('range separates earlier dates, a partial first day, a whole day and today in local time', () => {
  const from = start + 1
  assert.deepEqual(coverage(4, now, from, ist), [
    { key: '2025-12-31', tracked: false, partial: false, from: null, to: null },
    { key: '2026-01-01', tracked: true, partial: true, from, to: null },
    { key: '2026-01-02', tracked: true, partial: false, from: null, to: null },
    { key: '2026-01-03', tracked: true, partial: true, from: null, to: now },
  ])
  assert.equal(coverage(3, now, start, ist)[0].partial, false)
  assert.equal(coverage(2, now, from, ist)[0].partial, false)
  assert.deepEqual(
    coverage(30, now, now - 1, ist).filter((d) => d.tracked),
    [{ key: '2026-01-03', tracked: true, partial: true, from: now - 1, to: now }],
  )
})

test('unknown or future start cannot imply tracked zeroes', () => {
  for (const since of [null, NaN, undefined, now + 1]) {
    assert.ok(coverage(7, now, since, ist).every((d) => !d.tracked && !d.partial))
  }
})

test('the first half hour can cross midnight in a quarter-hour zone without losing a start', () => {
  const zone = 'Asia/Kathmandu'
  const midnight = Date.parse('2026-01-03T00:00:00+05:45')
  const since = midnight + 2 * 60000
  const slot = midnight - 15 * 60000
  const rows = [
    [slot - 1800000, 3], // Before the optional mix start. Keep its original day.
    [slot, 1], // A start at 00:07 in the 23:45–00:15 slot.
    [slot + 86400000, 4], // The next night's slot still uses its start day.
  ]
  const days = coverage(2, midnight + 10 * 60000, since, zone)
  assert.equal(days[0].tracked, false)
  assert.equal(days[1].from, since)
  assert.equal(byDay('races.solo', [rows[1]], zone, since)[days[1].key], 1)
  assert.deepEqual(byDay('mix.solo.difficulty.hard', rows, zone, since), {
    '2026-01-02': 3,
    '2026-01-03': 5,
  })
  assert.deepEqual(byDay('peak.site', rows, zone, since), { '2026-01-02': 3, '2026-01-03': 4 })
})

test('the 23-hour spring day counts as a full day when tracking began at local midnight', () => {
  const days = coverage(
    2,
    Date.parse('2026-03-09T04:05Z'),
    Date.parse('2026-03-08T05:00Z'),
    'America/New_York',
  )
  assert.deepEqual(
    days.map(({ key, partial }) => [key, partial]),
    [
      ['2026-03-08', false],
      ['2026-03-09', true],
    ],
  )
})
