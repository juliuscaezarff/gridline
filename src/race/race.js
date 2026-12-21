import { repairTime } from '../sim/damage.js'
import { defaultCircuit, getCircuit } from '../circuits/registry.js'
import { simulationFor } from '../sim/sim.js'
import { advanceClock, gridClock, launch, onGrid } from './start.js'
import { unassisted, validDifficulty } from './difficulty.js'
import {
  flyingStart,
  qualifiedEntries,
  sessionTime,
  ROLL_SECONDS,
  SESSION_SECONDS,
  IDLE_SECONDS,
  LINEUP_SECONDS,
} from './qualifying.js'
export const DT = 1 / 60
export const neutral = { steer: 0, gas: 0, brake: 0, clutch: false }
export const rolling = (state) => state.phase === 'qualifying' && state.tick * DT < ROLL_SECONDS

function field(entries, away, simulation) {
  return entries.map((p, i) => ({
    ...simulation.makeCar(i),
    ...p,
    manual: !p.bot && p.manual === true,
    lap: 0,
    last: 0,
    best: 0,
    split: 0,
    finish: 0,
    start: away ? 'away' : 'grid',
    penalty: 0,
    reaction: null,
  }))
}
export function race(
  entries,
  laps,
  { qualifying = false, difficulty = 'hard', circuitId = defaultCircuit.id } = {},
) {
  const circuit = getCircuit(circuitId)
  const practice = !Number.isFinite(laps)
  const phase = practice ? 'practice' : qualifying ? 'qualifying' : 'race'
  difficulty = validDifficulty(difficulty)
  const cars = field(entries, practice || qualifying, simulationFor(circuit))
  if (phase === 'qualifying') cars.forEach(flyingStart)
  return {
    cars,
    circuitId: circuit.id,
    laps,
    phase,
    difficulty,
    // A lost connection can temporarily turn a human into a bot. Keep
    // that fallback at its original pace in a human-only race.
    aiField: cars.some((c) => c.bot),
    ...gridClock(practice || qualifying),
    done: false,
    firstHuman: 0,
  }
}
export const officialTime = (c) => (c.finish ? c.finish + c.penalty : Infinity)
export function order(a, b) {
  if (a.finish || b.finish) return officialTime(a) - officialTime(b)
  return b.s - a.s
}
export const serviceDuration = (car, practice) => (practice ? 0.75 : Math.max(1.5, repairTime(car)))
function finish(car, time) {
  car.finish = time
  car.v = 0
  // One team parks exactly on the stripe. Classification takes priority
  // over starting work or leaving the crew frozen while others finish.
  if (car.inPits) {
    car.inPits = car.limiting = car.pitSpeeding = car.pitWaiting = false
    car.pitApproach = car.pitService = car.pitTotal = 0
  }
}
export function play(state, controls, deadline = Infinity) {
  if (state.done) return
  const circuit = getCircuit(state.circuitId ?? defaultCircuit.id)
  const { LENGTH } = circuit.track
  const { divided } = circuit.pitlane
  const { botInput, resetCar, step, collisions } = simulationFor(circuit)
  const tick = state.tick
  if (rolling(state)) {
    // The whole field rolls on isolated straights, including
    // reserved seats. No tyre, pit, idle or driver physics until the line.
    advanceClock(state)
    for (const car of state.cars) {
      car.s += car.v * DT
      if (state.tick * DT === ROLL_SECONDS) {
        car.lap = 1
        car.split = ROLL_SECONDS
      }
      // The server latches controls between packets. Keep held pedals and
      // steering for GO, but consume one-shot actions on this side of it.
      const input = controls[car.id]
      if (input?.shift) input.shift = 0
      if (input?.reset) input.reset = false
    }
    return
  }
  advanceClock(state)
  if (state.phase === 'lineup') {
    if (state.tick * DT >= LINEUP_SECONDS) Object.assign(state, gridClock(false), { phase: 'race' })
    return
  }
  const qualifying = state.phase === 'qualifying'
  const time = state.tick * DT,
    active = state.cars.filter((c) => !c.finish)
  // Every qualifier has the road and their team's box to themselves.
  const traffic = qualifying ? [] : active
  for (const car of active) {
    if (car.autoBrake) car.autoBrake = false
    if (qualifying) {
      car.idle = car.absent || (car.v < 0.5 && !car.repair && !car.pitService) ? car.idle + 1 : 0
      if (car.idle * DT >= IDLE_SECONDS) {
        finish(car, time)
        continue
      }
      if (car.absent) continue
    }
    const hard = unassisted(state.difficulty, car)
    if (onGrid(car, controls[car.id], tick, DT, hard)) continue
    const input =
      car.bot && !car.inPits
        ? botInput(car, traffic, DT, state.aiField ? state.difficulty : undefined)
        : controls[car.id] || neutral
    // A recovery costs race time. Keep the original damage visible until
    // service completes. Only the server starts or finishes repairs online.
    if (
      (input.reset && car.start === 'away') ||
      (car.bot && (car.wrecked || (car.v < 4 && (car.off || Math.abs(car.hdg) > 1.5))))
    ) {
      input.reset = false
      if (!car.repair && (!car.inPits || car.wrecked)) {
        car.repair = serviceDuration(car, !Number.isFinite(state.laps))
        car.invalid = true
        car.v = car.ax = car.ay = car.yaw = car.skid = car.impact = car.throttle = 0
      }
    }
    if (car.repair) {
      car.repair -= DT
      if (car.repair < 0.00001) {
        resetCar(car)
        car.ghost = 1.6
      }
      continue
    }
    const before = car.s
    step(car, input, DT, state)
    if (car.start !== 'away' && car.s > before) launch(car, tick, DT)
    if (qualifying && (car.off || car.inPits || (car.d > 15 && divided(car.s)))) car.invalid = true
    // Network inputs are latched between packets. A paddle press is an
    // edge, unlike a pedal position, and must never repeat on its own.
    if (input.shift) input.shift = 0
    if (tick < 0) continue
    const line = car.lap * LENGTH
    if (car.s >= line) {
      const t = before >= line ? time - DT : time - (DT * (car.s - line)) / (car.s - before)
      // A room deadline can fall between two crossings in the same tick.
      if (t > deadline) continue
      if (car.lap) {
        car.last = t - car.split
        if (qualifying) {
          car.last = Math.round(car.last * 1000) / 1000
          finish(car, t)
          continue
        }
        if (!car.invalid) {
          car.best = Math.min(car.best || Infinity, car.last)
          // A slower lap can still be the human's first one this week.
          // Keep the number and time together through later invalid laps.
          if (!car.bot) car.validLap = { number: car.lap, time: car.last }
        }
      }
      if (!qualifying) car.invalid = false
      car.split = t
      if (car.lap === state.laps) {
        finish(car, t)
        if (!car.bot && !state.firstHuman) state.firstHuman = t
      } else car.lap++
    }
  }
  if (qualifying) {
    if (sessionTime(time) >= SESSION_SECONDS || state.cars.every((c) => c.finish)) {
      state.cars = field(qualifiedEntries(state.cars), false, simulationFor(circuit))
      state.phase = 'lineup'
      state.tick = 0
    }
    return
  }
  if (state.tick <= 0 && !active.some((c) => c.start === 'away')) return
  collisions(
    active.filter((c) => !c.finish),
    DT,
  )
  if (state.tick <= 0) {
    // A jumper can already be past the timing line at GO. Preserve that
    // progress, but a partial timed lap can never become a personal best.
    if (state.tick === 0) {
      for (const c of active) {
        if (c.s < 0) continue
        c.lap = 1
        if (c.s > 0) c.invalid = true
      }
    }
    return
  }
  // A bot still on track can beat a human who crossed with a time penalty.
  const classified =
    state.cars.every((c) => c.bot || c.finish) &&
    (state.cars.every((c) => c.finish) || state.cars.every((c) => c.bot || officialTime(c) <= time))
  state.done =
    classified ||
    (state.firstHuman > 0 && time - state.firstHuman > 75) ||
    (Number.isFinite(state.laps) && time > 1800)
}
