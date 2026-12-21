import { DT, order as gpOrder } from '../race/race.js'
import { validDifficulty } from '../race/difficulty.js'
import { drive, field, retire } from './driving.js'
import { defaultCircuit, getCircuit } from '../circuits/registry.js'

export { DT }
const countdown = 3
const secondsPerLap = 600
const finishWindow = 180

export function race(players, { laps = 1, difficulty, circuitId = defaultCircuit.id } = {}) {
  const circuit = getCircuit(circuitId)
  if (![0, 1, 3, 5].includes(laps)) laps = 1
  difficulty = validDifficulty(difficulty)
  return {
    phase: laps ? 'race' : 'practice',
    tick: laps ? -countdown / DT : 0,
    laps,
    difficulty,
    circuitId: circuit.id,
    cars: field(players, difficulty, circuit.id),
    done: false,
  }
}

export function order(a, b) {
  return a.dnf - b.dnf || gpOrder(a, b)
}

function cutoff(state) {
  if (state.phase === 'practice') return Infinity
  // A connected but idle player must not strand the room at the flag.
  let deadline = state.laps * secondsPerLap
  for (const car of state.cars) {
    if (car.finish) deadline = Math.min(deadline, car.finish + finishWindow)
  }
  return deadline
}

export function play(state, controls = {}) {
  if (state.done) return
  drive(state, controls, cutoff(state))
  classify(state)
}

// Leaving the room can settle the result between ticks.
export function classify(state) {
  if (state.phase === 'practice') return
  const expired = state.tick * DT >= cutoff(state)
  for (const car of state.cars) {
    if (!car.finish && (car.dnf || expired)) retire(car)
  }
  state.done = state.cars.every((car) => car.finish || car.dnf)
}
