import test from 'node:test'
import assert from 'node:assert/strict'
import { entry, grid, gridSize } from '../../src/race/roster.js'
import { roomStatus, roomChange, driverLabel, placeTags } from '../../src/ui/player-labels.js'
import { qualifiedEntries } from '../../src/race/qualifying.js'
import { results } from '../../src/ui/interface.js'

const people = Array.from({ length: gridSize }, (_, driver) => entry('seat-' + driver, { driver }))
const [host, guest] = people
const room = (count, fill = true, you = host.id) => ({ players: people.slice(0, count), fill, you })

test('connected people and projected AI match the real grid for every lobby size', () => {
  for (let count = 1; count <= gridSize; count++) {
    for (const fill of [true, false]) {
      const lobby = room(count, fill)
      const { connected, ai } = roomStatus(lobby)
      assert.equal(connected, count + (count === 1 ? ' player' : ' players') + ' connected')
      assert.equal(ai, grid(lobby.players, fill).filter((c) => c.bot).length)
    }
  }
  assert.match(roomStatus(room(1)).hint, /wait for a friend.*start now with AI/)
  assert.match(roomStatus(room(1, false)).hint, /second player/)
  assert.match(roomStatus(room(2)).hint, /Start when/)
  assert.match(roomStatus({ ...room(2, false, guest.id), qualifying: true }).hint, /host to start qualifying/)
})

test('joins, departures and host transfers use seat IDs, never names or positions', () => {
  const changed = { ...room(2, false), qualifying: true, players: [host, { ...guest, driver: 2 }] }
  assert.equal(roomChange(room(1), room(2)).notice, 'Lewis Hamilton joined')
  assert.deepEqual(roomChange(room(2), changed), { notice: '', driverChanged: true })
  assert.deepEqual(roomChange(room(2), room(2, false)), { notice: '', driverChanged: false })
  assert.equal(roomChange(changed, room(1)).notice, 'George Russell left')
  assert.equal(
    roomChange(room(2), { players: [guest], you: guest.id }).notice,
    'Charles Leclerc left · You’re now host',
  )
  assert.equal(
    roomChange(room(2), { ...room(2), players: [host, { ...guest, id: 'replacement' }] }).notice,
    'Lewis Hamilton left · Lewis Hamilton joined',
  )
})

test('a missing qualifier freezes, an AI substitute takes the grid and a returning driver keeps the seat', () => {
  const players = [host, guest]
  const [missing, pole, ai] = grid(players, true)
  Object.assign(missing, { absent: true, bot: true, i: 0 })
  Object.assign(pole, { last: 112, i: 1 })
  Object.assign(ai, { last: 113, i: 2 })
  assert.equal(driverLabel(missing, pole, players), 'Player · Offline')
  const [first, second, third] = qualifiedEntries([missing, pole, ai])
  assert.equal(third.id, host.id)
  assert.deepEqual(
    [first, second, third].map((car) => driverLabel(car, first, players)),
    ['You', 'AI', 'AI sub'],
  )
  third.bot = false
  assert.equal(driverLabel(third, first, players), 'Player')
  assert.equal(driverLabel(first, third, players), 'Player')
  assert.equal(driverLabel(third, host, players), 'You')
  assert.equal(driverLabel(ai, host), 'AI')
})

test('post-flag control changes retain the actual finish, time, penalties and host action', () => {
  const first = { ...guest, finish: 104, penalty: 5, bot: true, resultBot: false }
  const second = { ...host, finish: 115, penalty: 0, bot: false, resultBot: true }
  const state = { cars: [second, first], host: host.id, laps: 1, firstHuman: 104 }
  const html = results(state, second, room(2))
  assert.match(
    html,
    /Lewis Hamilton\s+<small class="identity">Player<\/small><span><strong>\+5 s<\/strong> 1:49.000/,
  )
  assert.match(html, /Charles Leclerc\s+<small class="identity">You · AI sub<\/small><span>1:55.000/)
  assert.match(html, /data-a="again"/)
  assert.doesNotMatch(html, /seat-|returnKey/)
  assert.equal(driverLabel(second, first, people), 'AI sub')
  const dnf = { ...first, finish: 0 }
  assert.match(results({ ...state, cars: [second, dnf] }, second, room(2)), /5 s<\/strong> DNF/)
})

test('seven bunched map tags fit at the line and both edges without overlapping', () => {
  const bounds = [
    [-68, 124],
    [-83, 111],
  ]
  for (const [x, y] of [
    [0, 0],
    [-58, -73],
    [114, 101],
  ]) {
    const markers = people.map((driver, i) => ({ x, y: y - i, driver, rival: i !== 0 }))
    const tags = placeTags(markers, bounds)
    assert.equal(tags.length, 7)
    for (const [i, { u, v }] of tags.entries()) {
      assert.ok(u - 20 >= bounds[0][0] && u + 20 <= bounds[0][1])
      assert.ok(v - 9 >= bounds[1][0] && v + 9 <= bounds[1][1])
      for (const other of tags.slice(i + 1))
        assert.ok(Math.abs(u - other.u) > 40 || Math.abs(v - other.v) > 18)
    }
  }
})
