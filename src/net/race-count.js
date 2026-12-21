// Totals only: no player id, invite URL or referrer. The server counts
// online races itself, so call this only for local driving. `mix` says how
// the race is played (see raceMix) and travels as one short header.
export function reportRace(kind, mix) {
  try {
    const headers = { 'X-Race': kind }
    if (mix) headers['X-Mix'] = new URLSearchParams(mix).toString()
    fetch('/api/raced', {
      method: 'POST',
      headers,
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
      mode: 'same-origin',
      keepalive: true,
    }).catch(() => {})
  } catch {}
}

// Coarse classes only, from what the game already shows: never a device name.
// Input follows the control hints: a menu driven by a controller means a
// controller, and the touch layout means touch unless the last press was a
// key or a mouse. Without the touch layout the screen counts as desktop.
export function driverMix(app) {
  try {
    const touch = matchMedia('(pointer: coarse), (hover: none)').matches
    const input = app.hasAttribute('data-gamepad')
      ? 'controller'
      : touch && app.dataset.input !== 'keys'
        ? 'touch'
        : 'keyboard'
    const device = !touch ? 'desktop' : Math.min(screen.width, screen.height) < 600 ? 'mobile' : 'tablet'
    return { input, device }
  } catch {}
}

// A solo or practice start. Practice and pit drills have no laps or qualifying.
export function raceMix({ practice, difficulty, laps, qualifying, manual }, app) {
  return {
    difficulty,
    ...(!practice && { laps, qualifying: qualifying ? 'on' : 'off' }),
    gearbox: manual ? 'manual' : 'automatic',
    ...driverMix(app),
  }
}
