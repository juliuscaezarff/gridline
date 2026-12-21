import { test } from 'node:test'
import assert from 'node:assert/strict'
import { controller, steeringAxis } from '../../src/ui/controls.js'

function device(t) {
  const pad = {
    id: 'Wireless Controller (STANDARD GAMEPAD Vendor: 054c Product: 09cc)',
    index: 1,
    connected: true,
    mapping: 'standard',
    axes: [0, 0, 0, 0],
    buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })),
  }
  const slots = [null, pad]
  Object.defineProperty(navigator, 'getGamepads', { configurable: true, value: () => slots })
  t.after(() => delete navigator.getGamepads)
  function set(i, value) {
    pad.buttons[i] = { pressed: value > 0.5, value }
  }
  return { pad, slots, set, controls: controller() }
}

test('missing, denied, disconnected and unmapped controllers supply no input', (t) => {
  const { controls, pad } = device(t)
  pad.mapping = ''
  assert.equal(controls.read(0, true), null)
  pad.mapping = 'standard'
  pad.connected = false
  assert.equal(controls.read(10, true), null)
  Object.defineProperty(navigator, 'getGamepads', {
    value: () => {
      throw new DOMException('Gamepad API denied', 'SecurityError')
    },
  })
  assert.equal(controls.read(20, true), null)
  delete navigator.getGamepads
  assert.equal(controls.read(30, true), null)
})

test('analog steering, glance and triggers have independent dead zones and full range', (t) => {
  const { controls, pad, set } = device(t)
  pad.axes[0] = 0.05
  set(7, 0.03)
  const initial = controls.read(0, true)
  for (const name of ['steer', 'look', 'gas', 'brake']) assert.equal(initial[name], 0)
  assert.equal(initial.used, false)
  pad.axes = [-0.7, 0, 1, 0]
  set(7, 0.7)
  set(6, 1)
  const driving = controls.read(20, true)
  assert.equal(driving.steer, steeringAxis(-0.7))
  assert.equal(driving.look, 1)
  assert.ok(driving.gas > 0.68 && driving.gas < 0.7)
  assert.equal(driving.brake, 1)
  assert.equal(driving.command, undefined)
})

test('menu movement repeats with hysteresis, and a held Cross cannot select twice', (t) => {
  const { controls, pad, set } = device(t)
  const command = (now) => controls.read(now, false).command
  assert.equal(command(0), undefined)
  pad.axes[1] = 0.42
  assert.equal(command(10), undefined)
  pad.axes[1] = 0.85
  assert.equal(command(20), 'down')
  pad.axes[1] = 0.5
  assert.equal(command(180), undefined)
  assert.equal(command(415), 'down')
  assert.equal(command(479), undefined)
  assert.equal(command(560), 'down')
  set(0, 1)
  assert.equal(command(580), 'select')
  assert.equal(command(1600), undefined)
  set(0, 0)
  pad.axes[1] = 0.12
  assert.equal(command(1800), undefined)
  set(12, 1)
  assert.equal(command(1850), 'up')
  controls.reset()
  assert.equal(controls.read(1900, true).command, undefined)
  set(12, 0)
  controls.read(1950, true)
  set(12, 1)
  assert.equal(controls.read(2000, true).command, 'hud')
})

test('returning the stick to centre cannot change the next row or reverse a value', (t) => {
  const { controls, pad } = device(t)
  const move = (time, x, y) => {
    pad.axes = [x, y]
    return controls.read(time, false).command
  }
  assert.equal(move(0, 0, 0), undefined)
  assert.equal(move(10, 0, 1), 'down')
  assert.equal(move(30, 0.4, 0.2), undefined)
  assert.equal(move(530, 0.4, 0.2), undefined)
  assert.equal(move(550, 0.6, 0.2), 'right')
  assert.equal(move(570, -0.4, 0), undefined)
})

test('focus return, pad replacement and hotplug require fresh launch and button presses', (t) => {
  const { controls, pad, set, slots } = device(t)
  const held = () => {
    const sample = controls.read(100, true)
    assert.equal(sample.command, undefined)
    assert.equal(sample.clutch, false)
    assert.equal(sample.blocked, true)
    assert.equal(sample.gas, 0)
    assert.equal(sample.brake, 0)
    assert.equal(sample.steer, 0)
    assert.equal(sample.look, 0)
  }
  for (const i of [0, 4, 5, 6, 7, 9]) set(i, 1)
  pad.axes = [1, 0, -1, 0]
  held()
  controls.reset()
  held()
  set(0, 0)
  held()
  set(7, 0)
  assert.equal(controls.read(200, true).blocked, false)
  set(0, 1)
  set(7, 0.8)
  const engaged = controls.read(240, true)
  assert.equal(engaged.clutch, true)
  assert.equal(engaged.command, undefined)
  assert.ok(engaged.gas > 0.75)
  set(4, 0)
  controls.read(250, true)
  set(4, 1)
  const downshift = controls.read(260, true)
  assert.equal(downshift.command, 'downshift')
  assert.equal(downshift.clutch, true)
  slots[0] = { ...pad, index: 0 }
  assert.equal(controls.read(300, true).fresh, false)
  slots[1] = null
  held()
  assert.equal(controls.disconnect(1), false)
  assert.equal(controls.disconnect(0), true)
  held()
  slots[0] = null
  assert.equal(controls.read(400, true), null)
  slots[1] = pad
  held()
})

