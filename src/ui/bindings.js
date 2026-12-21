import { layouts, face } from './controller-layout.js'

const cap = (label) => `<kbd>${label}</kbd>`
const pair = (first, second) => cap(first) + cap(second)
const or = '<span class="key-or">or</span>'
const arrow = (
  direction,
) => `<svg class="key-arrow" role="img" aria-label="${direction} arrow" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" stroke-linecap="round">
  <path transform="rotate(${{ Up: 0, Right: 90, Down: 180, Left: -90 }[direction]} 10 10)" d="M10 17V3M3 10l7-7 7 7"/>
</svg>`

// The two panels share the same control. Keep its native buttons mounted
// when the driver picks a layout or a controller connects.
export const layoutPicker = `<div class="layout-picker" role="group" aria-labelledby="layout-title">
  <div><small id="layout-title">Controller layout</small><output></output></div>
  <div>${Object.entries(layouts)
    .map(([key, name]) => `<button data-a="layout-${key}">${name}</button>`)
    .join('')}</div>
</div>`

export function paintLayout(app, layout) {
  const picker = app.querySelector('.layout-picker')
  if (!picker) return
  for (const button of picker.querySelectorAll('button'))
    button.setAttribute('aria-pressed', button.dataset.a === 'layout-' + layout.choice)
  const pad = layout.buttons
  picker.querySelector('output').textContent = layout.family === 'both' ? 'Both layouts' : pad.launch
  const reference = app.querySelector('.pad-bindings')
  if (reference) reference.innerHTML = bindings(true, pad)
}

function bindings(controller, pad) {
  const rows = [
    ['Hold clutch', cap('Shift'), face(pad.clutch)],
    ['Accelerate', cap('W') + or + cap(arrow('Up')), cap(pad.gas)],
    ['Brake', cap('S') + or + cap(arrow('Down')) + or + cap('Space'), cap(pad.brake)],
    ['Steer', pair('A', 'D') + or + pair(arrow('Left'), arrow('Right')), pad.steer],
    ['Shift down', cap('Q'), cap(pad.down)],
    ['Shift up', cap('E'), cap(pad.up)],
    ['Glance left', cap('Z'), 'Right stick ' + arrow('Left')],
    ['Glance right', cap('X'), 'Right stick ' + arrow('Right')],
    ['Wide mirror', cap('C'), face(pad.mirror)],
    ['Toggle HUD', cap('H'), 'D-pad ' + arrow('Up')],
    ['Recover & repair', cap('R'), face(pad.recover)],
    ['Race menu', cap('Esc'), cap(pad.menu)],
  ]
  const tip = controller
    ? `Use the D-pad or left stick. Move up or down to a setting, then left or right to change it. ${pad.menu} confirms the Garage or starts the race or qualifying in Single player or as host. For actions, press ${pad.clutch} to select and ${pad.back} to go back. In Inspect car, orbit with the right stick and zoom with ${pad.brake} or ${pad.gas}.`
    : 'Tap a steering key to correct your line. Hold it to turn.'
  return `<dl class="bindings">
  ${rows.map(([action, keyboard, binding]) => `<div><dt>${action}</dt><dd>${controller ? binding : keyboard}</dd></div>`).join('')}
</dl><p class="device-tip">${tip}</p>`
}

export function selectBindings(app, controller, layout) {
  const tabs = app.querySelectorAll('.binding-tabs button')
  const selected = tabs[Number(controller)]
  for (const tab of tabs) {
    tab.setAttribute('aria-selected', tab === selected)
    tab.tabIndex = tab === selected ? 0 : -1
  }
  const panel = app.querySelector('#bindings')
  panel.setAttribute('aria-labelledby', selected.id)
  if (controller) {
    panel.innerHTML = layoutPicker + '<div class="pad-bindings"></div>'
    paintLayout(app, layout)
    app.querySelector('#sheet').scrollTop = 0
  } else panel.innerHTML = bindings(false, layout.buttons)
  selected.focus({ preventScroll: true })
}
