import { controller } from '../ui/controls.js'
import { advanceKeys, combineInput, keyOutput, keyState, rampedHolds } from '../ui/input-profile.js'

const keys = {
  KeyA: 'left',
  ArrowLeft: 'left',
  KeyD: 'right',
  ArrowRight: 'right',
  KeyW: 'gas',
  ArrowUp: 'gas',
  KeyS: 'brake',
  ArrowDown: 'brake',
  Space: 'brake',
}
const shortcuts = { KeyC: 'camera', KeyH: 'lights', KeyR: 'reset', KeyM: 'sound' }
const clamp = (n) => Math.min(1, Math.max(0, n))
const directions = { up: 1, down: 2, left: 3, right: 4 }
const tools = { mirror: 'camera', hud: 'lights', reset: 'reset' }

// Keyboard and pointer events and the polled pad feed the same held controls.
// Consume reset only on a sim tick or outgoing packet, never on a display frame.
export function controls(canvas, { signal, driving, garage, action, orbit, zoom, suspend, resume }) {
  const held = new Set()
  const touches = new Map()
  const drag = new Map()
  const gamepad = controller()
  let keyboard = keyState()
  let lastDevice = 'keyboard'
  let reset = false
  let focused = !document.hidden
  let pad = null
  let previous = null

  function release() {
    held.clear()
    touches.clear()
    drag.clear()
    keyboard = keyState()
    reset = false
    pad = null
    previous = null
    gamepad.reset()
    document.querySelectorAll('.pressed').forEach((el) => el.classList.remove('pressed'))
  }

  function focus(active) {
    if (focused === active) return
    focused = active
    if (!active) {
      release()
      suspend()
    } else resume()
  }
  window.addEventListener('blur', () => focus(false), { signal })
  window.addEventListener('focus', () => focus(!document.hidden), { signal })
  document.addEventListener('visibilitychange', () => focus(!document.hidden && document.hasFocus()), {
    signal,
  })

  window.addEventListener(
    'keydown',
    (event) => {
      if (event.ctrlKey || event.metaKey || event.altKey || event.isComposing) return
      const code = event.code
      document.body.classList.remove('pad')
      if (code === 'Escape') {
        event.preventDefault()
        if (!event.repeat) action('back')
        return
      }
      if (event.target instanceof HTMLInputElement) {
        if (code === 'Enter' && !event.repeat) {
          event.target.blur()
          if (event.target.id === 'code') action('join')
        }
        return
      }
      if (driving()) {
        if (!keys[code] && !shortcuts[code]) return
        event.preventDefault()
        if (!event.repeat) {
          if (keys[code]) {
            held.add(code)
            lastDevice = 'keyboard'
          } else action(shortcuts[code])
        }
      } else if (garage()) {
        if (code === 'ArrowLeft' || code === 'ArrowRight') {
          event.preventDefault()
          action(code === 'ArrowLeft' ? 'prev' : 'next')
        }
        if (code === 'Equal' || code === 'Minus') zoom(code === 'Equal' ? -0.5 : 0.5)
      }
    },
    { signal },
  )
  window.addEventListener('keyup', (event) => held.delete(event.code), { signal })

  const distance = () => {
    const [a, b] = drag.values()
    return Math.hypot(a.x - b.x, a.y - b.y)
  }
  window.addEventListener(
    'pointerdown',
    (event) => {
      document.body.classList.remove('pad')
      if (event.button !== 0) return
      const el = event.target.closest('[data-hold]')
      if (el && driving()) {
        event.preventDefault()
        lastDevice = 'touch'
        el.setPointerCapture(event.pointerId)
        touches.set(event.pointerId, { el, value: 1, x: event.clientX, y: event.clientY })
      } else if (event.target === canvas && garage()) {
        canvas.setPointerCapture(event.pointerId)
        drag.set(event.pointerId, { x: event.clientX, y: event.clientY })
      }
    },
    { signal },
  )
  window.addEventListener(
    'pointermove',
    ({ pointerId, clientX: x, clientY: y }) => {
      const touch = touches.get(pointerId)
      if (touch) {
        const key = touch.el.dataset.hold
        const delta = key === 'left' ? x - touch.x : key === 'right' ? touch.x - x : y - touch.y
        touch.value = clamp((70 - delta) / 60)
      }
      const old = drag.get(pointerId)
      if (old && garage()) {
        const before = drag.size === 2 ? distance() : 0
        drag.set(pointerId, { x, y })
        if (before) zoom((before - distance()) * 0.016)
        else if (drag.size === 1) orbit((x - old.x) * 0.009, (y - old.y) * 0.007)
      }
    },
    { signal },
  )
  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) {
    window.addEventListener(
      type,
      ({ pointerId }) => {
        touches.delete(pointerId)
        drag.delete(pointerId)
      },
      { signal },
    )
  }
  canvas.addEventListener(
    'wheel',
    (event) => {
      if (!garage()) return
      event.preventDefault()
      zoom(Math.sign(event.deltaY) * 0.4)
    },
    { passive: false, signal },
  )

  function navigate(direction) {
    const root = document.querySelector('dialog[open]') || document.querySelector('#app')
    const items = [...root.querySelectorAll('button:enabled,input:enabled')].filter(
      (el) => el.offsetWidth && !el.closest('[inert]'),
    )
    const current = items.indexOf(document.activeElement)
    const columns = root.nodeName === 'DIALOG' ? 6 : 1
    const step = [0, -columns, columns, -1, 1][direction]
    items[current < 0 ? 0 : (current + step + items.length) % items.length]?.focus()
  }

  window.addEventListener(
    'gamepaddisconnected',
    ({ gamepad: lost }) => {
      if (gamepad.disconnect(lost.index)) pad = previous = null
    },
    { signal },
  )

  function poll(now, dt) {
    if (!focused) return
    const active = driving()
    const menu =
      !active && (document.querySelector('dialog[open]') || document.querySelector('.sheet, .panel'))
    const sample = gamepad.read(now, active, !active, active, menu)
    pad = active ? sample : null
    if (!sample) {
      previous = null
      return
    }
    // GP handles stick, triggers, rearming and navigation. Only the garage
    // bumpers and D-pad down have no corresponding GP command.
    const extra = [4, 5, 13].filter((i) => sample.device.buttons[i]?.pressed)
    const edge = previous && !sample.fresh && extra.find((i) => !previous.includes(i))
    previous = extra
    const { command, steer, gas, brake, look, tilt } = sample
    if (active && (steer || gas || brake)) lastDevice = 'controller'
    if (garage()) {
      if (look || tilt) orbit(look * 3 * dt, tilt * 2 * dt)
      if (brake !== gas) zoom((brake - gas) * 3 * dt)
    }
    if (!command && !edge) return
    document.body.classList.add('pad')
    if (command === 'pause') action('menu')
    else if (active) {
      if (tools[command]) action(tools[command])
      else if (edge === 13) action('sound')
    } else if (command === 'back') action('back')
    else if (garage() && (edge === 4 || edge === 5)) action(edge === 4 ? 'prev' : 'next')
    else if (directions[command]) navigate(directions[command])
    else if (command === 'select') {
      const el = document.activeElement
      if (el instanceof HTMLInputElement) action('keypad')
      else if (el instanceof HTMLButtonElement) el.click()
      else navigate(0)
    }
  }

  // Advance exactly once per display frame, as in GP. Reuse this sample
  // across any solo catch-up ticks or the next 20 Hz room packet.
  function read(dt, speed, away) {
    const digital = { left: 0, right: 0, gas: 0, brake: 0 }
    for (const code of held) digital[keys[code]] = 1
    const touch = { left: 0, right: 0, gas: 0, brake: 0 }
    for (const { el, value } of touches.values()) {
      const key = el.dataset.hold
      touch[key] = Math.max(touch[key], value)
    }
    const mode = 'auto'
    keyboard = advanceKeys(keyboard, rampedHolds(mode, digital, touch), dt, speed, 1, away)
    const { steer, gas, brake } = combineInput({
      mode,
      keys: digital,
      touch,
      pad,
      shaped: keyOutput(keyboard),
      away,
    })
    return { steer, gas, brake }
  }

  return {
    poll,
    read,
    device: () => lastDevice,
    release,
    reset: () => {
      reset = true
    },
    takeReset() {
      const pulse = reset
      reset = false
      return pulse
    },
  }
}
