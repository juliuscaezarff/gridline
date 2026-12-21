import { picker } from './guide-hints.js'
import { buttons as padNames } from './controller-layout.js'
import { icon, startLights } from './interface.js'
import { JUMP_PENALTY } from '../race/start.js'
import { clutchPractice } from '../race/launch-practice.js'
import { gearInfo, revLightOn } from '../sim/transmission.js'

// Older lessons and the first illustrated guide shared the tutorial key.
// Neither can tell us whether the driver has seen this set of slides.
export const briefingStatus = progress('rgp1-briefing-v1', 'seen')
export const tutorialStatus = progress('rgp1-tutorial', 'completed')

function progress(key, finished) {
  let outcome
  return (next) => {
    // Skipping a replay keeps the earlier completion. Try the tab if
    // persistent storage is unavailable, then just remember on this page.
    if (outcome === finished) return outcome
    const stores = ['localStorage', 'sessionStorage']
    for (const storage of stores) {
      try {
        const saved = window[storage].getItem(key)
        if (saved === finished) return (outcome = saved)
        if (saved) outcome = saved
      } catch {}
    }
    if (!next || next === outcome) return outcome
    outcome = next
    for (const storage of stores) {
      try {
        window[storage].setItem(key, next)
        break
      } catch {}
    }
    return outcome
  }
}

const keys = {
  KeyW: 'gas',
  ArrowUp: 'gas',
  ShiftLeft: 'clutch',
  ShiftRight: 'clutch',
  KeyE: 'up',
  KeyS: 'brake',
  KeyQ: 'down',
}
const buttons = ['down', 'up', 'brake', 'gas']
const launchPedal = (name, label) =>
  `<button data-a="tutorial-${name}" data-pedal="${name}" aria-pressed="false" aria-describedby="lesson-cue lesson-note">
    <b>${label}</b><span data-hint="${name}"></span></button>`
const launchButtons = `<div class="lesson-pedals">
  ${launchPedal('clutch', 'Clutch')}${launchPedal('gas', 'Gas')}
  </div><button class="lesson-tap" data-a="tutorial-tap" aria-pressed="false">
    Tap to hold <span>Mouse or one finger</span>
  </button>`
const jump = `In a race, releasing the clutch early with Gas moves the car and adds ${JUMP_PENALTY} seconds.`

function controlHint(tap, pad, touch, layout) {
  if (tap) return 'Tap once to hold and again to release. The practice lights wait for both pedals.'
  if (pad)
    return layout.family === 'both'
      ? `Use the bottom face button and right trigger. On Xbox / EvoFox, hold ${padNames.xbox.clutch} and ${padNames.xbox.gas}.`
      : `${pad.hold} is the bottom face button. ${pad.gas} is the right trigger.`
  if (touch) return 'Use one finger per pedal. The practice lights wait until you hold both.'
  return 'Shift holds the clutch. Q and E change gears. Gas alone won’t start the car.'
}

