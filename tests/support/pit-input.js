// A test driver using the same pedals and steering range available to a
// human. All waypoints are metres from the first timing line on the lap.
import { lock } from '../../src/sim/sim.js'
import { FAST_LANE, pitStation } from '../../src/circuit/pitlane.js'

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v))
const unit = (v) => clamp(v, 0, 1)
const ease = (v) => unit(v) ** 2 * (3 - 2 * unit(v))
// Only approach the entry line. Never aim, park, release or merge here.
export function pitInput(c) {
  if (c.inPits) return { steer: 0, gas: 0, brake: 0 }
  const look = 6.5 + c.v * 0.49
  const path = pitStation(c.s) + look
  const lane = 6.15 + (FAST_LANE - 6.15) * ease((path + 551) / 88)
  const speed = 20.8
  const error = Math.atan2(lane - c.d, look) - c.hdg - c.slip
  const fraction = (2 * Math.sin(error)) / Math.hypot(look, lane - c.d)
  const steer = clamp((fraction * (3.6 + c.v * c.v * 0.0008)) / lock(c.v), -1, 1)
  const pedal = (speed - c.v) * 0.5 + 0.067
  return { steer, gas: unit(pedal), brake: unit(-pedal) }
}
