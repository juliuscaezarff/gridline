import { gearInfo } from '../sim/transmission.js'

export const ROLL_SECONDS = 3
const rollSpeed = 60
export const SESSION_SECONDS = 180
export const IDLE_SECONDS = 20
export const LINEUP_SECONDS = 7

// Keep qualifying ticks monotonic across the line for the room and its
// clients. Only the timed lap counts against the shared session budget.
export const sessionTime = (elapsed) => Math.max(0, elapsed - ROLL_SECONDS)

export function flyingStart(car) {
  car.s = -ROLL_SECONDS * rollSpeed
  car.d = 0
  car.v = rollSpeed
  car.gear = gearInfo(car.v).gear
  car.idle = 0
}

// Only a completed, clean lap gets a time. Classify to the same millisecond
// shown to the driver. A tie (including two no-times) keeps the original slot.
export const qualifyingTime = (car) => (car.invalid ? 0 : car.last)
export function qualifyingOrder(a, b) {
  const first = qualifyingTime(a) || Infinity
  const second = qualifyingTime(b) || Infinity
  return first === second ? a.i - b.i : first - second
}

// Carry the entry and its result, never the hot car's physics, input
// acknowledgement, wear, penalties, service or timing state.
export function qualifiedEntries(cars) {
  return cars
    .slice()
    .sort(qualifyingOrder)
    .map((c) => ({
      id: c.id,
      driver: c.driver,
      ...(c.name ? { name: c.name } : {}),
      setup: c.setup,
      bias: c.bias,
      manual: c.manual,
      bot: c.bot,
      qualifying: { time: qualifyingTime(c), invalid: !!c.invalid },
    }))
}
