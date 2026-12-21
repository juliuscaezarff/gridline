import assert from 'node:assert/strict'
import test from 'node:test'
import { controlHistory } from '../../src/net/prediction.js'
import { DT, play, race } from '../../src/race/race.js'
import { makeCar, step, wheelSurface } from '../../src/sim/sim.js'
import { sample } from '../../src/circuit/track.js'

const power = { gas: 1, brake: 0, steer: 0 }
const trap = { s: 365, d: -40, lap: 1, start: 'away' }
const wheels = (c) => [0, 1, 2, 3].map((i) => wheelSurface(c, i))

test('three seconds of power gets moving in gravel but leaves a large gap to asphalt', (t) => {
  function pull(position, input, surface) {
    const c = { ...makeCar(0), ...position }
    let travel = 0
    assert.ok(wheels(c).every((w) => w === surface))
    for (let tick = 1; tick <= 180; tick++) {
      const v = c.v
      step(c, input, DT)
      travel += ((v + c.v) * DT) / 2
      assert.ok(wheels(c).every((w) => w === surface))
      if (tick % 60 === 0)
        t.diagnostic(
          `${surface} at ${position.s} m, ${tick * DT} s, ${(c.v * 3.6).toFixed(2)} km/h, ${travel.toFixed(2)} m`,
        )
    }
    assert.equal(c.hits, 0)
    return { c, travel }
  }
  const gravel = pull(trap, power, 'gravel')
  const road = pull({ s: 0, d: 0 }, power, 'asphalt')
  // Turn 4 is uphill. A partial trigger and steering input still make progress.
  const uphill = pull({ ...trap, s: 1260 }, { ...power, gas: 0.5, steer: 0.4 }, 'gravel')
  assert.ok(gravel.c.v * 3.6 > 16 && gravel.c.v * 3.6 < 20)
  assert.ok(gravel.travel > 9 && gravel.travel < road.travel / 3)
  assert.ok(gravel.c.spin > 0.8 && gravel.c.v < road.c.v / 4)
  assert.ok(uphill.c.v * 3.6 > 13 && uphill.c.d > trap.d + 1 && uphill.c.hdg > 0)
})

test('steering out of gravel with relief keeps the lap invalid', (t) => rejoinTrap(t, false))
test('Hard takes longer to leave gravel and keeps the lap invalid', (t) => rejoinTrap(t, true))

function rejoinTrap(t, hard) {
  const session = race([{ id: 'you' }], Infinity)
  const [c] = session.cars
  Object.assign(c, trap, { hdg: 0.85 })
  assert.ok(wheels(c).every((w) => w === 'gravel'))
  let exit, rejoin
  for (let tick = 1; tick <= 540; tick++) {
    const input = tick <= 180 ? { ...power, steer: 0.2 } : power
    if (hard) play(session, { you: input })
    else step(c, input, DT) // Original physics baseline, without traction control.
    const patches = wheels(c)
    if (!patches.includes('gravel')) exit ??= tick * DT
    if (patches.every((w) => w === 'asphalt')) rejoin ??= tick * DT
    if (rejoin) assert.ok(!c.off && patches.every((w) => w === 'asphalt'))
    assert.ok(c.invalid && !c.hits && !c.repair)
  }
  t.diagnostic(`Last wheel off gravel at ${exit} s, all four on asphalt at ${rejoin} s`)
  if (hard) {
    assert.ok(exit > 4.5 && exit < 5)
    assert.ok(rejoin > 8.25 && rejoin < 9)
  } else {
    assert.ok(exit > 3.5 && exit < 4.5)
    assert.ok(rejoin > 7 && rejoin < 8.25)
  }
}

test('each tyre crossing from grass to gravel adds its own rolling load', () => {
  // Level ground and gentle drive keep all four tyres below the grip limit.
  const boundary = sample(4000).trapL
  const speeds = [-2, -1, 0, 1, 2].map((offset, count) => {
    const c = { ...makeCar(0), s: 4000, d: -boundary - offset, hdg: 0.25, v: 4, throttle: 0.4 }
    assert.equal(wheels(c).filter((w) => w === 'gravel').length, count)
    step(c, { ...power, gas: 0.4 }, DT)
    return c.v
  })
  const drop = (speeds[0] - speeds[4]) / 4
  assert.ok(drop > 0)
  for (let i = 1; i <= 4; i++) assert.ok(Math.abs(speeds[i - 1] - speeds[i] - drop) < 1e-9)
})

test('lifting or braking restores gravel resistance before the throttle has settled', () => {
  // Below the grip limit both surfaces transmit the same torque. Subtract
  // the grass run to isolate the extra rolling load on gravel.
  function extraLoad(gas, brake, throttle) {
    const [grass, gravel] = [-24, -36].map((d) => {
      const c = { ...makeCar(0), s: 4000, d, v: 4, throttle }
      step(c, { gas, brake, steer: 0 }, DT)
      return c.v
    })
    return grass - gravel
  }
  const coasting = extraLoad(0, 0, 0)
  assert.ok(extraLoad(0.4, 0, 0.4) < coasting)
  assert.ok(Math.abs(extraLoad(0, 0, 0.4) - coasting) < 1e-9)
  assert.ok(Math.abs(extraLoad(0.4, 0.05, 0.4) - coasting) < 1e-9)
})

test('gravel catches fast arrivals and stops an unpowered car on level ground', () => {
  function run(v, gas, brake, ticks) {
    const c = { ...makeCar(0), s: 4000, d: -36, v, throttle: gas }
    for (let i = 0; i < ticks; i++) {
      const previous = c.v
      step(c, { gas, brake, steer: 0 }, DT)
      assert.ok(c.v <= previous && !c.hits && wheels(c).every((w) => w === 'gravel'))
    }
    return c
  }
  assert.ok(run(40, 1, 0, 30).v < 37.5)
  const coast = run(4, 0, 0, 180)
  const brake = run(4, 0, 1, 60)
  assert.equal(coast.v, 0)
  assert.equal(brake.v, 0)
  assert.ok(coast.s - 4000 > 3 && coast.s - 4000 < 4)
  assert.ok(brake.s - 4000 < 1.2)
  assert.equal(run(0, 0, 0, 60).s, 4000)
})

test('replaying gravel inputs matches the shared simulation and leaves the snapshot intact', () => {
  const session = race([{ id: 'you' }], Infinity)
  const [c] = session.cars
  const history = controlHistory()
  const input = { ...power, steer: 0.3 }
  Object.assign(c, trap, { v: 4, inputId: history.record(input, 0), heldFor: 1 })
  play(session, { you: input })
  const snapshot = structuredClone(c)
  const original = structuredClone(snapshot)
  for (let i = 0; i < 6; i++) play(session, { you: input })
  const replay = () => history.replay(snapshot, 7000 * DT, 0, 0, 0, session)
  const first = replay()
  for (const key of ['s', 'd', 'hdg', 'v', 'yaw', 'spin'])
    assert.ok(Math.abs(first.pose[key] - c[key]) < 1e-8, key)
  assert.deepEqual(replay(), first)
  assert.deepEqual(snapshot, original)
})
