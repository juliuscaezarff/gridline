import test from 'node:test'
import assert from 'node:assert/strict'
import { BOARDS, FLOOR_MS, checkLap } from '../../server/leaderboard-rules.js'

import { weekStart } from '../../src/net/leaderboard-week.js'

const lap = (fields = {}) => ({
  board: 'intermediate',
  ms: 118234,
  invalid: false,
  gearbox: 'automatic',
  input: 'keyboard',
  nickname: 'Fast Driver',
  ...fields,
})

test('the three boards are the game difficulties', () => {
  assert.deepEqual(BOARDS, ['beginner', 'intermediate', 'hard'])
})

test('a valid lap passes with its tags', () => {
  assert.deepEqual(checkLap(lap()), {
    ok: true,
    circuitId: 'sepang',
    board: 'intermediate',
    ms: 118234,
    gearbox: 'automatic',
    input: 'keyboard',
    nickname: 'Fast Driver',
  })
  assert.equal(checkLap(lap({ board: 'beginner', ms: FLOOR_MS.beginner })).ok, true)
})

test('laps below the floor, invalid laps and unknown boards are rejected', () => {
  const reason = (fields) => checkLap(lap(fields)).error
  assert.equal(reason({ ms: FLOOR_MS.intermediate - 1 }), 'too-fast')
  assert.equal(reason({ board: 'hard', ms: 60000 }), 'too-fast')
  assert.equal(reason({ board: 'beginner', ms: FLOOR_MS.beginner - 1 }), 'too-fast')
  for (const invalid of [true, undefined, 0, 'false', null]) assert.equal(reason({ invalid }), 'invalid-lap')
  for (const board of ['expert', 'Hard', '', undefined, 'constructor', '__proto__', ['hard']])
    assert.equal(reason({ board }), 'board', String(board))
  for (const ms of [118234.5, '118234', NaN, Infinity, -1, 0, 20 * 60 * 1000 + 1, null])
    assert.equal(reason({ ms }), 'time', String(ms))
  assert.equal(reason({ gearbox: 'cvt' }), 'tags')
  assert.equal(reason({ input: 'wheel' }), 'tags')
  assert.equal(checkLap(null).error, 'body')
  assert.equal(checkLap([]).error, 'body')
})

test('lap submissions use the same driver name rules as online play', () => {
  for (const [raw, expected] of [
    ['  Max   Power  ', 'Max Power'],
    ['Ｓｅｎｎａ', 'Senna'],
    ['Kimi_7', 'Kimi_7'],
    ["O'Neil-Ré.2", "O'Neil-Ré.2"],
    ['Pérez'.normalize('NFD'), 'Pérez'],
    ['周冠宇', '周冠宇'],
    ['Ли', 'Ли'],
    ['Scunthorpe', 'Scunthorpe'],
    ['Hancock', 'Hancock'],
  ])
    assert.equal(checkLap(lap({ nickname: raw })).nickname, expected)
  for (const nickname of [
    null,
    undefined,
    42,
    'a',
    ' ',
    'A'.repeat(17),
    '<script>',
    'Max\u202eRTL',
    'Zero\u200bWidth',
    '-Leading',
    'Emoji 🏎',
    'Sh1t driver',
    'Fuck Off',
    'nazi',
  ])
    assert.equal(checkLap(lap({ nickname })).error, 'nickname', String(nickname))
})

test('weeks start on Monday at 00:00 UTC', () => {
  const monday = Date.UTC(2026, 11, 14)
  assert.equal(weekStart(monday), monday)
  assert.equal(weekStart(Date.UTC(2026, 11, 20, 23, 59, 59, 999)), monday)
  assert.equal(weekStart(Date.UTC(2026, 11, 21)), Date.UTC(2026, 11, 21))
  assert.equal(weekStart(Date.UTC(2026, 11, 16, 12)), monday)
  assert.equal(weekStart(Date.UTC(2027, 0, 1)), Date.UTC(2026, 11, 28))
})

test('the shared view names the same boards as the game', async () => {
  const { difficulties } = await import('../../src/race/difficulty.js')
  const { boards, boardName } = await import('../../src/ui/leaderboard-view.js')
  assert.deepEqual(boards, BOARDS)
  for (const board of BOARDS) assert.equal(boardName(board), difficulties[board].name)
  assert.equal(boardName('constructor'), '')
})
