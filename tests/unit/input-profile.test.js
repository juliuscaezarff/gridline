import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import {
  KEY_STEER_SCALE,
  advanceKeys,
  combineInput,
  inputProfile,
  keyOutput,
  keyState,
  rampTime,
  rampedHolds,
  validInputMode,
  validKeySteer,
} from '../../src/ui/input-profile.js'
import { lock, makeCar, step } from '../../src/sim/sim.js'

const DT = 1 / 60
const v52 = 52 / 3.6

// Drive the processor at 60 Hz. Returns the steer trace.
function keys(sequence, v = v52, scale = 1, state = keyState()) {
  const trace = []
  for (const [held, seconds] of sequence)
    for (let t = 0; t < Math.round(seconds * 60); t++) {
      state = advanceKeys(state, held, DT, v, scale)
      trace.push(keyOutput(state))
    }
  return { trace, state }
}
const right = { right: true },
  left = { left: true },
  none = {}
const peak = (trace) => Math.max(...trace.map((o) => Math.abs(o.steer)))

test('a 100 ms tap stays a small correction at every speed and sensitivity', () => {
  for (const v of [v52, 30, 70])
    for (const scale of KEY_STEER_SCALE) {
      const tap = peak(keys([[right, 0.1]], v, scale).trace)
      assert.ok(tap > 0.05 && tap <= 0.33, `tap ${tap} at ${v} m/s, scale ${scale}`)
    }
  // Standard sensitivity at 52 km/h.
  assert.equal(peak(keys([[right, 0.1]]).trace).toFixed(3), '0.200')
})

test('holding reaches full input after a bounded, speed-aware ramp', () => {
  for (const [v, seconds] of [
    [v52, 0.3],
    [60, 0.55],
    [80, 0.55],
  ]) {
    assert.equal(rampTime(v), seconds)
    const { trace } = keys([[right, seconds + 1 / 60]], v)
    const full = trace.findIndex((o) => o.steer === 1)
    assert.ok(full >= 0 && Math.abs((full + 1) / 60 - seconds) <= 1 / 60 + 1e-9, `${v}: ${full}`)
  }
  assert.ok(rampTime(v52, KEY_STEER_SCALE[0]) > rampTime(v52) && rampTime(v52, KEY_STEER_SCALE[2]) < 0.25)
})

test('release returns to centre in 0.12 s and a direction change crosses zero quickly', () => {
  const held = keys([[right, 1]]).state
  assert.equal(keyOutput(held).steer, 1)
  const release = keys([[none, 0.2]], v52, 1, held).trace
  const centred = release.findIndex((o) => o.steer === 0)
  assert.equal(centred + 1, 8) // the first 60 Hz frame at or after 0.12 s
  const swap = keys([[left, 0.5]], v52, 1, held).trace
  const crossing = swap.findIndex((o) => o.steer <= 0) + 1
  const fromCentre = keys([[left, 0.5]]).trace.findIndex((o) => o.steer === -1) + 1
  assert.ok(crossing <= 8 && crossing < fromCentre / 2, `${crossing} vs ${fromCentre}`)
  assert.equal(swap.at(-1).steer, -1)
  // Both keys together centre the wheel.
  assert.equal(keys([[{ left: true, right: true }, 0.2]], v52, 1, held).state.h, 0)
})

test('the accelerator opens at once, reaches full in 0.2 s and lifts instantly', () => {
  let state = advanceKeys(keyState(), { gas: true }, 0)
  assert.equal(keyOutput(state).gas, 0.4)
  const { trace, state: open } = keys([[{ gas: true }, 0.25]])
  assert.ok(trace[1].gas > 0.4 && trace[1].gas < 0.5)
  assert.equal(
    trace.findIndex((o) => o.gas === 1),
    12,
  ) // 0.2 s after the first frame
  assert.equal(keyOutput(advanceKeys(open, none, DT)).gas, 0)
})

test('Auto gives each device its own profile and the overrides change only keys and arrows', () => {
  const table = {
    auto: { keyboard: 'keyboard', touch: 'analog', controller: 'analog' },
    keyboard: { keyboard: 'keyboard', touch: 'keyboard', controller: 'analog' },
    controller: { keyboard: 'analog', touch: 'analog', controller: 'analog' },
  }
  for (const [mode, devices] of Object.entries(table))
    for (const [device, profile] of Object.entries(devices))
      assert.equal(inputProfile(mode, device), profile, mode + ' ' + device)
  assert.equal(inputProfile(null, 'keyboard'), 'keyboard')
  for (const bad of [null, '', 'pad', '1']) assert.equal(validInputMode(bad), 'auto')
  for (const bad of [NaN, 2, -3, '1']) assert.equal(validKeySteer(bad), 0)
  assert.equal(validKeySteer(-1), -1)
})

