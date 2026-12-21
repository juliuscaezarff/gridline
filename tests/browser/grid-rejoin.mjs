// Eight ordinary connections using the browser transport and input history.
// A deliberate interruption on the straight exercises an in-race seat return.
import { WebSocket } from 'ws'
import assert from 'node:assert/strict'
import { raceLink } from '../../src/net/race-link.js'
import { controlHistory } from '../../src/net/prediction.js'
import { botInput } from '../../src/sim/sim.js'
import { gridSize } from '../../src/race/roster.js'
import { setTimeout as delay } from 'node:timers/promises'
const url = new URL('/race', process.env.URL || 'http://localhost:5173')
url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:'
const clients = []
let failure,
  dropped = false,
  milestone = 0
const sockets = []
globalThis.WebSocket = class extends WebSocket {
  constructor(...args) {
    super(...args)
    // Browser-style close notification is handled by raceLink, including
    // failed handshakes, which Node's ws also reports as an error event.
    this.on('error', (err) => console.warn('Transport error', err.code || err.name))
    sockets.push(this)
  }
}
async function until(ready, ms = 14000) {
  const start = performance.now()
  while (!ready()) {
    if (failure) throw failure
    if (performance.now() - start >= ms) throw new Error('Timed out waiting for race progress')
    await delay(25)
  }
}
function connect(i, code) {
  const history = controlHistory()
  const client = { returns: 0, repairs: 0, lastRequest: -Infinity, stalled: 0 }
  clients.push(client)
  const initial = { type: i ? 'join' : 'create', code, driver: i * 2, setup: 1 }
  client.link = raceLink(url, initial, {
    interrupted: () => history.clear(),
    lost: (message) => {
      failure = new Error('Driver ' + i + ' · ' + message)
    },
    receive(m, returned) {
      if (m.type === 'error') failure = new Error(m.message)
      if (m.type === 'lobby') {
        client.lobby = m
        return
      }
      if (m.type !== 'race') return
      if (returned) client.returns++
      if (m.done) {
        client.finish = m
        return
      }
      const car = m.cars[i]
      if (car.id !== client.lobby.you) failure = new Error('Incorrect seat')
      if (i === 0 && m.tick >= milestone) {
        console.log(
          'Time',
          Math.round(m.tick / 60),
          's. Progress',
          m.cars.map((c) => Math.round(c.s)).join(' '),
        )
        milestone += 1800
      }
      if (!dropped && i === 2 && m.tick > 360) {
        dropped = true
        client.socket.terminate()
        return
      }
      if (car.finish || m.tick < i * 45 || car.repair) return
      if (car.start === 'grid') {
        client.send('input', { clutch: true, inputId: history.record({}, performance.now()) })
        return
      }
      // A stranded driver must request a real, timed repair. The lap stays
      // invalid and the server retains all damage until that work finishes.
      client.stalled = car.start === 'away' && car.v < 2 && !car.inPits ? client.stalled + 1 : 0
      if ((car.wrecked || client.stalled > 24) && m.tick - client.lastRequest >= 120) {
        console.log('Driver', i, 'requested recovery at', Math.round(car.s), 'm after', car.hits, 'impacts')
        client.lastRequest = m.tick
        client.stalled = 0
        client.repairs++
        client.send('input', { reset: true })
        return
      }
      const { pose } = history.replay(car, performance.now(), 0)
      const rivals = m.cars.filter((c) => c.id !== car.id && !c.finish)
      const control = botInput(pose, rivals, 0.05)
      // Brake with headroom for round-trip jitter.
      const cautious = botInput({ ...pose, v: pose.v * 1.1 }, rivals, 0.08)
      control.gas = Math.min(control.gas, cautious.gas)
      control.brake = Math.max(control.brake, cautious.brake)
      client.send('input', { ...control, inputId: history.record(control, performance.now()) })
    },
  })
  client.socket = sockets.at(-1)
  client.send = (type, fields) => client.link.send(JSON.stringify({ type, ...fields }))
  return client
}
try {
  const host = connect(0)
  await until(() => host.lobby)
  const code = host.lobby.code
  host.send('settings', { fill: false, laps: 1 })
  await until(() => !host.lobby.fill)
  for (let i = 1; i < gridSize; i++) {
    connect(i, code)
    await until(() => clients.every((c) => c.lobby?.players.length === i + 1))
  }
  const original = clients.map((c) => c.lobby)
  host.send('start')
  await until(() => clients.every((c) => c.finish), 240000)
  const outcome = host.finish
  console.log(
    'Finish times',
    outcome.cars.map((c) => c.finish),
    'best laps',
    outcome.cars.map((c) => c.best),
  )
  console.log(
    'Seat returns',
    clients.map((c) => c.returns),
  )
  assert.ok(dropped && clients[2].returns > 0)
  for (const [i, c] of clients.entries()) if (c.repairs) assert.equal(outcome.cars[i].best, 0)
  for (const c of clients) assert.deepEqual(c.finish, outcome)
  assert.ok(outcome.cars.every((c, i) => c.id === original[i].you && !c.bot && c.finish > 0 && !c.penalty))
  host.send('again')
  await until(() => clients.every((c, i) => c.lobby !== original[i]))
  assert.deepEqual(
    clients.map((c) => c.lobby),
    original,
  )
  console.log('All eight seats, race results and rematch rooms match after reconnecting.')
} finally {
  for (const c of clients) c.link.close()
}
