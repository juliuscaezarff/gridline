// These labels only change the guide. Every input stays live, including
// when someone previews another device without connecting it.
const inputs = {
  keys: { clutch: 'Shift', gas: 'W', brake: 'S', steer: 'A / D', down: 'Q', up: 'E' },
  touch: { clutch: 'Clutch', gas: 'Gas', brake: 'Brake', steer: 'Arrows', down: '−', up: '+' },
}

export const picker = `<div class="hint-picker" role="group" aria-label="Show controls for">
  <button data-a="hint-keys">Keyboard</button>
  <button data-a="hint-pad">Controller</button>
  <button data-a="hint-touch">Touch</button>
</div>`

export function guideHints(app, layout) {
  let choice
  return {
    layout,
    select(device) {
      choice = device
    },
    device(pedal = false) {
      if (choice) return choice
      if (pedal || app.hasAttribute('data-gamepad')) return 'pad'
      // Match the cockpit. A secondary touchscreen on a laptop alone
      // doesn't make the on-screen pedals available.
      return app.dataset.input !== 'keys' && matchMedia('(pointer: coarse), (hover: none)').matches
        ? 'touch'
        : 'keys'
    },
    paint(device) {
      const hints = device === 'pad' ? layout.buttons : inputs[device]
      const group = app.querySelector('.hint-picker')
      if (group.dataset.device === device && group.dataset.layout === layout.family) return hints
      group.dataset.device = device
      group.dataset.layout = layout.family
      for (const button of group.children)
        button.setAttribute('aria-pressed', button.dataset.a === 'hint-' + device)
      for (const label of app.querySelectorAll('[data-hint]')) label.textContent = hints[label.dataset.hint]
      return hints
    },
  }
}
