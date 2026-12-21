// Test driver only. Set a conservative corner speed from the survey and
// work back along the straights allowing 8 m/s² for braking.
import { lock } from '../../src/sim/sim.js'
import { LENGTH, locate, sample, wrap } from '../../src/circuit/track.js'

const speed2 = Array.from({ length: LENGTH }, (_, s) => 9 / Math.max(0.001, Math.abs(sample(s).k)))
for (let i = 2 * LENGTH - 1; i >= 0; i--) {
  const s = i % LENGTH
  speed2[s] = Math.min(speed2[s], speed2[(s + 1) % LENGTH] + 16)
}

export function driver(c, lane = 0) {
  const here = locate(c.s, c.d)
  const ahead = locate(c.s + 6 + 0.55 * c.v, lane)
  const dx = ahead.x - here.x,
    dz = ahead.z - here.z
  const error = Math.atan2(dx, -dz) - here.angle - c.hdg - c.slip
  const curve = (2 * Math.sin(error)) / Math.hypot(dx, dz)
  const wheel = (curve * (3.6 + 0.0008 * c.v ** 2)) / lock(c.v)
  const target = Math.sqrt(speed2[Math.floor(wrap(c.s + 3))])
  return {
    steer: Math.max(-1, Math.min(1, wheel)),
    gas: Math.min(1, Math.max(0, (target - c.v) * 0.45 + 0.1)),
    brake: Math.min(1, Math.max(0, (c.v - target) * 0.45)),
  }
}
