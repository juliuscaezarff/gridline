import test from 'node:test'
import assert from 'node:assert/strict'
import { controllerLayout, detectLayout, layouts } from '../../src/ui/controller-layout.js'
import { controller } from '../../src/ui/controls.js'

test('Auto recognizes standard pad names and vendor IDs, leaving ambiguous devices unassigned', () => {
  for (const id of [
    'DualSense Edge Wireless Controller',
    'DualSense (XInput STANDARD GAMEPAD)',
    'DUALSHOCK 4 Wireless Controller',
    'Sony Interactive Entertainment Wireless Controller',
    'PLAYSTATION(R)3 Controller',
    'Wireless Controller (STANDARD GAMEPAD Vendor: 054c Product: 09cc)',
    '054C-0CE6-Wireless Controller',
    'HID VID_054C_PID_0CE6',
  ])
    assert.equal(detectLayout(id), 'playstation', id)
  for (const id of [
    'EvoFox Elite X',
    'EVO FOX',
    'Xbox Wireless Controller',
    'XInput STANDARD GAMEPAD',
    '045e-02ea',
  ])
    assert.equal(detectLayout(id), 'xbox', id)
  for (const id of [
    '',
    undefined,
    'Wireless Controller',
    'USB Gamepad',
    'Pro Controller',
    'Linux Input',
    'Gamepad (Vendor: 1234 Product: 054c)',
  ])
    assert.equal(detectLayout(id), 'both', id)
})

test('a layout override survives pad changes and Auto uses the current family immediately', () => {
  assert.deepEqual(Object.values(layouts), ['Auto-detect', 'PlayStation', 'Xbox / EvoFox'])
  for (const invalid of [null, '', 'constructor', '__proto__', 'keyboard', 'unrecognized'])
    assert.equal(controllerLayout(invalid).choice, 'auto')
  const layout = controllerLayout('xbox')
  assert.equal(layout.buttons.launch, 'A + RT')
  assert.equal(layout.cockpit, null)
  assert.equal(layout.observe({ id: 'DualSense' }), true)
  assert.equal(layout.observe({ id: 'EvoFox' }), false)
  assert.equal(layout.observe({ id: 'DualSense' }), false)
  assert.equal(layout.buttons.launch, 'A + RT')
  assert.equal(layout.cockpit.hold, 'A')
  assert.equal(layout.observe(), true)
  assert.equal(layout.cockpit, null)
  assert.equal(layout.observe({ id: 'DualSense' }), true)
  layout.choice = 'auto'
  assert.equal(layout.buttons.launch, 'Cross × + R2')
  assert.equal(layout.observe({ id: 'DualShock 4' }), false)
  assert.equal(layout.observe(), true)
  assert.equal(layout.cockpit, null)
  assert.equal(layout.buttons.clutch, 'Cross / A')
  assert.equal(layout.buttons.recover, 'Square / X')
  assert.equal(layout.buttons.gas, 'R2 / RT')
  assert.equal(layout.buttons.shortcut, 'Menu / Options')
  layout.observe({ id: 'Wireless Controller' })
  assert.equal(layout.cockpit.hold, 'Cross/A')
})

test('labels track the same standard pad as the controls, even with multiple devices', (t) => {
  const pad = (index, id) => ({ index, id, connected: true, mapping: 'standard', buttons: [], axes: [] })
  const slots = [null, pad(1, 'EvoFox'), pad(2, 'PlayStation')]
  Object.defineProperty(navigator, 'getGamepads', { configurable: true, value: () => slots })
  t.after(() => delete navigator.getGamepads)
  const controls = controller()
  const layout = controllerLayout()
  const read = (time) => {
    layout.observe(controls.read(time, false)?.device)
    return layout.family
  }
  assert.equal(read(0), 'xbox')
  slots[0] = pad(0, 'DualSense')
  assert.equal(read(10), 'xbox')
  slots[1].connected = false
  assert.equal(read(20), 'playstation')
  slots[0].mapping = slots[2].mapping = ''
  assert.equal(read(30), 'both')
})

for (const [id, names] of [
  ['EvoFox', ['A', 'B', 'X', 'Y', 'LB', 'RB', 'LT', 'RT', 'Menu / Start']],
  ['DualSense', ['Cross', 'Circle', 'Square', 'Triangle', 'L1', 'R1', 'L2', 'R2', 'Options']],
])
  test(`${id} names the existing physical buttons in menu, grid and driving contexts`, (t) => {
    const pad = { id, index: 0, connected: true, mapping: 'standard', axes: [], buttons: [] }
    Object.defineProperty(navigator, 'getGamepads', { configurable: true, value: () => [pad] })
    t.after(() => delete navigator.getGamepads)
    const layout = controllerLayout()
    const controls = controller()
    const press = (index, driving = true) => {
      pad.buttons = []
      controls.read(0, driving)
      pad.buttons[index] = { value: 1, pressed: true }
      const sample = controls.read(16, driving)
      layout.observe(sample.device)
      return sample
    }
    assert.equal(press(0, false).command, 'select')
    assert.equal(controls.read(32, true).blocked, true)
    assert.equal(press(0).clutch, true)
    assert.equal(press(1, false).command, 'back')
    for (const [index, command] of [
      [2, 'reset'],
      [3, 'mirror'],
      [4, 'downshift'],
      [5, 'upshift'],
      [9, 'pause'],
    ])
      assert.equal(press(index).command, command)
    assert.equal(press(6).brake, 1)
    assert.equal(press(7).gas, 1)
    assert.equal(layout.buttons.shortcut, names[8])
    assert.deepEqual(
      ['clutch', 'back', 'recover', 'mirror', 'down', 'up', 'brake', 'gas', 'menu'].map(
        (key) => layout.buttons[key],
      ),
      names,
    )
  })
