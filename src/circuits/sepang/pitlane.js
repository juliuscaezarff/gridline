// The last hairpin leads to a level start straight. In this section world
// x is track offset and -z is signed station, including across the lap line.
import { wrap, sample } from './track.js'

export const PIT_IN = -441,
  PIT_OUT = 150,
  PIT_LEFT = 16.1,
  PIT_RIGHT = 27.55
export const ENTRY = -553,
  EXIT = 262,
  BOX_X = 25.5,
  FAST_LANE = 18.7
export const PIT_SPEED = 80 / 3.6
export const boxStation = (team) => 36 - 36 * team
export const pitStation = (s) => wrap(s + 900) - 900
export const teamOf = (c) => Math.floor((c.driver ?? 0) / 2)
export const boxDistance = (c) => boxStation(teamOf(c)) - pitStation(c.s)
export function divided(s) {
  const a = pitStation(s)
  return a >= PIT_IN && a < PIT_OUT
}
export function mergeLane(s) {
  const a = pitStation(s)
  return (a >= ENTRY && a < PIT_IN) || (a >= PIT_OUT && a < EXIT)
}
const smooth = (t) => t * t * (3 - 2 * t)
const entryWidth = sample(ENTRY).right,
  exitWidth = sample(EXIT).right
export function outerEdge(s) {
  const a = pitStation(s)
  if (a >= ENTRY && a < PIT_IN)
    return entryWidth + (PIT_RIGHT - entryWidth) * smooth((a - ENTRY) / (PIT_IN - ENTRY))
  if (a >= PIT_IN && a < PIT_OUT) return PIT_RIGHT
  if (a >= PIT_OUT && a < EXIT)
    return PIT_RIGHT + (exitWidth - PIT_RIGHT) * smooth((a - PIT_OUT) / (EXIT - PIT_OUT))
  return sample(s).right
}
export function pitAsphalt(s, d) {
  if (d < 9) return false
  const a = pitStation(s)
  if (a < ENTRY || a > EXIT) return false
  return (a < PIT_IN || a >= PIT_OUT || d >= PIT_LEFT) && d < outerEdge(s) + 0.1
}

// Hand back on the straight, after the wall and before Turn 1.
export const HAND_BACK = 240

// The approach taper is still the driver's road. Only crossing the speed
// line on the pit side commits a visit. Starting a lap or driving backwards
// into the exit must never capture the car.
export function pitCrossing(c, before) {
  if (c.inPits || c.wrecked || c.d <= 15 || !divided(c.s) || pitStation(before) >= PIT_IN) return
  c.inPits = true
  c.pitHandover = 0
  c.pitEntry = false
  if (c.v > PIT_SPEED + 0.14) {
    c.penalty = (c.penalty || 0) + 5
    c.pitSpeeding = true
  }
}

export function occupied(c, cars) {
  return cars.some(
    (other) =>
      other.i !== c.i &&
      other.inPits &&
      !other.finish &&
      teamOf(other) === teamOf(c) &&
      (other.pitService || other.pitApproach || (other.pitServed && boxDistance(other) > -7)),
  )
}
