import { defaultCircuit } from '../circuits/registry.js'
import { simulationFor } from './sim.js'
import { FLOOR } from './damage.js'

export function createGuidance(circuit = defaultCircuit) {
  const { TURNS, LENGTH, wrap } = circuit.track
  const { ENTRY, EXIT, PIT_IN, PIT_OUT, pitStation } = circuit.pitlane
  const { assistPace, brakeDistance, cornerPedal, cornerSpeed, plannedSpeed } = simulationFor(circuit)
  const { apex } = circuit

  // Share the exact points where the pit instructions take over the road.
  function pitRoute(c) {
    if (c.inPits) return 'lane'
    const s = pitStation(c.s)
    if (s >= ENTRY && s < PIT_IN && c.d > 8.9) return 'entry'
    if (s >= PIT_OUT && s < EXIT && c.d > 9.5) return 'merge'
    return null
  }

  function conditionFactor(c) {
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
  function lineDemand(s, speed, condition) {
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
  function assistDemand(s, speed, pace, damage) {
    const demand = cornerPedal(s, speed, pace / assistPace, damage)
    return Math.max(0, Math.min(2, 1 - demand))
  }

  // Boards measure to turn-in. The target speed is needed later, as the
  // steering load builds. Let the driver accelerate as soon as the apex passes.
  function guidance(c) {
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

  return { pitRoute, conditionFactor, lineDemand, assistDemand, guidance }
}

export const { pitRoute, conditionFactor, lineDemand, assistDemand, guidance } = createGuidance()
