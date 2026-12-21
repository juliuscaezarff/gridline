import { DT } from './race.js'
import { advanceClock, gridClock, lightCount } from './start.js'

// Run the same grid sequence, including the variable fifth light. A long
// frame should never skip the whole signal. Stay at GO until the next input.
export function practiceLights() {
  const clock = gridClock(false)
  let previous,
    elapsed = 0
  return (now) => {
    if (previous != null) elapsed += Math.min(0.25, (now - previous) / 1000)
    previous = now
    while (elapsed >= DT && clock.tick < 0) {
      advanceClock(clock)
      elapsed -= DT
    }
    return clock.tick < 0 ? lightCount(clock.tick) : 'go'
  }
}

// Keep the rehearsal independent of any live car, penalty or lap clock.
// The signal starts when both controls are held, in either order.
export function clutchPractice() {
  let lights,
    away,
    phase = 'ready',
    error
  function cancel() {
    if (phase === 'complete') return
    if (phase !== 'ready') error = 'interrupt'
    phase = 'ready'
  }
  function input(clutch, gas) {
    if (phase === 'success') {
      if (!clutch && !gas) phase = 'complete'
      return
    }
    if (phase === 'go' && !clutch && gas) {
      phase = 'drive'
      away = null
      return
    }
    if (phase === 'drive' && !clutch && gas) return
    if (clutch && gas) {
      if (phase !== 'wait' && phase !== 'go') {
        lights = practiceLights()
        phase = 'wait'
        error = null
      }
      return
    }
    // A powered clutch release on red is a jump. Releasing with no
    // throttle, or losing the gas during the exercise, is safe.
    if (phase === 'wait' && gas) error = 'jump'
    else if (['wait', 'go', 'drive'].includes(phase)) error = 'lift'
    else if (clutch || gas) error = null
    phase = clutch ? 'add' : gas ? 'gas' : 'ready'
  }
  function frame(now) {
    if (phase === 'wait') {
      const count = lights(now)
      if (count !== 'go') return count
      phase = 'go'
    } else if (phase === 'drive') {
      // Two fingers lifting together can produce separate pointerups.
      // Ask for a short, continuous follow-through on the gas.
      away ??= now
      if (now - away >= 300) phase = 'success'
    }
    return 0
  }
  return {
    input,
    frame,
    cancel,
    get phase() {
      return phase
    },
    get error() {
      return error
    },
  }
}
