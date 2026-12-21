import assert from 'node:assert/strict'
import { race, play } from '../../src/race/race.js'
import { entry } from '../../src/race/roster.js'
import { engineSpeed } from '../../src/sim/sim.js'

// A separate GP session, with human seats and no launch boost. Start both
// clocks at GO. Advance GP only on driving ticks, including a partial packet
// at the flag. Inputs are copied because both games consume reset edges.
export function reference({ cars, difficulty, laps }) {
  const seats = cars.map(({ id, name }, i) => entry(id, { name, driver: i * 2 }))
  const gp = race(seats, laps || Infinity, { difficulty })
  gp.tick = 0
  for (const car of gp.cars) car.start = 'away'
  return gp
}

export function replay(gp, state, controls) {
  while (gp.tick < state.tick) {
    assert.ok(!gp.done, 'GP finished early')
    play(gp, controls)
  }
  assert.equal(gp.tick, state.tick)
  assert.equal(gp.done, state.done)
  for (const [i, expected] of gp.cars.entries()) {
    const { carId, headlights, dnf, rpm, ...actual } = state.cars[i]
    assert.equal(dnf, false)
    assert.equal(rpm, engineSpeed(expected))
    assert.deepEqual(actual, { invalid: false, autoBrake: false, ...expected })
  }
}
