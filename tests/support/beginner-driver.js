// Test controls only. Look down the road in a chosen lane and move the
// stick in 5% steps according to how far left or right that point appears.
// No racing line, corner list, speed plan, bot commands or recorded lap.
import { locate, sample } from '../../src/circuit/track.js'
import { DT } from '../../src/race/race.js'
import { lock } from '../../src/sim/sim.js'
import { steeringAxis } from '../../src/ui/controls.js'
import { advanceKeys, keyOutput } from '../../src/ui/input-profile.js'

export function stickTurn(c, lane = 0) {
  const here = locate(c.s, c.d)
  const ahead = locate(c.s + 8 + 0.65 * c.v, lane)
  const direction = Math.atan2(ahead.x - here.x, here.z - ahead.z)
  const error = Math.sin(direction - here.angle - c.hdg - c.slip)
  const steps = Math.round(error * (1.5 + 0.08 * c.v) * 20)
  return Math.max(-1, Math.min(1, steps / 20))
}

// Hold a key until the wheel has turned far enough, then let it unwind.
export function keyTurn(c, lane) {
  const wanted = steeringAxis(stickTurn(c, lane))
  return Math.sign(wanted) * c.steer >= Math.abs(wanted) * lock(c.v) ? 0 : Math.sign(wanted)
}

// Check the road every 150 ms, respond 50 ms later and keep the gas down.
// Between decisions the real keyboard ramp or the last stick value holds.
export function beginnerDriver({ keyboard = false, lane = 0, bendsOnly = false } = {}) {
  let keys = { g: 1, h: 0 }
  let tick = 0,
    next = 0,
    held = 0
  return (c) => {
    if (tick % 9 === 0) {
      next = keyboard ? keyTurn(c, lane) : steeringAxis(stickTurn(c, lane))
      if (bendsOnly && Math.abs(sample(c.s).k) < 0.001) next = 0
    }
    if (tick % 9 === 3) held = next
    tick++
    if (!keyboard) return { gas: 1, brake: 0, steer: held }
    keys = advanceKeys(keys, { gas: true, left: held < 0, right: held > 0 }, DT, c.v)
    return { ...keyOutput(keys), brake: 0 }
  }
}
