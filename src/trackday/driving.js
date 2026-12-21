import { play, race } from '../race/race.js'
import { engineSpeed } from '../sim/sim.js'
import { cleanName } from '../net/name-rules.js'
import { carById } from './roster.js'

export function field(players, difficulty, circuitId) {
  const entries = players.map(({ id, carId, name }, i) => {
    if (!carById(carId)) throw new RangeError('Unknown Track Day car')
    return {
      id,
      carId,
      name: cleanName(name) || 'Driver',
      driver: i * 2, // One pit box per seat, independent of body choice.
      bot: false,
      headlights: false,
      dnf: false,
      invalid: false,
      autoBrake: false,
    }
  })
  // GP practice supplies the same Balanced Automatic cars already in 'away'.
  // Track Day holds them stationary through its own three-second countdown.
  const { cars } = race(entries, Infinity, { difficulty, circuitId })
  for (const car of cars) car.rpm = engineSpeed(car)
  return cars
}

function limit(value, min = 0) {
  return Number.isFinite(value) ? Math.min(1, Math.max(min, value)) : 0
}

export function drivingInput(input) {
  return {
    steer: limit(input?.steer, -1),
    gas: limit(input?.gas),
    brake: limit(input?.brake),
    reset: input?.reset === true,
    headlights: input?.headlights === true,
  }
}

export function drive(state, controls, deadline) {
  const cars = state.cars.filter((car) => !car.dnf)
  const inputs = Object.create(null)
  const waiting = state.tick < 0
  if (waiting) state.tick++
  for (const car of cars) {
    if (car.finish) continue
    const input = controls[car.id]
    const command = drivingInput(input)
    if (command.reset) input.reset = false
    car.headlights = command.headlights
    inputs[car.id] = command
    // A car already beyond the timing line at GO has only a partial lap.
    if (state.tick === 0 && !car.lap && car.s > 0) {
      car.lap = 1
      car.invalid = true
    }
  }
  if (waiting) return

  // Share the cars, but keep GP's start, finish window and race limit local
  // to this step. Retired seats must not block a pit box, brake or give a tow.
  const session = { ...state, cars, laps: state.laps || Infinity }
  play(session, inputs, deadline)
  state.tick = session.tick
  for (const car of cars) car.rpm = engineSpeed(car)
}

export function retire(car) {
  car.dnf = true
  car.v = car.throttle = car.brake = car.steer = 0
  car.autoBrake = false
  car.rpm = engineSpeed(car)
}