function coaching({ phase, error }, count, device, { tap: tapMode, held, blocked, layout }) {
  const pad = device === 'pad' && layout.buttons
  // Tap to hold affects only on-screen controls. A controller still uses
  // physical holds. Release any pedal already latched on screen by tapping it.
  const tap = tapMode && !pad
  const screenClutch = held.has('clutch')
  const screenGas = held.has('gas')
  const hold = tap ? 'Tap' : 'Hold'
  const touch = tap || device === 'touch'
  const gasKey = touch ? '' : pad ? ` (${pad.gas})` : ' (W or ↑)'
  const clutchKey = touch ? '' : pad ? ` (${pad.hold})` : ' (Shift)'
  if (blocked && !held.size)
    return [
      `Release ${layout.buttons.clutch} and ${layout.buttons.gas} first.`,
      `Then hold ${layout.buttons.clutch}, the bottom face button, for the clutch.`,
    ]
  if (error === 'jump') {
    const retry =
      phase === 'gas' ? `${hold} Clutch${clutchKey} again. Keep Gas on.` : 'Hold both to try again.'
    return [
      `Jump start! ${retry}`,
      `In a race, that moves the car and adds ${JUMP_PENALTY} seconds. No penalty here.`,
    ]
  }
  if (error === 'lift') {
    const retry = phase === 'add' ? `Keep Clutch held. ${hold} Gas again.` : 'Try again with both held.'
    return [
      `Gas came off. ${retry}`,
      'Keep Gas held as you release the clutch. There’s no penalty for lifting off.',
    ]
  }
  if (error === 'interrupt')
    return [
      `Practice paused. ${hold} Clutch to retry.`,
      'The lights will start again when you hold both controls.',
    ]
  switch (phase) {
    case 'ready':
      return [
        pad
          ? `Hold ${pad.hold} for the clutch and ${pad.gas} for gas. At GO release only ${pad.clutch}.`
          : `${hold} Clutch first. It lets you rev the engine while the car stays still.`,
        controlHint(tap, pad, touch, layout),
      ]
    case 'gas':
      return [
        `${pad && screenGas ? 'Gas is held on screen.' : 'Keep Gas on.'} ${hold} Clutch${clutchKey} too.`,
        'Gas alone is safe, even after GO. You need the clutch to start the car.',
      ]
    case 'add':
      if (pad && screenClutch)
        return [
          `Clutch is held on screen. Now hold Gas${gasKey} too.`,
          'When all five lights go out, tap Clutch on screen. Keep holding Gas.',
        ]
      return [
        tap
          ? 'Clutch stays held. Tap Gas to hold it too.'
          : `Keep holding Clutch. Now hold Gas${gasKey} too.`,
        'When all five red lights go out, release only the clutch. Keep holding Gas.',
      ]
    case 'wait':
      return [
        count === 5
          ? 'Five reds. Keep both on until they all go out.'
          : screenClutch
            ? 'Leave both on. When all five reds go out, tap only Clutch on screen.'
            : 'Hold both. When all five red lights go out, release only Clutch.',
        jump,
      ]
    case 'go':
      return [
        screenClutch
          ? 'GO! Tap only Clutch on screen. Leave Gas on.'
          : `GO! Release only Clutch${clutchKey}. Keep holding Gas.`,
        'Releasing the clutch sends power to the wheels.',
      ]
    case 'drive':
      return ['Keep accelerating!', 'The clutch is out and the wheels are turning.']
    case 'success':
      return [
        'Clean start! ' + (screenGas ? 'Tap Gas to let go now.' : 'You can let go of Gas now.'),
        'You kept accelerating as the clutch sent power to the wheels.',
      ]
  }
}
const pedal = (action, label, hint) =>
  `<button class="cmd red" data-a="tutorial-${action}"><b>${label}</b>${hint || `<span data-hint="${action}"></span>`}</button>`
const paddles = (target) =>
  `<div class="lesson-paddles">${['down', 'up']
    .map(
      (dir, i) =>
        `<button data-a="tutorial-${dir}" class="${dir === target ? 'target' : ''}">${icon(i ? 'plus' : 'minus')}<span>Shift ${dir}<small data-hint="${dir}"></small></span></button>`,
    )
    .join('')}</div>`

// Freeze the example at each decision. Use the wheel's real ratios and
// LED thresholds without touching a car, lap clock or garage setting.
function dash(gear, speed) {
  const { rpm } = gearInfo(speed, gear)
  const leds = Array.from({ length: 15 }, (_, i) => `<i class="${revLightOn(rpm, i) ? 'on' : ''}"></i>`)
  return `<div class="lesson-dash">
    <div class="lesson-revs" aria-hidden="true">${leds.join('')}</div>
    <div><small>Gear</small><b>${gear}</b></div>
    <div><b>${Math.round(speed * 3.6)}</b><small>km/h</small></div>
    <div><b>${rpm}</b><small>RPM</small></div>
  </div>`
}

