// Long-running, opt-in race with two or eight WebSocket drivers. No client
// has privileged access. They send only driving controls and resets.
import { WebSocket } from 'ws'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { step } from '../../src/sim/sim.js'
import { driverInput, shiftForSpeed } from '../support/driver.js'
import { officialTime, order } from '../../src/race/race.js'
import { gridSize } from '../../src/race/roster.js'
import { BOX_X, boxStation, HAND_BACK } from '../../src/circuit/pitlane.js'
import { LENGTH } from '../../src/circuit/track.js'
import { pitInput } from '../support/pit-input.js'
import { steeringAxis } from '../../src/ui/controls.js'
import { stickTurn } from '../support/beginner-driver.js'
const fieldSize = process.env.FULL === '1' ? gridSize : 2
const pitStop = process.env.PITS === '1'
const difficulty = process.env.DIFFICULTY
const withAI = Boolean(difficulty) && fieldSize < gridSize
const qualifying = process.env.QUALIFY === '1'
const jump = process.env.JUMP === '1'
if (jump) assert.ok(!qualifying && !pitStop && !withAI && fieldSize === 2, 'Run JUMP=1 on its own')
if (qualifying) assert.ok(withAI && difficulty === 'beginner' && !pitStop, 'Run with DIFFICULTY=beginner')
const laps = pitStop ? 3 : 1
// --mix runs only against an isolated local server with an empty database.
const mix = process.argv.includes('--mix')
if (mix) assert.ok(!jump && !qualifying && !pitStop && !difficulty && fieldSize === 2, 'Run --mix alone')
const fixture = mix && (await (await import('../support/mix-rematch.mjs')).start())
const url = new URL('/race', fixture?.base || process.env.URL || 'http://localhost:5173')
url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:'
const connections = []
async function connect() {
  const ws = new WebSocket(url)
  connections.push(ws)
  await once(ws, 'open')
  const send = (type, fields = {}) => ws.send(JSON.stringify({ type, ...fields }))
  const next = async (type) => {
    const [data] = await once(ws, 'message', { signal: AbortSignal.timeout(12000) })
    const m = JSON.parse(data)
    assert.equal(m.type, type)
    return m
  }
  let delay = Infinity
  for (let n = 0; n < 4; n++) {
    const start = performance.now()
    send('ping', { t: start })
    const ack = await next('pong')
    delay = Math.min(delay, performance.now() - ack.t)
  }
  const predict = Math.min(22, Math.round(delay * 0.06))
  console.log('Connected, round trip', Math.round(delay), 'ms')
  const history = []
  const pitLog = [],
    pitSamples = []
  let resets = 0
  let stuck = 0
  let report = 1200
  const run = (id, owner, manual) =>
    new Promise((resolve, reject) => {
      const timeout = () => reject(new Error('Race timed out'))
      // Separate real-time deadlines for qualifying (including the seven
      // second grid reveal) and the normal race. Both use the server clock.
      let timer = setTimeout(timeout, qualifying ? 210000 : 210000 * laps)
      let lineup,
        start,
        crossedOnRed = false
      const onClose = (code) => {
        clearTimeout(timer)
        reject(new Error('Race connection closed before classification, WebSocket code ' + code))
      }
      ws.once('close', onClose)
      const onPacket = (raw) => {
        const msg = JSON.parse(raw)
        if (msg.type !== 'race') return
        if (difficulty) assert.equal(msg.difficulty, difficulty)
        if (qualifying) {
          assert.equal(msg.aiField, true)
          if (msg.phase === 'lineup') {
            lineup ??= msg
            return
          }
          if (msg.phase === 'race' && !start) {
            start = msg
            history.length = 0
            clearTimeout(timer)
            timer = setTimeout(timeout, 210000 * laps)
          }
        }
        if (msg.done) {
          clearTimeout(timer)
          ws.off('message', onPacket)
          ws.off('close', onClose)
          console.log('Finished with', resets, 'resets')
          resolve({ msg, pitLog, pitSamples, resets, lineup, start })
          return
        }
        if (jump && msg.tick <= 0) {
          const [a, b] = msg.cars
          assert.deepEqual([b.s, b.v, b.penalty, b.reaction], [-12, 0, 0, null])
          assert.equal(msg.firstHuman, 0)
          if (msg.tick < 0) {
            assert.deepEqual([a.lap, a.split, a.finish, a.best], [0, 0, 0, 0])
            if (a.s > 0) crossedOnRed = true
            send('input', { phase: 'race', gas: 1, clutch: owner && msg.tick < -90 })
            return
          }
          assert.ok(crossedOnRed && a.s > 0 && a.v > 0 && a.reaction < 0 && a.penalty === 5)
          assert.ok(a.lap === 1 && a.split === 0 && a.invalid && !a.best && !a.finish)
          start = msg
          if (owner) console.log('Past the line at GO', { s: a.s, v: a.v, reaction: a.reaction })
        }
        if (msg.tick < 0) return
        if (pitStop) {
          const leader = msg.cars[0]
          const status = leader.pitService
            ? 'tyres'
            : leader.pitApproach
              ? 'box'
              : leader.pitServed
                ? 'release'
                : leader.inPits
                  ? 'in'
                  : 'track'
          if (leader.inPits || leader.pitHandover) {
            pitSamples.push([msg.tick, leader.s, leader.d, leader.v, leader.pitService])
            assert.ok(leader.v <= 80 / 3.6 + 0.001 || !leader.inPits)
            assert.equal(leader.hits, 0)
            if (leader.pitService) {
              assert.equal(leader.v, 0)
              assert.equal(leader.d, BOX_X)
              assert.equal(leader.s, LENGTH + boxStation(10))
            }
          }
          if (pitLog.at(-1)?.status !== status) {
            pitLog.push({ status, tick: msg.tick, s: leader.s, wear: leader.wear, penalty: leader.penalty })
            if (id === leader.id) console.log('Pit stop', pitLog.at(-1))
          }
        }
        const car = msg.cars.find((c) => c.id === id)
        if (difficulty === 'hard') {
          assert.equal(car.manual, manual)
          assert.ok(msg.cars.every((c) => !c.bot || !c.manual))
          if (!car.inPits) assert.ok(!car.limiting && !car.pitApproach)
        }
        if (car.finish) return
        const flying = msg.phase === 'qualifying'
        if (flying && owner) {
          // The host deliberately stops to record no time. The guest
          // drives a clean flying lap and moves ahead of all six AI.
          send('input', { phase: msg.phase, brake: 1 })
          return
        }
        // Space the start of the eight scripted laps by half a second.
        // This keeps the clean-lap check distinct from the impact test.
        if (fieldSize === gridSize && msg.tick < car.i * 30) return
        // Leave one lane open at lights-out. The slower client follows the
        // field so that all six AI cars can finish before classification.
        const lateStarter = withAI && owner
        if (lateStarter && msg.tick < 20 * 60) return
        if (car.start === 'grid') {
          send('input', { phase: msg.phase, clutch: true })
          return
        }
        if (!flying && car.i === 0 && msg.tick >= report) {
          report += 1200
          console.log(
            'Race time',
            msg.tick / 60,
            's, distance',
            msg.cars.map((c) => Math.round(c.s)),
          )
        }
        // On Beginner, hold the accelerator and steer with a simulated stick.
        // The host trails the field on a partial trigger so every AI can finish.
        if (difficulty === 'beginner' && !pitStop) {
          const steer = steeringAxis(stickTurn(car))
          send('input', { phase: msg.phase, gas: lateStarter ? 0.5 : 1, steer })
          return
        }
        if (pitStop && car.inPits) {
          // No scripted parking or driving. The server receives neutral
          // controls for the whole visit, including the merge.
          send('input', { phase: msg.phase, steer: 0, gas: 0, brake: 0 })
          history.length = 0
          return
        }
        if (car.v < 3 && car.start === 'away' && !car.repair && !car.inPits) stuck++
        else stuck = 0
        for (let j = 0; j < predict && history.length && !car.inPits; j++) {
          const input = history[Math.max(0, history.length - Math.ceil((predict - j) / 3))]
          step(car, input, 1 / 60, msg)
        }
        const throughPits = pitStop && car.i === 0 && car.s > LENGTH - 594 && car.s < LENGTH
        const control = throughPits
          ? pitInput(car)
          : driverInput(
              car,
              flying ? [] : msg.cars.filter((c) => !c.finish),
              0.05,
              lateStarter && !pitStop ? 'beginner' : undefined,
            )
        if (throughPits && car.manual) control.shift = shiftForSpeed(car)
        if (stuck > 20) {
          control.reset = true
          stuck = 0
          resets++
        }
        history.push(control)
        if (history.length > 10) history.shift()
        send('input', { ...control, phase: msg.phase })
      }
      ws.on('message', onPacket)
    })
  return { send, next, run }
}
try {
  const guests = await Promise.all(Array.from({ length: fieldSize }, connect))
  const owner = guests[0]
  owner.send('create', {
    driver: pitStop ? 20 : 0,
    ...(mix && { mix: { input: 'keyboard', device: 'desktop' } }),
  })
  const { code } = await owner.next('lobby')
  owner.send('settings', { fill: withAI, laps, difficulty, qualifying })
  const settings = await owner.next('lobby')
  if (difficulty) assert.equal(settings.difficulty, difficulty)
  assert.equal(settings.qualifying, qualifying)
  let lobby
  for (let i = 1; i < guests.length; i++) {
    const update = Promise.all(guests.slice(0, i + 1).map((client) => client.next('lobby')))
    guests[i].send('join', {
      code,
      driver: i * 2,
      manual: difficulty === 'hard' && i === 1,
      ...(mix && { reconnect: true, mix: { input: 'touch', device: 'mobile' } }),
    })
    lobby = await update
    for (const peer of lobby) {
      assert.deepEqual(peer.players, lobby[0].players)
      assert.equal(peer.difficulty, settings.difficulty)
    }
  }
  assert.equal(new Set(lobby.map((peer) => peer.you)).size, fieldSize)
  if (fieldSize === gridSize) {
    const extra = await connect()
    extra.send('join', { code })
    assert.match((await extra.next('error')).message, /full/)
    console.log('All eight seats reserved. Extra client rejected.')
  }
  // Start on the original connection, then reclaim the same seat before
  // lights-out. The replacement sends no mix and must keep the first one.
  const original = guests[1]
  if (mix) guests[1] = await connect()
  const firstGrid = mix && original.next('race')
  const finish = Promise.all(
    guests.map((client, i) => client.run(lobby[i].you, i === 0, lobby[i].players[i].manual)),
  )
  owner.send('start')
  if (mix) {
    await firstGrid
    guests[1].send('resume', { code, returnKey: lobby[1].returnKey })
  }
  const results = await finish
  const result = results[0]
  const one = result.msg
  for (const peer of results) {
    assert.deepEqual(peer.msg, one)
    assert.deepEqual(peer.pitLog, result.pitLog)
    assert.deepEqual(peer.pitSamples, result.pitSamples)
    assert.equal(peer.resets, 0)
    assert.deepEqual(peer.lineup, result.lineup)
    assert.deepEqual(peer.start, result.start)
  }
  if (qualifying) {
    const { lineup, start } = result
    assert.equal(lineup.tick, 0)
    assert.equal(start.tick, -312)
    assert.equal(lineup.host, lobby[0].you)
    assert.equal(start.host, lobby[0].you)
    assert.equal(start.cars[0].id, lobby[1].you)
    assert.equal(start.cars[7].id, lobby[0].you)
    assert.deepEqual(start.cars[7].qualifying, { time: 0, invalid: false })
    assert.ok(start.cars[0].qualifying.time > 90)
    for (const c of start.cars.slice(1, 7)) {
      assert.ok(c.bot && !c.qualifying.invalid && c.qualifying.time > 125 && c.qualifying.time < 140)
      assert.ok(c.qualifying.time >= start.cars[c.i - 1].qualifying.time)
      // Verify actual pace after the fresh grid as well as the packet's
      // difficulty label. Beginner's clear standing lap takes over 130 s.
      assert.ok(one.cars[c.i].finish > 130)
    }
    for (const [i, car] of start.cars.entries()) {
      assert.equal(car.s, -5 - 7 * i)
      assert.equal(car.id, lineup.cars[i].id)
      assert.equal(car.id, one.cars[i].id)
      assert.equal(one.cars[i].penalty, 0)
      assert.deepEqual(car.qualifying, one.cars[i].qualifying)
    }
    console.log(
      'Both clients agree on the Beginner grid, guest on pole and host P8',
      start.cars.map((c) => c.qualifying.time),
    )
  }
  if (pitStop) {
    assert.deepEqual(
      result.pitLog.map((p) => p.status),
      ['track', 'in', 'box', 'tyres', 'release', 'track'],
    )
    assert.equal(result.pitLog[4].tick - result.pitLog[3].tick, 159)
    assert.ok(result.pitLog.at(-1).s >= LENGTH + HAND_BACK)
    assert.equal(result.pitLog.at(-2).wear, 0)
    console.log('Both clients agreed on', result.pitSamples.length, 'pit and handover snapshots')
    assert.ok(result.pitLog[2].wear > 0.1)
    assert.equal(result.pitLog.at(-1).penalty, 0)
  }
  assert.equal(one.cars.length, withAI ? gridSize : fieldSize)
  assert.equal(one.cars.filter((c) => !c.bot).length, fieldSize)
  if (jump) {
    const [a, b] = one.cars
    assert.ok(result.start && a.s >= LENGTH && a.finish > 90 && !a.best && a.penalty === 5)
    assert.ok(b.best > 0 && !b.penalty && a.finish < b.finish)
    assert.equal(officialTime(a), a.finish + 5)
    assert.equal(one.cars.slice().sort(order)[0].id, b.id)
    console.log('First across the line, second on time', { finish: a.finish, official: officialTime(a) })
  } else assert.ok(one.cars.every((c) => c.finish > 0 && c.best > 0 && !c.penalty))
  const rematch = Promise.all(guests.map((client) => client.next('lobby')))
  owner.send('again')
  const next = await rematch
  if (mix) {
    // Each accepted rematch rotates the private return key.
    assert.ok(next[1].returnKey && next[1].returnKey !== lobby[1].returnKey)
    lobby[1] = { ...lobby[1], returnKey: next[1].returnKey }
  }
  for (let i = 0; i < next.length; i++) assert.deepEqual(next[i], lobby[i])
  if (mix) {
    fixture.check(1)
    const restarted = Promise.all(guests.map((client) => client.next('race')))
    owner.send('start')
    owner.send('start')
    for (const state of await restarted) assert.equal(state.done, false)
    fixture.check(2)
    console.log('Reconnected guest, completed race and accepted rematch counted exactly once each')
  }
  if (difficulty === 'hard') {
    const updated = Promise.all(guests.map((client) => client.next('lobby')))
    owner.send('settings', { difficulty: 'intermediate' })
    for (const room of await updated) assert.deepEqual(room.players, lobby[0].players)
    const restarted = Promise.all(guests.map((client) => client.next('race')))
    owner.send('start')
    for (const state of await restarted) {
      assert.equal(state.difficulty, 'intermediate')
      assert.deepEqual(
        state.cars.slice(0, 2).map((c) => c.manual),
        [false, true],
      )
    }
    console.log('Automatic and Manual choices carried over to Intermediate')
  }
  console.log(
    'Identical results and rematch rooms. Race times in seconds',
    one.cars.sort(order).map(officialTime),
  )
} finally {
  for (const ws of connections) ws.close()
  if (mix) await fixture.stop()
}
