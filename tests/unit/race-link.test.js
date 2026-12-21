import test from 'node:test'
import assert from 'node:assert/strict'
import { raceLink } from '../../src/net/race-link.js'

function start(t) {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 1000 })
  const connections = [],
    received = [],
    lost = []
  let outages = 0
  const original = globalThis.WebSocket
  globalThis.WebSocket = class {
    sent = []
    constructor() {
      connections.push(this)
    }
    open() {
      this.readyState = 1
      this.onopen()
    }
    close(code) {
      this.readyState = 3
      this.onclose({ code })
    }
    receive(data) {
      this.onmessage({ data: JSON.stringify(data) })
    }
    send(text) {
      this.sent.push(JSON.parse(text))
    }
  }
  const link = raceLink(
    'ws://localhost/race',
    { type: 'join', code: 'ABC23' },
    {
      receive: (m, back) => received.push([m, back]),
      interrupted: () => outages++,
      lost: (m) => lost.push(m),
    },
  )
  t.after(() => {
    link.close()
    globalThis.WebSocket = original
  })
  const first = connections[0]
  first.open()
  first.receive({ type: 'lobby', code: 'ABC23', returnKey: 'private' })
  first.receive({ type: 'race', tick: 77 })
  return { connections, received, lost, link, first, outages: () => outages }
}

test('a stalled socket is replaced, without sending stale throttle or using stale packets', (t) => {
  const { connections, received, lost, link, first, outages } = start(t)
  assert.equal(received[0][0].returnKey, undefined)
  t.mock.timers.tick(1750)
  assert.equal(link.ready, true)
  t.mock.timers.tick(50)
  t.mock.timers.tick(1)
  assert.equal(link.recovering, true)
  const next = connections.at(-1)
  next.open()
  assert.deepEqual(next.sent[0], { type: 'resume', code: 'ABC23', returnKey: 'private' })
  link.send('{"type":"input","gas":1}')
  assert.equal(next.sent.length, 1)
  first.receive({ type: 'race', tick: 78 })
  first.close(1006)
  assert.equal(received.length, 2)
  next.receive({ type: 'race', tick: 200 })
  assert.deepEqual(received.at(-1), [{ type: 'race', tick: 200 }, true])
  assert.ok(link.ready && !link.recovering)
  next.receive({ type: 'race', tick: 204, done: true })
  t.mock.timers.tick(12000)
  assert.equal(connections.length, 2)
  assert.equal(outages(), 1)
  assert.deepEqual(lost, [])
})

test('leaving during a dropout cancels recovery', (t) => {
  const { connections, link, first, lost } = start(t)
  first.close(1006)
  link.close()
  t.mock.timers.tick(15000)
  assert.equal(connections.length, 1)
  assert.deepEqual(lost, [])
})

test('silent reconnect attempts stop at the deadline, even if no handshake completes', (t) => {
  const { connections, first, lost, link, outages } = start(t)
  first.close(1006)
  for (let i = 0; i < 135; i++) t.mock.timers.tick(100)
  assert.equal(lost.length, 1)
  assert.equal(outages(), 1)
  assert.equal(link.ready, false)
  assert.equal(link.recovering, false)
  const count = connections.length
  assert.ok(count > 1 && count < 8)
  t.mock.timers.tick(15000)
  assert.equal(connections.length, count)
})

test('an expired return key never enters a retry loop', (t) => {
  const { connections, first, lost } = start(t)
  first.close(1006)
  t.mock.timers.tick(1)
  const next = connections[1]
  next.open()
  next.receive({ type: 'error', message: 'Race seat unavailable.' })
  t.mock.timers.tick(15000)
  assert.equal(lost.length, 1)
  assert.equal(connections.length, 2)
})

test('a superseded connection yields the seat to the new transport', (t) => {
  const { connections, first, lost } = start(t)
  first.close(4002)
  t.mock.timers.tick(15000)
  assert.equal(lost.length, 1)
  assert.equal(connections.length, 1)
})

test('old ticks cannot replace a newer snapshot or keep a stalled connection alive', (t) => {
  const { first, received, link } = start(t)
  const same = { type: 'race', tick: 77, cars: [{ bot: true }] }
  first.receive(same)
  assert.deepEqual(received.at(-1), [same, false])
  t.mock.timers.tick(1700)
  first.receive({ type: 'race', tick: 76 })
  assert.equal(received.length, 3)
  t.mock.timers.tick(100)
  assert.equal(link.recovering, true)
})

test('elapsed frames order a moving jumper while the final lamp holds at -1', (t) => {
  const { first, received } = start(t)
  first.receive({ type: 'lobby', code: 'ABC23' })
  for (const frame of [315, 318, 318, 315, 321])
    first.receive({ type: 'race', phase: 'race', tick: -1, frame })
  assert.deepEqual(
    received.slice(3).map(([m]) => m.frame),
    [315, 318, 318, 321],
  )
})

test('a grid shuffle resets the tick but cannot restore the old phase, even across a rematch', (t) => {
  const { first, received } = start(t)
  const lobby = { type: 'lobby', code: 'ABC23', returnKey: 'private' }
  const qualifying = { type: 'race', phase: 'qualifying', tick: 7000 }
  first.receive(lobby)
  first.receive(qualifying)
  first.receive({ type: 'race', phase: 'lineup', tick: 0 })
  first.receive(qualifying)
  first.receive({ type: 'race', phase: 'race', tick: -312 })
  first.receive({ type: 'race', phase: 'race', tick: -1 })
  first.receive({ type: 'race', phase: 'race', tick: -1 })
  first.receive({ type: 'race', phase: 'lineup', tick: 1 })
  first.receive({ type: 'race', phase: 'race', tick: 8000, done: true })
  first.receive(lobby)
  first.receive(qualifying)
  assert.deepEqual(
    received.slice(3).map(([m]) => m.tick),
    [7000, 0, -312, -1, -1, 8000, undefined, 7000],
  )
})

test('a stale automatic roll cannot repeat after GO, including on the replacement socket', (t) => {
  const { first, connections, received, link } = start(t)
  const lobby = { type: 'lobby', code: 'ABC23', returnKey: 'private' }
  const roll = { type: 'race', phase: 'qualifying', tick: 60 }
  const go = { ...roll, tick: 180 }
  first.receive(lobby)
  first.receive(roll)
  first.receive(go)
  const count = received.length
  first.receive(roll)
  first.close(4001)
  t.mock.timers.tick(1)
  const next = connections[1]
  next.open()
  next.receive(roll)
  assert.equal(received.length, count)
  assert.ok(link.recovering)
  next.receive(go)
  assert.deepEqual(received.at(-1), [go, true])
  next.receive(lobby)
  next.receive(roll)
  assert.deepEqual(received.at(-1), [roll, false])
})

test('resuming after the grid cannot regress into a phase skipped during the outage', (t) => {
  const { first, connections, received, link } = start(t)
  first.receive({ type: 'lobby', code: 'ABC23', returnKey: 'private' })
  first.receive({ type: 'race', phase: 'qualifying', tick: 7000 })
  first.close(4001)
  t.mock.timers.tick(1)
  const next = connections.at(-1)
  next.open()
  const race = { type: 'race', phase: 'race', tick: -300 }
  next.receive(race)
  assert.deepEqual(received.at(-1), [race, true])
  const count = received.length
  t.mock.timers.tick(1700)
  next.receive({ type: 'race', phase: 'lineup', tick: 220 })
  next.receive({ type: 'race', phase: 'qualifying', tick: 7010 })
  assert.equal(received.length, count)
  t.mock.timers.tick(100)
  assert.equal(link.recovering, true)
})