export function firstDrive(app, manual, hints) {
  const steps = [
    {
      action: 'clutch',
      title: 'Clutch start',
      controls: launchButtons,
    },
    {
      action: 'up',
      title: 'Shift up',
      display: dash(2, 42),
      cue: 'When the wheel’s rev lights fill, shift up for more speed. Try 3rd.',
      retry: 'The engine is near its limit. Shift up to 3rd.',
      controls: paddles('up'),
      note: 'Automatic shifts for you as your speed changes. Try Manual here without changing your setup.',
    },
    {
      action: 'brake',
      title: 'Brake first',
      display: dash(3, 42),
      cue: 'In 3rd, the engine spins slower at the same speed. Brake in a straight line before the turn.',
      retry: 'Slow down first. Press the brake before shifting down.',
      controls: pedal('brake', 'Brake'),
      note: 'You control the brakes in both Manual and Automatic.',
    },
    {
      action: 'down',
      title: 'Shift down',
      display: dash(3, 25),
      cue: 'Now shift down to 2nd. Lower gears help you accelerate out of slow turns.',
      retry: 'You’re slow enough now. Shift down to 2nd.',
      controls: paddles('down'),
      note: 'The car blocks shifts that would spin the engine too fast. Slow down and try again.',
    },
    {
      title: 'Ready to drive',
      display: dash(2, 25),
      cue: 'Back in 2nd. Ease off the brake and steer with <span data-hint="steer"></span>.',
      controls: pedal('finish', 'Done', icon('arrow')),
      note: `Your Garage setting is <b>${manual ? 'Manual' : 'Automatic'}</b>. It applies on every difficulty.`,
    },
  ]
  const practice = clutchPractice()
  const held = new Map()
  let index = 0,
    count = 0,
    tap = false,
    previous = null,
    blocked = false,
    releaseHint = false
  const $ = (selector) => app.querySelector(selector)
  const active = (name) => [...held.values()].includes(name)
  const pedalStep = () => index === 0 && practice.phase !== 'complete'

  function render() {
    const { title, display, cue, controls, note, action } =
      index === 0 && !pedalStep()
        ? {
            action: 'continue',
            title: 'Clean start!',
            cue: 'You released the clutch and kept accelerating. That sent power to the wheels.',
            controls: pedal('continue', 'Next · Manual shifts', icon('arrow')),
            note: 'Use the clutch to start in both Automatic and Manual. Gas alone won’t launch the car.',
          }
        : steps[index]
    const progress = action ? `${index + 1} / ${steps.length - 1}` : ''
    app.innerHTML = `<div class="menu tutorial">
      <header><button class="back" data-pad-back data-a="tutorial-skip" aria-label="Skip tutorial">${icon('left')}<span>Skip<span class="long"> tutorial</span></span></button>${picker}</header>
      <section id="sheet" aria-label="Driving tutorial">
        <div class="lesson-title"><h1>${title}</h1><span>${progress}</span></div>
        ${display || `<div class="lesson-lights">${startLights(0)}</div>`}
        <p class="lesson-cue" id="lesson-cue" role="status">${cue || ''}</p>
        ${controls}
        <p class="lesson-note" id="lesson-note">${note || ''}</p>
      </section>
    </div>`
    updateHints()
    const target = $('.target, .cmd, [data-pedal]')
    target.setAttribute('data-pad-default', '')
    target.setAttribute('aria-describedby', 'lesson-cue lesson-note')
    target.focus({ preventScroll: true })
  }

  function updateHints() {
    if (pedalStep()) paintPedals()
    else hints.paint(hints.device())
  }

  function paintPedals() {
    // A partial squeeze may be below the digital menu wake threshold.
    const device = hints.device(held.has('R2') || held.has('Cross'))
    hints.paint(device)
    for (const button of app.querySelectorAll('[data-pedal]')) {
      const name = button.dataset.pedal
      button.setAttribute('aria-pressed', active(name))
      const target = name === 'clutch' ? ['ready', 'gas'].includes(practice.phase) : practice.phase === 'add'
      button.classList.toggle('target', target)
    }
    const [cue, note] = coaching(practice, count, device, {
      tap,
      held,
      blocked: blocked || releaseHint,
      layout: hints.layout,
    })
    if ($('#lesson-cue').textContent !== cue) $('#lesson-cue').textContent = cue
    if ($('#lesson-note').textContent !== note) $('#lesson-note').textContent = note
    $('.lesson-tap').setAttribute('aria-pressed', tap)
  }

  function showLights(n) {
    if (n === count) return
    count = n
    $('.lesson-lights').innerHTML = startLights(n)
  }

  function next() {
    held.clear()
    index++
    render()
  }

  function updatePedals() {
    practice.input(active('clutch'), active('gas'))
    if (practice.phase === 'complete') return render()
    if (practice.phase !== 'wait') showLights(0)
    paintPedals()
  }

  // Map each physical key or pointer separately. Releasing one Shift key
  // cannot release another key or a finger still holding the same control.
  function down(id, name) {
    if (held.has(id)) return
    held.set(id, name)
    updatePedals()
  }
  function up(id) {
    if (held.delete(id)) updatePedals()
  }
  function toggle(name) {
    if (held.has(name)) up(name)
    else down(name, name)
  }

  function press(input) {
    if (pedalStep()) {
      if (input === 'tap') {
        tap = !tap
        reset()
      } else if (input === 'gas' || input === 'clutch') {
        // Native keyboard / assistive activation of a pedal is a tap.
        tap = true
        toggle(input)
      }
      return
    }
    const { action, retry } = steps[index]
    if (index === 0 ? input === 'continue' : input === action) next()
    else if (retry) $('#lesson-cue').textContent = retry
  }

  function key(e) {
    const name = keys[e.code]
    if (!name || (!pedalStep() && (name === 'clutch' || e.code === 'ArrowUp'))) return false
    if (!e.repeat) {
      if (pedalStep() && (name === 'clutch' || name === 'gas')) down(e.code, name)
      else press(name)
    }
    return true
  }

  const pointers = new Set()
  function pointer(e, button) {
    if (e.button !== 0) return
    e.preventDefault()
    button.setPointerCapture(e.pointerId)
    pointers.add(e.pointerId)
    const name = button.dataset.pedal
    if (tap) toggle(name)
    else down(e.pointerId, name)
  }
  function release(e) {
    if (!pointers.delete(e.pointerId)) return
    if (e.type === 'pointerup') up(e.pointerId)
    else reset()
  }

  function reset() {
    previous = null
    blocked = false
    releaseHint = false
    held.clear()
    pointers.clear()
    if (pedalStep()) {
      practice.cancel()
      showLights(0)
      paintPedals()
    }
  }

  function readPad(sample) {
    if (!sample) {
      if (previous) reset()
      return
    }
    const { device, clutch, gas } = sample
    const pressed = buttons.map((_, i) => !!device.buttons[i + 4]?.pressed)
    const fresh = !previous || sample.fresh
    if (fresh && previous) reset()
    const last = previous
    previous = pressed
    if (!pedalStep()) {
      if (!fresh && !sample.command) {
        const edges = buttons.filter((_, i) => pressed[i] && !last[i])
        if (edges.length === 1) press(edges[0])
      }
      return
    }
    // Use the driver's normalized analog trigger even below the browser's
    // digital "pressed" threshold. Read both controls in a single sample.
    const throttle = gas > 0.06
    if (fresh && (clutch || throttle || sample.blocked)) {
      blocked = true
      paintPedals()
    }
    if (blocked) {
      if (clutch || throttle || sample.blocked) return
      blocked = false
      return paintPedals()
    }
    if (held.has('Cross') === clutch && held.has('R2') === throttle) return
    if (clutch) held.set('Cross', 'clutch')
    else held.delete('Cross')
    if (throttle) held.set('R2', 'gas')
    else held.delete('R2')
    updatePedals()
  }

  function frame(now, sample) {
    readPad(sample)
    if (!pedalStep()) return
    const before = practice.phase
    const lights = practice.frame(now)
    // A menu selection held into practice is already masked by controls.js.
    // Display that guard even when the pad isn't new to the lesson.
    const masked = !!sample?.blocked
    if (lights === count && practice.phase === before && masked === releaseHint) return
    releaseHint = masked
    showLights(lights)
    paintPedals()
  }
  return {
    render,
    updateHints,
    frame,
    press,
    key,
    up,
    pointer,
    release,
    reset,
    // Cross holds the clutch here instead of selecting the focused pedal.
    get pedals() {
      return pedalStep()
    },
  }
}
