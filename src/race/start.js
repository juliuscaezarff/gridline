// Server and local races use the same five red lamps and launch rules.
// The random wait after the fifth light never goes over the wire.
export const lamps = [-276, -216, -156, -96, -36, 0]
export const JUMP_PENALTY = 5
export const lightCount = (tick) => (tick < 0 ? lamps.filter((t) => t <= tick).length : 0)
const hold = Symbol('extra red light ticks')

export function gridClock(practice) {
  return practice ? { tick: 0 } : { tick: -312, [hold]: Math.floor(Math.random() * 115) }
}

export function advanceClock(state) {
  if (state.tick === -1 && state[hold] > 0) state[hold]--
  else if (++state.tick === 0) delete state[hold]
}

export const hasThrottle = (input) => input?.gas > 0.06
const powered = (input) => hasThrottle(input) && !input.brake

// Capture even a clutch tap between physics steps. Lifting or braking
// cancels a powered release but still completes the clutch cycle.
export function startingInput(c, input) {
  if (!c.start || c.start === 'away' || c.bot) return
  if (!input || input.cancel) {
    if (input?.cancel || c.start !== 'ready') c.start = 'grid'
  } else if (input.clutch) c.start = 'clutch'
  else if (c.start === 'clutch') c.start = powered(input) ? 'launch' : 'ready'
  else if (c.start === 'launch' && !powered(input)) c.start = 'ready'
}

// Called only after the first powered physics step that gained distance.
// Count real red steps, including the private wait at tick -1. The final
// reaction is relative to the common GO without revealing when it will be.
export function launch(c, tick, dt) {
  c.start = 'away'
  c.reaction = tick < 0 ? -dt : tick * dt
  if (tick < 0) c.penalty += JUMP_PENALTY
}

// Free-revving the engine with the clutch in stores a short launch boost.
// Excess torque can still spin the driven tyres.
export function onGrid(c, input, tick, dt, hard) {
  if (c.start === 'away') {
    if (tick < 0 && c.reaction < 0) c.reaction -= dt
    return false
  }
  if (c.bot) {
    if (tick >= 12 + ((c.i * 7 + 3) % 14)) {
      c.start = 'away'
      c.reaction = tick * dt
      return false
    }
    c.start = 'clutch'
  } else {
    startingInput(c, input)
    // After a dry or braked release, Hard drivers time the gas themselves.
    if (c.start === 'launch' || (c.start === 'ready' && (hard || tick >= 0) && powered(input))) return false
  }
  const throttle = c.bot ? 0.68 + (c.i % 4) * 0.06 : input?.gas || 0
  c.throttle = c.start === 'clutch' ? throttle : 0
  c.rev += (c.throttle - c.rev) * (1 - Math.exp(-dt * 7))
  return true
}