const idle = { left: 0, right: 0, gas: 0, brake: 0, clutch: 0 }
// Run the real per-frame path: ramp the holds, then combine every device.
function drive(mode, frames, { keys = idle, touch = idle, pad = null, away = true }) {
  let state = keyState(),
    control
  for (let i = 0; i < frames; i++) {
    state = advanceKeys(state, rampedHolds(mode, keys, touch), DT, v52, 1, away)
    control = combineInput({ mode, keys, touch, pad, shaped: keyOutput(state), away })
  }
  return control
}
const key = (held) => ({ ...idle, ...held })
// An idle standard pad after the dead zone: every analog value is zero.
const idlePad = { steer: 0, gas: 0, brake: 0, clutch: false }

test('Auto with an idle connected pad still ramps keys and passes analog devices through', () => {
  for (const pad of [null, idlePad]) {
    assert.equal(drive('auto', 6, { keys: key({ right: 1 }), pad }).steer.toFixed(3), '0.200')
    assert.equal(drive('auto', 60, { keys: key({ right: 1 }), pad }).steer, 1)
  }
  // A stick, triggers and touch slides keep their exact values in Auto.
  const stick = { steer: -0.37, gas: 0.62, brake: 0.11, clutch: false }
  assert.deepEqual(drive('auto', 3, { pad: stick }), { ...stick, clutch: false })
  const slide = key({ left: 0.45, gas: 0.8 })
  const touched = drive('auto', 3, { touch: slide })
  assert.equal(touched.steer, -0.45)
  assert.equal(touched.gas, 0.8)
})

test('mixed devices: shaped key steering with a pad trigger, and the stick when keys rest', () => {
  const mixed = drive('auto', 6, { keys: key({ left: 1 }), pad: { ...idlePad, gas: 0.7 } })
  assert.equal(mixed.steer.toFixed(3), '-0.200')
  assert.equal(mixed.gas, 0.7)
  // Keys take priority while they steer. A resting key hands over to the stick.
  assert.equal(
    drive('auto', 6, { keys: key({ left: 1 }), pad: { ...idlePad, steer: 0.5 } }).steer.toFixed(3),
    '-0.200',
  )
  assert.equal(drive('auto', 6, { keys: key({ gas: 1 }), pad: { ...idlePad, steer: 0.5 } }).steer, 0.5)
  // The keyboard accelerator ramps after launch but stays digital on the grid.
  assert.ok(drive('auto', 3, { keys: key({ gas: 1 }) }).gas < 0.6)
  assert.equal(drive('auto', 3, { keys: key({ gas: 1 }), away: false }).gas, 1)
  assert.equal(drive('auto', 3, { keys: key({ gas: 1 }), pad: { ...idlePad, gas: 0.9 } }).gas, 0.9)
  assert.equal(drive('auto', 1, { keys: key({ clutch: 1 }) }).clutch, true)
  assert.equal(drive('auto', 1, { pad: { ...idlePad, clutch: true } }).clutch, true)
})

test('the Keyboard override ramps touch arrows and Controller restores instant keys', () => {
  const arrow = key({ right: 1 })
  assert.equal(drive('auto', 6, { touch: arrow }).steer, 1)
  assert.equal(drive('keyboard', 6, { touch: arrow }).steer.toFixed(3), '0.200')
  assert.equal(drive('keyboard', 60, { touch: arrow }).steer, 1)
  // Sliding a thumb back still unwinds a ramped arrow.
  assert.equal(drive('keyboard', 60, { touch: key({ right: 0.5 }) }).steer, 0.5)
  assert.equal(drive('keyboard', 6, { keys: key({ right: 1 }) }).steer.toFixed(3), '0.200')
  // Controller: keys are instant and the accelerator is digital.
  const direct = drive('controller', 1, { keys: key({ left: 1, gas: 1 }) })
  assert.deepEqual([direct.steer, direct.gas], [-1, 1])
  assert.equal(drive('controller', 6, { touch: key({ left: 0.4 }) }).steer, -0.4)
  // No mode ever ramps a stick or trigger.
  for (const mode of ['auto', 'keyboard', 'controller'])
    assert.deepEqual(drive(mode, 2, { pad: { steer: 0.21, gas: 0.33, brake: 0, clutch: false } }), {
      steer: 0.21,
      gas: 0.33,
      brake: 0,
      clutch: false,
    })
})

