// Keyboard keys are on or off. A controller stick, trigger or touch slide
// already gives a partial value, so only keys are shaped here. A held turn
// key winds the steering in over a short, speed-aware ramp: a tap gives a
// small correction and holding gives full input. Release and a change of
// direction unwind faster than the ramp builds.
export const INPUT_MODES = ['auto', 'keyboard', 'controller']
export const validInputMode = (mode) => (INPUT_MODES.includes(mode) ? mode : 'auto')

// Which profile shapes a device's input:
// - Auto, the default: keys use the keyboard profile. Stick, triggers and
//   touch stay analog, so whichever device is in use gets its own profile.
// - Keyboard: keys and the on-screen steering arrows both use the keyboard
//   profile. Stick and triggers stay analog.
// - Controller: everything is direct. Keys give instant full input again.
// A stick or trigger is never ramped.
export function inputProfile(mode, device) {
  mode = validInputMode(mode)
  if (device === 'controller' || mode === 'controller') return 'analog'
  if (device === 'keyboard') return 'keyboard'
  return mode === 'keyboard' ? 'keyboard' : 'analog'
}

// The digital turns and accelerator the keyboard profile ramps. keys and
// touch hold 0 to 1 per control: left, right, gas, brake and clutch.
export function rampedHolds(mode, keys, touch) {
  const arrows = inputProfile(mode, 'touch') === 'keyboard'
  return {
    left: !!keys.left || (arrows && touch.left > 0),
    right: !!keys.right || (arrows && touch.right > 0),
    gas: !!keys.gas,
  }
}

// One control sample from every device. shaped is keyOutput() of the
// keyboard profile. Before launch the accelerator stays digital, because a
// ramp there would change whether a clutch release counts as powered.
export function combineInput({ mode, keys, touch, pad, shaped, away }) {
  const progressive = inputProfile(mode, 'keyboard') === 'keyboard'
  const arrows = inputProfile(mode, 'touch') === 'keyboard'
  const turning = keys.left || keys.right
  let steer,
    gas = +!!keys.gas
  if (progressive && arrows) {
    // A thumb sliding back towards the centre still unwinds an arrow.
    const slide = turning ? 1 : Math.max(touch.left, touch.right)
    steer = turning || slide ? shaped.steer * (slide || 1) : pad?.steer || shaped.steer
  } else {
    // A held key steers. Once released, its short unwind yields to a
    // touch arrow or the stick straight away.
    const own = progressive ? shaped.steer : keys.right - keys.left
    steer = turning ? own : touch.right - touch.left || pad?.steer || own
  }
  if (progressive && away) gas = shaped.gas
  return {
    gas: Math.max(gas, touch.gas, pad?.gas || 0),
    brake: Math.max(+!!keys.brake, touch.brake, pad?.brake || 0),
    steer: steer || pad?.steer || 0,
    clutch: !!(keys.clutch || touch.clutch || pad?.clutch),
  }
}

// Gentle, Standard and Quick key steering scale the ramp time.
export const KEY_STEER_SCALE = [1.35, 1, 0.72]
export const validKeySteer = (n) => (n === -1 || n === 1 ? n : 0)

// Seconds from centre to full input. The rack in sim.js narrows its lock
// with speed, and the ramp also slows from 54 km/h to 216 km/h.
const RAMP_SLOW = 0.3,
  RAMP_FAST = 0.55,
  RETURN = 0.12
export const rampTime = (v = 0, scale = 1) =>
  (RAMP_SLOW + (RAMP_FAST - RAMP_SLOW) * Math.max(0, Math.min(1, (v - 15) / 45))) * scale
// The ramp responds at once, but a short tap stays small.
const shape = (h) => h * (0.4 + 0.6 * h)
// The accelerator opens at once and reaches full travel 0.2 s later.
// Lifting is always instant.
const GAS_FLOOR = 0.4,
  GAS_RAMP = 0.2

export const keyState = () => ({ h: 0, g: 0 })

// Pure: returns the next state from the keys held during the last dt seconds.
// Before launch (away false) a held accelerator stays at full, so the
// launch never drops to the start of the ramp.
export function advanceKeys(state, held, dt, v = 0, scale = 1, away = true) {
  dt = Math.min(0.1, Math.max(0, dt || 0))
  let h = state.h
  const target = (held.right ? 1 : 0) - (held.left ? 1 : 0)
  let time = dt
  if (target === 0 || target * h < 0) {
    const needed = Math.abs(h) * RETURN
    if (needed > time) {
      h -= (Math.sign(h) * time) / RETURN
      time = 0
    } else {
      h = 0
      time -= needed
    }
  }
  if (target && time > 0) h = target * Math.min(1, Math.abs(h) + time / rampTime(v, scale))
  const g = !held.gas
    ? 0
    : away
      ? Math.min(1, Math.max(GAS_FLOOR, state.g + (dt * (1 - GAS_FLOOR)) / GAS_RAMP))
      : 1
  return { h, g }
}

export const keyOutput = ({ h, g }) => ({ steer: Math.sign(h) * shape(Math.abs(h)), gas: g })
