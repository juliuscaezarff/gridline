// Two ordinary clients in one local team. Qualifying runs out on idle,
// then both drive to pit entry using only the public input protocol.
import { WebSocket } from 'ws'
import { once, on } from 'node:events'
import assert from 'node:assert/strict'
import { driverInput, shiftForSpeed } from '../support/driver.js'
import { pitInput } from '../support/pit-input.js'
import { LENGTH } from '../../src/circuit/track.js'
import { HAND_BACK, BOX_X, boxStation } from '../../src/circuit/pitlane.js'

const url = new URL('/race', process.env.URL || 'http://localhost:5173')
assert.ok(['localhost', '127.0.0.1'].includes(url.hostname), 'Local room only')
url.protocol = 'ws:'
const sockets = []
const signal = AbortSignal.timeout(270000)
async function connect() {
  const ws = new WebSocket(url)
  sockets.push(ws)
  const stream = on(ws, 'message', { signal, close: ['close'] })
  await once(ws, 'open', { signal })
  return {
    send: (type, fields) => ws.send(JSON.stringify({ type, ...fields })),
    drop: () => ws.terminate(),
    async next(type = 'race') {
      const packet = await stream.next()
      assert.ok(!packet.done)
      const data = JSON.parse(packet.value[0])
      assert.equal(data.type, type)
      return data
    },
  }
}

try {
  let host = await connect()
  const guest = await connect()
  host.send('create', { driver: 20, manual: true, reconnect: true })
  const { code, you, returnKey } = await host.next('lobby')
  host.send('settings', { fill: false, difficulty: 'hard', qualifying: true, laps: 3 })
  await host.next('lobby')
  guest.send('join', { code, driver: 21, manual: true })
  const lobby = await host.next('lobby')
  assert.deepEqual(lobby.players, (await guest.next('lobby')).players)
  host.send('start')
  let lineup = false,
    queued = false,
    compared = 0
  const stages = ['pitApproach', 'pitService', 'pitServed']
  const stops = [{}, {}]
  const acknowledgements = new Set()
  while (true) {
    let [msg, peer] = await Promise.all([host.next(), guest.next()])
    assert.deepEqual(msg, peer)
    assert.equal(msg.host, you)
    assert.equal(msg.difficulty, 'hard')
    if (msg.phase === 'qualifying') {
      for (const client of [host, guest]) client.send('input', { phase: msg.phase, brake: 1 })
      continue
    }
    if (msg.phase === 'lineup') {
      assert.ok(msg.cars.every((c) => !c.qualifying.time && !c.inPits && !c.pitService))
      lineup = true
      continue
    }
    assert.ok(lineup && msg.phase === 'race' && !msg.done)
    if (msg.tick < 0) continue
    // Record the common 20 Hz sample before taking a socket offline.
    // The first sample after resuming can fall between normal broadcasts.
    for (const c of msg.cars) {
      const stop = stops[c.i]
      if (c.pitService) {
        assert.deepEqual([c.s, c.d, c.v], [LENGTH + boxStation(10), BOX_X, 0])
        assert.ok(!stop.release)
        stop.start ??= msg.tick
        stop.last = msg.tick
      }
      if (c.pitServed) stop.release ??= msg.tick
    }
    const lead = msg.cars[0]
    if (stages.length && lead[stages[0]]) {
      const stage = stages.shift()
      const before = lead.s
      host.drop()
      do msg = await guest.next()
      while (!msg.cars[0].bot)
      assert.deepEqual(
        msg.cars.map((c) => c.manual),
        [false, true],
      )
      const until = msg.tick + 9
      while (msg.tick < until) msg = await guest.next()
      assert.ok(msg.cars[0].inPits && msg.cars[0][stage])
      host = await connect()
      host.send('resume', { code, returnKey })
      msg = await host.next()
      do peer = await guest.next()
      while (peer.host !== you)
      assert.deepEqual(msg, peer)
      const c = msg.cars[0]
      assert.ok(!c.bot && c.manual && c[stage] && c.s >= before)
      console.log(
        'Hard reconnected during',
        stage,
        'tick',
        msg.tick,
        'distance',
        c.s,
        'remaining',
        c.pitService,
      )
    }
    if (msg.cars.some((c) => c.inPits)) compared++
    const [a, b] = msg.cars
    if (b.inPits && b.inputId && b.heldFor) acknowledgements.add(b.inputId)
    assert.ok(a.s > b.s && (a.s - b.s > 5.15 || Math.abs(a.d - b.d) > 2.05))
    if (a.pitService && !b.v && b.inPits && b.d > 22) queued = true
    for (const c of msg.cars) {
      const client = c.i ? guest : host
      const stop = stops[c.i]
      assert.ok(!c.hits && !c.repair && !c.penalty && c.manual && !c.wrecked)
      if (msg.tick < c.i * 54) continue
      if (c.start === 'grid') {
        client.send('input', { phase: 'race', clutch: true })
        continue
      }
      let input
      if (c.inPits) {
        // The first driver sends nothing after a single neutral packet.
        // The teammate keeps fighting the automatic drive on every tick.
        if (!c.i && stop.entered) continue
        stop.entered ??= msg.tick
        input = c.i ? { steer: 1, brake: 1, gas: 1, shift: 1, reset: true } : {}
      } else if (stop.entered) {
        if (!stop.back) {
          assert.ok(c.pitHandover && c.s >= LENGTH + HAND_BACK && c.gear === 1)
          stop.back = msg.tick
        }
        if (c.gear === 2 && c.throttle > 0.4 && c.steer < 0) stop.manual = true
        input = stop.manual
          ? driverInput(c, msg.cars, 0.05)
          : { gas: 1, steer: -0.08, shift: c.gear === 1 ? 1 : 0 }
      } else if (c.s > LENGTH - 594) {
        input = { ...pitInput(c), shift: shiftForSpeed(c) }
      } else input = driverInput(c, msg.cars, 0.05)
      client.send('input', { phase: 'race', inputId: msg.frame + 1, ...input })
    }
    if (stops.every((s) => s.manual)) break
  }
  assert.ok(queued && !stages.length)
  // The server acknowledges continuous inputs all the way down the lane,
  // even while ignoring attempts to steer, recover or shift.
  assert.ok(acknowledgements.size > 700)
  console.log('Distinct teammate inputs acknowledged in the lane', acknowledgements.size)
  assert.ok(stops[1].start > stops[0].release)
  for (const stop of stops) assert.equal(stop.release - stop.start, 159)
  console.log(
    'Matched',
    compared,
    'shared pit snapshots including a queued teammate, three returns and manual exits',
    stops,
  )
} finally {
  for (const ws of sockets) ws.close()
}
