import { botInput, gearInfo } from '../../src/sim/sim.js'

// The scripted test driver must pull the paddles like any other human.
export const shiftForSpeed = (car) => (car.manual ? Math.sign(gearInfo(car.v).gear - car.gear) : 0)

export function driverInput(car, traffic, dt, difficulty) {
  const input = botInput(car, traffic, dt, difficulty)
  if (car.manual) input.shift = shiftForSpeed(car)
  return input
}
