// Keep the leaderboard floor honest if the physics change. The fastest AI
// pace slot drives a player car 3% above Hard AI pace with the full
// slipstream held for the whole lap, an upper bound no real lap reaches.
import test from 'node:test'
import assert from 'node:assert/strict'
import { DT, play, race } from '../../src/race/race.js'
import { botInput } from '../../src/sim/sim.js'
import { difficulties } from '../../src/race/difficulty.js'
import { FLOOR_MS } from '../../server/leaderboard-rules.js'

function fastestLap(difficulty, setup) {
  const original = difficulties.hard.pace
  difficulties.hard.pace = 1.03
  try {
    const r = race([{ id: 'you', driver: 0, setup, bias: 56.3, bot: false }], Infinity, { difficulty })
    const car = r.cars[0]
    // 0.95 + 0.016 × ((3 × 3) mod 5) = 1.014, the quickest computer driver.
    car.i = 3
    for (let t = 0; t < 60 * 60 * 6 && car.lap < 3; t++) {
      car.draft = 1
      play(r, { you: botInput(car, [], DT, 'hard') })
    }
    assert.ok(car.best, `${difficulty} produced a valid lap`)
    return car.best * 1000
  } finally {
    difficulties.hard.pace = original
  }
}

for (const [difficulty, setup] of [
  ['beginner', 2],
  ['intermediate', 1],
  ['hard', 1],
])
  test(`the ${difficulty} floor sits 4–15% under the fastest simulated lap`, () => {
    const lap = fastestLap(difficulty, setup)
    const floor = FLOOR_MS[difficulty]
    assert.ok(floor <= lap * 0.96, `floor ${floor} ms is too close to ${Math.round(lap)} ms`)
    assert.ok(floor >= lap * 0.85, `floor ${floor} ms is too far under ${Math.round(lap)} ms`)
  })
