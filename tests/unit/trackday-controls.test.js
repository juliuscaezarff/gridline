import { test } from 'node:test'
import assert from 'node:assert/strict'
import { controls } from '../../src/trackday/controls.js'
import { controller } from '../../src/ui/controls.js'
import { advanceKeys, combineInput, keyOutput, keyState, rampedHolds } from '../../src/ui/input-profile.js'

const DT = 1 / 60
const idle = { left: 0, right: 0, gas: 0, brake: 0 }

// Drive the actual event listeners. Compare against GP's per-frame path in
// src/main.js using a second controller reading the same standard pad.
function driver(t) {
  const life = new AbortController()
  const pad = {
    id: 'Standard controller',
    mapping: 'standard',
    index: 0,
    connected: true,
    axes: [0, 0, 0, 0],
    buttons: Array.from({ length: 17 }, () => ({ value: 0, pressed: false })),
  }
  Object.defineProperty(navigator, 'getGamepads', { configurable: true, value: () => [pad] })
  globalThis.HTMLInputElement = class {}
  globalThis.window = new EventTarget()
  globalThis.document = Object.assign(new EventTarget(), {
    body: { classList: { add() {}, remove() {} } },
    querySelectorAll: () => [],
    querySelector: () => null,
  })
  t.after(() => {
    life.abort()
    delete navigator.getGamepads
    delete globalThis.window
    delete globalThis.document
    delete globalThis.HTMLInputElement
  })
  let driving = true
  const road = controls(new EventTarget(), {
    signal: life.signal,
    driving: () => driving,
    garage: () => false,
    action: (id) => {
      if (id === 'reset') road.reset()
    },
    suspend() {},
    resume() {},
  })
  const gp = controller()
  let keyboard = keyState()
  let now = 0

  function frame({ keys = {}, touch = {}, dt = DT, speed = 0, away = true } = {}) {
    now += dt * 1000
    road.poll(now, dt)
    const sample = gp.read(now, driving)
    if (!driving) return
    const actual = road.read(dt, speed, away)
    const devices = { keys: { ...idle, ...keys }, touch: { ...idle, ...touch } }
    const held = rampedHolds('auto', devices.keys, devices.touch)
    keyboard = advanceKeys(keyboard, held, dt, speed, 1, away)
    const { steer, gas, brake } = combineInput({
      mode: 'auto',
      ...devices,
      shaped: keyOutput(keyboard),
      away,
      pad: sample,
    })
    assert.deepEqual(actual, { steer, gas, brake }, `GP trace at ${now} ms, ${speed} m/s`)
    return actual
  }
  function event(type, fields = {}) {
    window.dispatchEvent(Object.assign(new Event(type), fields))
    if (type === 'blur') {
      gp.reset()
      keyboard = keyState()
    }
  }
  return {
    road,
    pad,
    frame,
    event,
    button(index, value) {
      pad.buttons[index] = { value, pressed: value > 0.5 }
    },
    drive(active) {
      driving = active
      road.release()
      gp.reset()
      keyboard = keyState()
    },
    down: (code) => event('keydown', { code }),
    up: (code) => event('keyup', { code }),
    hold(pointerId, hold) {
      const el = { dataset: { hold }, setPointerCapture() {} }
      window.closest = () => el
      event('pointerdown', { pointerId, button: 0, clientX: 100, clientY: 100 })
    },
  }
}

test('Track Day keys follow GP at changing speeds, on the grid, when reversing and releasing', (t) => {
  const { road, down, up, frame } = driver(t)
  assert.equal(road.device(), 'keyboard')
  down('KeyW')
  assert.equal(frame({ away: false, keys: { gas: 1 } }).gas, 1)
  assert.equal(frame({ keys: { gas: 1 } }).gas, 1)
  up('KeyW')
  frame()
  down('ArrowUp')
  down('KeyD')
  for (let i = 0; i < 40; ++i) {
    const sample = frame({ keys: { gas: 1, right: 1 }, speed: 10 + 2 * i })
    if (!i) assert.equal(sample.gas, 0.4)
  }
  up('ArrowUp')
  down('KeyA')
  frame({ keys: { left: 1, right: 1 }, speed: 90 })
  up('KeyD')
  down('Space')
  down('ArrowDown')
  up('Space')
  for (const dt of [0.006, 0.012, 0.022, 0.05, 0.1, 0.014])
    frame({ keys: { left: 1, brake: 1 }, dt, speed: 64 })
  up('KeyA')
  up('ArrowDown')
  for (let i = 0; i < 10; ++i) frame()
})