// Same car, speed and corner. Record the rack angle for a 100 ms key tap,
// once as the old instant ±1 and once through the progressive profile.
test('in the real sim a progressive tap turns the rack far less than an instant tap', () => {
  const run = (inputs) => {
    const c = { ...makeCar(0), s: 120, d: 0, v: v52, start: 'away' }
    let max = 0
    for (const input of inputs) {
      step(c, input, DT, { difficulty: 'intermediate' })
      max = Math.max(max, Math.abs(c.steer))
    }
    return { max, c }
  }
  const frames = 36
  const old = Array.from({ length: frames }, (_, i) => ({ gas: 0.3, brake: 0, steer: i < 6 ? 1 : 0 }))
  let state = keyState()
  const progressive = Array.from({ length: frames }, (_, i) => {
    state = advanceKeys(state, i < 6 ? right : none, DT, v52)
    return { gas: 0.3, brake: 0, steer: keyOutput(state).steer }
  })
  const a = run(old),
    b = run(progressive)
  const deg = (x) => (x * 180) / Math.PI
  // Peak rack angle after a 100 ms tap at 52 km/h.
  assert.ok(deg(a.max) > 8.5 && deg(a.max) < 10.5, 'old ' + deg(a.max))
  assert.ok(deg(b.max) > 0.5 && deg(b.max) < 3.5, 'progressive ' + deg(b.max))
  assert.ok(b.max < a.max * 0.35)
  assert.ok(Math.abs(b.c.hdg) < Math.abs(a.c.hdg))
  // Holding still reaches the same full lock.
  let held = keyState()
  const c = { ...makeCar(0), s: 120, d: 0, v: v52, start: 'away' }
  for (let i = 0; i < 60; i++) {
    held = advanceKeys(held, right, DT, c.v)
    c.v = v52
    step(c, { gas: 0, brake: 0, steer: keyOutput(held).steer }, DT, { difficulty: 'intermediate' })
  }
  assert.ok(Math.abs(c.steer - lock(v52)) < 0.01)
  console.log(
    `# 100 ms tap at 52 km/h: instant ±1 peak ${deg(a.max).toFixed(2)}°, progressive peak ${deg(b.max).toFixed(2)}°`,
  )
})

// One frame sequence across devices and the launch, as main.js runs it.
function sequence(mode, steps) {
  let state = keyState()
  return steps.map(({ keys = idle, touch = idle, pad = null, away = true }) => {
    state = advanceKeys(state, rampedHolds(mode, keys, touch), DT, v52, 1, away)
    return combineInput({ mode, keys, touch, pad, shaped: keyOutput(state), away })
  })
}

test('a held keyboard accelerator stays at full through the launch', () => {
  const w = key({ gas: 1 })
  // W pressed a frame before the clutch release, and W held for longer.
  for (const before of [1, 30]) {
    const gas = sequence('auto', [
      ...Array.from({ length: before }, () => ({ keys: w, away: false })),
      ...Array.from({ length: 20 }, () => ({ keys: w, away: true })),
    ]).map((c) => c.gas)
    assert.deepEqual(new Set(gas), new Set([1]), `held ${before} frames: ${gas}`)
  }
  // Pressed only after launch, it still ramps from 0.4.
  const late = sequence('auto', [{ away: false }, { keys: w }, { keys: w }])
  assert.equal(late[1].gas, 0.4)
  assert.ok(late[2].gas > 0.4 && late[2].gas < 0.5)
})

test('a released steering key hands over to the stick and touch at once', () => {
  const stick = { ...idlePad, steer: 0.5 }
  for (const mode of ['auto', 'keyboard', 'controller']) {
    const [, , , released] = sequence(mode, [
      { keys: key({ left: 1 }), pad: stick },
      { keys: key({ left: 1 }), pad: stick },
      { keys: key({ left: 1 }), pad: stick },
      { pad: stick },
    ])
    assert.equal(released.steer, 0.5, mode)
  }
  const [, released] = sequence('auto', [{ keys: key({ right: 1 }) }, { touch: key({ left: 0.6 }) }])
  assert.equal(released.steer, -0.6)
  // With nothing else steering, the key still unwinds smoothly.
  const [, , , unwind] = sequence('auto', [
    { keys: key({ right: 1 }) },
    { keys: key({ right: 1 }) },
    { keys: key({ right: 1 }) },
    {},
  ])
  assert.ok(unwind.steer > 0)
})

// The public guide must name the same buttons the game uses.
test('the How to play guide keeps Cross / A for the clutch and L1 exclusively for downshifts', () => {
  const html = readFileSync(new URL('../../how-to-play.html', import.meta.url), 'utf8')
  const row = (name) =>
    [...html.matchAll(/<tr>([\s\S]*?)<\/tr>/g)]
      .map((m) => [...m[1].matchAll(/<t[hd][^>]*>([^<]*)<\/t[hd]>/g)].map((c) => c[1].trim()))
      .find((cells) => cells[0] === name)
  assert.deepEqual(row('Clutch'), ['Clutch', 'Shift', 'Cross / A', 'Clutch'])
  assert.deepEqual(row('Accelerate'), ['Accelerate', 'W or ↑', 'R2 / RT', 'Gas'])
  assert.deepEqual(row('Brake'), ['Brake', 'S or ↓', 'L2 / LT', 'Brake'])
  assert.deepEqual(row('Downshift'), ['Downshift', 'Q', 'L1 / LB', '−'])
  assert.deepEqual(row('Upshift'), ['Upshift', 'E', 'R1 / RB', '+'])
  assert.equal(html.match(/\bL1\b/g)?.length, 1, 'Only the downshift row uses L1')
})
