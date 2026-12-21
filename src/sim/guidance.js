import { TURNS, LENGTH, wrap } from '../circuit/track.js'
import { assistPace, brakeDistance, cornerPedal, cornerSpeed, plannedSpeed } from './sim.js'
import { FLOOR } from './damage.js'
import { ENTRY, EXIT, PIT_IN, PIT_OUT, pitStation } from '../circuit/pitlane.js'

// Share the exact points where the pit instructions take over the road.
export function pitRoute(c) {
  if (c.inPits) return 'lane'
  const s = pitStation(c.s)
  if (s >= ENTRY && s < PIT_IN && c.d > 8.9) return 'entry'
  if (s >= PIT_OUT && s < EXIT && c.d > 9.5) return 'merge'
  return null
}

export function conditionFactor(c) {
  return (
    1 -
    0.086 * c.wear -
    0.072 * c.heat -
    0.086 * Math.max(c.damage[0], c.damage[1], c.damage[2]) -
    0.045 * c.damage[FLOOR]
  )
}

const straightSpeed = cornerSpeed(Infinity)
// 0 = accelerate, 1 = lift, 2 = brake. The plan already looks backwards
// from each bend. Allow a short reaction time on a falling speed limit,
// but don't penalise a driver for accelerating out of a corner.
export function lineDemand(s, speed, condition) {
  const limit = Math.min(plannedSpeed(s), plannedSpeed(s + speed * 0.18))
  // Fade out the plan's speed cap on open straights, even for a damaged car.
  const bend = Math.max(0, Math.min(1, (straightSpeed - limit) / 6))
  const margin = limit * condition - speed
  const lift = 2 + speed * 0.09
  return bend * Math.max(0, Math.min(2, 1 - margin / (margin > 0 ? lift : 3)))
}

// A human on Beginner needs the assist's own lift and brake points,
// without the reaction time used for manual braking. The cockpit pace
// includes the apex multiplier already applied in the assist plan.
export function assistDemand(s, speed, pace, damage) {
  const demand = cornerPedal(s, speed, pace / assistPace, damage)
  return Math.max(0, Math.min(2, 1 - demand))
}

// Boards measure to turn-in. The target speed is needed later, as the
// steering load builds. Let the driver accelerate as soon as the apex passes.
const apex = [383, 480, 724, 1299, 1654, 1945, 2279, 2390, 2881, 2994, 3234, 3553, 3814, 3926, 4858]
export function guidance(c) {
  const station = wrap(c.s)
  const condition = conditionFactor(c)
  let t = TURNS.findIndex((_, i) => station <= apex[i] + 9)
  if (t === -1) t = 0
  const advice = (i) => {
    const turn = TURNS[i]
    const progress = station > apex[i] + 9 ? station - LENGTH : station
    const gap = turn.s - progress
    const distance = apex[i] - progress
    const entry = gap + Math.min(44, (apex[i] - turn.s) * 0.36)
    const target = cornerSpeed(turn.r) * condition
    const need = brakeDistance(c.v, target) / condition + c.v * 0.32 + 3
    return { turn, target, gap, distance, brake: distance > 0 && c.v > target + 1.5 && entry < need }
  }
  const current = advice(t),
    next = advice((t + 1) % TURNS.length)
  // In linked bends the braking point for the next slow corner can fall
  // before the end of the current one. Use the more restrictive instruction.
  if (next.brake && next.target < current.target) return next
  return current
}
