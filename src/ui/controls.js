// Gamepads using the browser's standard mapping. Keep the centre of the rack
// precise while retaining full lock through the final hairpin.
const unit = (v) => Math.max(0, Math.min(1, v))
export function steeringAxis(axis) {
  const x = unit((Math.abs(axis) - 0.06) / 0.94)
  return Math.sign(axis) * x * (0.52 + 0.48 * x * x)
}
function connected(active) {
  // Some embedded browsers expose the method but block it by permissions policy.
  try {
    let first
    for (const pad of navigator.getGamepads?.() || []) {
      if (!pad?.connected || pad.mapping !== 'standard') continue
      if (pad.index === active?.index) return pad
      first ||= pad
    }
    return first
  } catch {
    return null
  }
}
const arrows = ['up', 'down', 'left', 'right']
const release = 0.32
function direction(buttons, x, y, held) {
  for (let i = 0; i < arrows.length; i++) if (buttons & (1 << (12 + i))) return arrows[i]
  // Only sustain the same direction on release. A curved return from Down
  // must not register as a new horizontal edit on the next row.
  const horizontal = Math.abs(x) > Math.abs(y)
  const next = horizontal ? (x < 0 ? 'left' : 'right') : y < 0 ? 'up' : 'down'
  return Math.abs(horizontal ? x : y) < (next === held ? release : 0.58) ? null : next
}
export function controller() {
  let active,
    previous = 0,
    rearm = true,
    held,
    previousMenu,
    waitForCentre,
    repeatAt,
    blockLaunch,
    blockBrake,
    blockSteer,
    blockLook,
    pedalContext = false,
    lastImpact = 0,
    nextPulse = 0
  return {
    reset() {
      rearm = true
    },
    disconnect(index) {
      if (!active || active.index !== index) return false
      active = null
      return true
    },
    // Cross (button 0) holds the clutch where the pedals are live, as Shift
    // does on a keyboard: driving without a menu, or a launch lesson. Anywhere
    // else Cross selects. One press never does both.
    read(now, driving, menu = !driving, pedals = driving && !menu, menuId = menu) {
      const pad = connected(active)
      if (!pad) {
        active = null
        return null
      }
      const fresh = !active || active.index !== pad.index || active.id !== pad.id
      active = pad
      const axis = (i) => pad.axes[i] || 0
      const trigger = (i) => unit((pad.buttons[i]?.value - 0.035) / 0.965 || 0)
      const gas = trigger(7),
        brake = trigger(6)
      let buttons = 0
      for (let i = 0; i < 16; i++) if (pad.buttons[i]?.pressed) buttons |= 1 << i
      const clutch = pedals && !!(buttons & 1)
      const x = menu && !driving ? axis(0) : 0
      const y = menu && !driving ? axis(1) : 0
      const move = menu ? direction(buttons, x, y, held) : null
      const baseline = fresh || rearm
      // A held direction can outlive a click or a loading dialog. Don't edit
      // the new page, even if the stick rolls onto a different axis.
      if (!move && Math.max(Math.abs(x), Math.abs(y)) < release) waitForCentre = false
      else if (baseline || (held && previousMenu !== menuId)) waitForCentre = true
      previousMenu = menuId
      if (baseline) {
        // Snapshot held buttons, including Options, even on the first frame
        // after focus returns. Cross and R2 must be released together on the grid.
        previous = buttons
        blockLaunch = blockBrake = blockSteer = blockLook = true
        held = move
        repeatAt = Infinity
        lastImpact = nextPulse = 0
        rearm = false
      }
      // A Cross still held from a menu selection is not a clutch press,
      // and a held clutch never becomes a selection.
      if (pedals !== pedalContext) blockLaunch = true
      pedalContext = pedals
      if (!clutch && !gas) blockLaunch = false
      if (!brake) blockBrake = false
      if (Math.abs(axis(0)) < 0.2) blockSteer = false
      if (Math.abs(axis(2)) < 0.2 && Math.abs(axis(3)) < 0.2) blockLook = false
      const edges = buttons & ~previous
      previous = buttons
      const edge = (i) => !!(edges & (1 << i))
      let command
      if (edge(9)) command = 'pause'
      else if (menu && edge(1)) command = 'back'
      else if (menu && !pedals && edge(0)) command = 'select'
      else if (move && !waitForCentre && (move !== held || now >= repeatAt)) {
        command = move
        repeatAt = now + (move === held ? 135 : 390)
      } else if (driving) {
        if (edge(3)) command = 'mirror'
        else if (!menu && edge(12)) command = 'hud'
        else if (edge(2)) command = 'reset'
        else if (edge(4)) command = 'downshift'
        else if (edge(5)) command = 'upshift'
      }
      if (command && command !== move) repeatAt = Infinity
      held = move
      return {
        device: pad,
        command,
        fresh,
        used: !!(command || edges || (fresh && (buttons || move))),
        blocked: blockLaunch,
        steer: blockSteer ? 0 : steeringAxis(axis(0)),
        look: blockLook ? 0 : steeringAxis(axis(2)),
        tilt: blockLook ? 0 : steeringAxis(axis(3)),
        gas: blockLaunch ? 0 : gas,
        brake: blockBrake ? 0 : brake,
        clutch: !blockLaunch && clutch,
      }
    },
    vibrate(car, now) {
      const motor = active?.vibrationActuator
      if (!motor?.playEffect) return
      const crash = car.impact > lastImpact + 0.1 ? car.impact : 0
      lastImpact = car.impact
      const slip = Math.max(car.skid, car.kerb || 0, car.rough || 0)
      if (!crash && (now < nextPulse || slip < 0.18)) return
      nextPulse = now + (crash ? 170 : 70)
      try {
        motor
          .playEffect('dual-rumble', {
            duration: crash ? 135 + 120 * crash : 80,
            startDelay: 0,
            strongMagnitude: unit(crash + slip * 0.13),
            weakMagnitude: unit(crash * 0.6 + slip * 0.37),
          })
          ?.catch(() => {})
      } catch {
        // Rumble is optional, including when a device disappears mid-frame.
      }
    },
  }
}