test('Track Day blends GP analog triggers and stick with touch slides and key priority', (t) => {
  const { road, pad, button, frame, down, up, hold, event } = driver(t)
  frame()
  for (const value of [0.03, 0.05, 0.08, 0.3, 0.74, 1, 0]) {
    pad.axes[0] = -value
    button(7, value)
    button(6, value / 2)
    frame()
  }
  assert.equal(road.device(), 'controller')
  pad.axes[0] = 0.83
  button(7, 0.7)
  down('ArrowLeft')
  for (let i = 0; i < 6; i++) frame({ keys: { left: 1 }, speed: 60 })
  up('ArrowLeft')
  assert.ok(frame().steer > 0)
  hold(1, 'right')
  hold(2, 'gas')
  hold(3, 'brake')
  frame({ touch: { right: 1, gas: 1, brake: 1 } })
  event('pointermove', { pointerId: 1, clientX: 60, clientY: 100 })
  event('pointermove', { pointerId: 2, clientX: 100, clientY: 134 })
  event('pointermove', { pointerId: 3, clientX: 100, clientY: 122 })
  frame({ touch: { right: 0.5, gas: 0.6, brake: 0.8 } })
  event('pointercancel', { pointerId: 1 })
  event('lostpointercapture', { pointerId: 2 })
  event('pointerup', { pointerId: 3 })
  frame()
  pad.connected = false
  frame()
  hold(4, 'left')
  event('pointermove', { pointerId: 4, clientX: 125, clientY: 100 })
  frame({ touch: { left: 0.75 } })
  assert.equal(road.device(), 'touch')
  down('KeyS')
  frame({ keys: { brake: 1 }, touch: { left: 0.75 } })
  assert.equal(road.device(), 'keyboard')
  event('blur')
  event('focus')
  frame()
})

test('Track Day rearms held triggers after menu, grid, focus and pad transitions', (t) => {
  const { road, pad, button, frame, drive, event } = driver(t)
  drive(false)
  frame()
  button(7, 1)
  frame()
  drive(true)
  for (let i = 0; i < 4; i++) assert.equal(frame({ away: false }).gas, 0)
  button(7, 0)
  frame({ away: false })
  button(7, 1)
  assert.equal(frame({ away: false }).gas, 1)
  assert.equal(frame().gas, 1)
  for (const transition of ['menu', 'focus', 'reconnect']) {
    if (transition === 'menu') {
      drive(false)
      frame()
      drive(true)
    } else if (transition === 'focus') {
      event('blur')
      event('focus')
    } else {
      pad.connected = false
      frame()
      pad.connected = true
    }
    assert.equal(frame().gas, 0)
    button(7, 0)
    frame()
    button(7, 1)
    assert.equal(frame().gas, 1)
  }
  assert.equal(road.device(), 'controller')
})

test('Recovery waits for one sample, never repeats while held and clears on blur', (t) => {
  const { road, button, frame, down, event } = driver(t)
  frame()
  down('KeyR')
  frame()
  frame()
  assert.equal(road.takeReset(), true)
  event('keydown', { code: 'KeyR', repeat: true })
  assert.equal(road.takeReset(), false)
  button(2, 1)
  for (let i = 0; i < 6; i++) {
    frame()
    if (i % 3 === 2) assert.equal(road.takeReset(), i === 2)
  }
  down('KeyR')
  event('blur')
  assert.equal(road.takeReset(), false)
})
