// Shorten the grid and drive to the line in a few ticks for room protocol tests.
// Keep the real classification rules, including departures between ticks.
import { registerHooks } from 'node:module'
import { DT, classify } from '../../src/trackday/race.js'

export { DT, classify }

const server = new URL('../../server/trackday.js', import.meta.url).href
registerHooks({
  resolve(specifier, context, next) {
    if (context.parentURL === server && specifier === '../src/trackday/race.js')
      return { shortCircuit: true, url: import.meta.url }
    return next(specifier, context)
  },
})

export function race(players, settings) {
  return {
    ...settings,
    phase: 'race',
    tick: -7, // GO falls between ordinary snapshots.
    cars: players.map((player) => ({ ...player, s: 0, finish: 0, dnf: false, resets: 0 })),
    done: false,
  }
}

export function play(state, controls) {
  state.tick++
  for (const car of state.cars) {
    const input = controls[car.id]
    car.steer = input?.steer ?? 0
    car.throttle = input?.gas ?? 0
    car.brake = input?.brake ?? 0
    car.headlights = input?.headlights ?? false
    if (input?.reset) {
      car.resets++
      input.reset = false
    }
    if (state.tick <= 0 || car.dnf || car.finish) continue
    car.s += car.throttle
    if (car.s >= 5) car.finish = state.tick * DT
  }
  // Skip idle time, leaving a full second of ordinary snapshots before each deadline.
  if (state.tick === 1 && process.env.SKIP_TO_LIMIT) state.tick = (600 * state.laps - 1) / DT
  if (process.env.SKIP_TO_FLAG && state.cars[0].finish && state.tick < 179 / DT) state.tick += 179 / DT
  classify(state)
}