test('the driving overlay shares only menu actions and keeps the stick for steering', (t) => {
  const { controls, pad, set } = device(t)
  controls.read(0, true, true)
  pad.axes[0] = 1
  set(12, 1)
  const sample = controls.read(20, true, true)
  assert.equal(sample.command, 'up')
  assert.equal(sample.steer, 1)
  set(0, 1)
  assert.equal(controls.read(40, true, true).command, 'select')
  set(0, 0)
  set(12, 0)
  set(5, 1)
  assert.equal(controls.read(60, true, true).command, 'upshift')
})

test('an unavailable or refusing vibration actuator never interrupts driving', (t) => {
  const { controls, pad } = device(t)
  controls.read(0, true)
  const car = { impact: 0.9, skid: 0.5 }
  controls.vibrate(car, 10)
  pad.vibrationActuator = {
    playEffect: () => {
      throw new Error('unavailable')
    },
  }
  controls.vibrate(car, 100)
  pad.vibrationActuator.playEffect = () => Promise.reject(new Error('detached'))
  controls.vibrate(car, 400)
  assert.equal(controls.read(500, true).fresh, false)
})

test('Cross holds the clutch while driving and selects only in menus, L1 only shifts down', (t) => {
  const { controls, set } = device(t)
  controls.read(0, true)
  set(4, 1)
  let sample = controls.read(20, true)
  assert.equal(sample.command, 'downshift')
  assert.equal(sample.clutch, false)
  set(4, 0)
  set(0, 1)
  sample = controls.read(40, true)
  assert.equal(sample.clutch, true)
  assert.equal(sample.command, undefined)
  assert.equal(sample.used, true)
  // A clutch held into a menu never selects, and stays off there.
  sample = controls.read(60, false)
  assert.equal(sample.command, undefined)
  assert.equal(sample.clutch, false)
  set(0, 0)
  controls.read(80, false)
  set(0, 1)
  sample = controls.read(100, false)
  assert.equal(sample.command, 'select')
  assert.equal(sample.clutch, false)
  // Cross still held from that selection is not a clutch on the grid.
  sample = controls.read(120, true)
  assert.equal(sample.clutch, false)
  assert.equal(sample.blocked, true)
  assert.equal(sample.command, undefined)
  set(0, 0)
  assert.equal(controls.read(140, true).blocked, false)
  set(0, 1)
  assert.equal(controls.read(160, true).clutch, true)
})

test('a launch lesson keeps Cross for the clutch inside a menu', (t) => {
  const { controls, set } = device(t)
  controls.read(0, false, true, true)
  set(0, 1)
  set(7, 0.5)
  const sample = controls.read(20, false, true, true)
  assert.equal(sample.command, undefined)
  assert.equal(sample.clutch, true)
  assert.ok(sample.gas > 0.45)
  // Pressing Cross to open the lesson must be released before it counts.
  set(0, 0)
  set(7, 0)
  controls.read(40, false, true, false)
  set(0, 1)
  assert.equal(controls.read(60, false, true, false).command, 'select')
  const held = controls.read(80, false, true, true)
  assert.equal(held.clutch, false)
  assert.equal(held.blocked, true)
  set(0, 0)
  controls.read(100, false, true, true)
  set(0, 1)
  assert.equal(controls.read(120, false, true, true).clutch, true)
})

test('menu changes and reconnects require fresh directions and a new Menu press', (t) => {
  const { controls, pad, set } = device(t)
  const read = (time, page) => controls.read(time, false, true, false, page).command
  assert.equal(read(0, 'home'), undefined)
  pad.axes[0] = 0.4
  assert.equal(read(1, 'home'), undefined)
  pad.axes[0] = 1
  assert.equal(read(10, 'home'), 'right')
  assert.equal(read(450, 'garage'), undefined)
  pad.axes = [0.2, 0.4]
  assert.equal(read(600, 'garage'), undefined)
  pad.axes = [0, 1]
  assert.equal(read(1000, 'garage'), undefined)
  pad.axes = [0, 0]
  assert.equal(read(1100, 'garage'), undefined)
  set(14, 1)
  assert.equal(read(1200, 'garage'), 'left')
  assert.equal(read(1600, 'garage'), 'left')
  set(9, 1)
  assert.equal(read(1650, 'garage'), 'pause')
  assert.equal(read(1950, 'single'), undefined)
  set(14, 0)
  controls.reset()
  assert.equal(read(2000, 'single'), undefined)
  set(9, 0)
  assert.equal(read(2100, 'single'), undefined)
  set(9, 1)
  assert.equal(read(2200, 'single'), 'pause')
  assert.equal(controls.read(2300, true).command, undefined)
})
