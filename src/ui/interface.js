import { logo, description, guideLink } from './welcome.js'
import { homeLeaderboard } from './home-leaderboard.js'
import { layoutPicker } from './bindings.js'
import { defaultCircuit, getCircuit, listCircuits } from '../circuits/registry.js'
import { damageReport, ARM, TYRE, flat, FLOOR } from '../sim/damage.js'
import { gearInfo, engineSpeed } from '../sim/sim.js'
import { createGuidance } from '../sim/guidance.js'
import { order, officialTime, DT, serviceDuration } from '../race/race.js'
import {
  ROLL_SECONDS,
  SESSION_SECONDS,
  IDLE_SECONDS,
  LINEUP_SECONDS,
  sessionTime,
  qualifyingOrder,
  qualifyingTime,
} from '../race/qualifying.js'
import { hasThrottle, lightCount, JUMP_PENALTY } from '../race/start.js'
import { angles } from '../scene/showroom.js'
import { drivers, setups } from '../race/roster.js'
import { roomStatus, driverLabel, placeTags, seatHtml, timingName } from './player-labels.js'
import { escapeHtml, NAME_MAX } from '../net/driver-name.js'
import { difficulties, unassisted, validDifficulty } from '../race/difficulty.js'
const paths = {
  inspect: '<circle cx="10" cy="10" r="6.8"/><path d="m15 15 6 6M10 7v6m-3-3h6"/>',
  plus: '<path d="M4 12h16m-8-8v16"/>',
  minus: '<path d="M4 12h16"/>',
  single: '<circle cx="12" cy="7" r="4"/><path d="M4 21v-2a6 6 0 0 1 6-6h4a6 6 0 0 1 6 6v2"/>',
  multi:
    '<circle cx="9" cy="7" r="3.6"/><path d="M2 21v-2a6 6 0 0 1 6-6h2a6 6 0 0 1 6 6v2m0-17a3.5 3.5 0 0 1 0 6.8M18 14q4 1 4 5v2"/>',
  garage: '<path d="M2 21V8l10-5 10 5v13M6 21V10h12v11M6 14h12M6 18h12"/>',
  sound: '<path d="M3 9h4l5-4v14l-5-4H3ZM16 8q4 4 0 8m3-11q7 7 0 14"/>',
  mute: '<path d="M3 9h4l5-4v14l-5-4H3Zm13 0 6 6m-6 0 6-6"/>',
  screen: '<path d="M3 9V3h6m6 0h6v6m0 6v6h-6m-6 0H3v-6"/>',
  right: '<path d="m9 5 7 7-7 7"/>',
  left: '<path d="m15 5-7 7 7 7"/>',
  controller:
    '<path d="M8 6h8c3 0 4 2 5 6l1 5c.5 3-2 4-4 2l-3-3H9l-3 3c-2 2-4.5 1-4-2l1-5c1-4 2-6 5-6Zm-2 5h4m-2-2v4m7-1h.1m2-2h.1"/>',
  keys: '<rect x="2" y="5" width="20" height="14" rx="2"/><path d="M6 9h.2M10 9h.2M14 9h.2M18 9h.2M6 12h.2M10 12h.2M14 12h.2M18 12h.2M8 15h8"/>',
  pause: '<path stroke-width="4" d="M8 5v14m8-14v14"/>',
  mirror: '<path d="M5 7h14q3 0 3 3l-1 5q-.3 2-3 2H6q-2.7 0-3-2l-1-5q0-3 3-3ZM12 7V4m2 6-3 4m6-4-3 4"/>',
  reset: '<path d="M3 12a9 9 0 1 0 2-6l-2 3m0-6v6h6"/>',
  flag: '<path d="M5 22V3c6-4 8 4 15 0v11c-7 4-9-4-15 0"/>',
  copy: '<rect x="8" y="8" width="13" height="13" rx="2"/><path d="M4 16H3V3h13v1"/>',
  arrow: '<path d="M3 12h18m-7-7 7 7-7 7"/>',
  settings:
    '<path d="M3 7h7m5 0h6M3 17h12m4 0h2"/><circle cx="12" cy="7" r="2"/><circle cx="17" cy="17" r="2"/>',
}
export const icon = (k) =>
  `<svg viewBox="0 0 24 24" aria-hidden="true" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" fill="none">${paths[k]}</svg>`
export const bt = (id, label, k, cls = '', disabled = false) =>
  `<button class="${cls}" data-a="${id}" aria-label="${label}" title="${label}"${disabled ? ' disabled' : ''}>${icon(k)}</button>`
const cmd = (id, label, cls = '', glyph = 'right', back = false) =>
  `<button data-a="${id}" class="cmd ${cls}"${back ? ' data-pad-back' : ''}><b>${label}</b>${icon(glyph)}</button>`
export const soundBtn = (muted) =>
  bt('sound', muted ? 'Enable sound' : 'Mute sound', muted ? 'mute' : 'sound', 'tool')
export function clock(seconds) {
  if (!seconds) return '–:––.–––'
  const ms = Math.round(seconds * 1000)
  return (
    Math.floor(ms / 60000) +
    ':' +
    String(Math.floor(ms / 1000) % 60).padStart(2, '0') +
    '.' +
    String(ms % 1000).padStart(3, '0')
  )
}
const maps = new WeakMap()
function trackMap(circuit) {
  if (maps.has(circuit)) return maps.get(circuit)
  const { sample, LENGTH } = circuit.track
  const point = (s) => {
    const { x, z } = sample(s)
    return [Math.round((x * 0.58 + z * 0.815) * 0.178), Math.round((z * 0.58 - x * 0.815) * 0.178)]
  }
  const trace = Array.from({ length: 490 }, (_, i) => point((i * LENGTH) / 490))
  const bounds = [0, 1]
    .map((axis) => trace.map((p) => p[axis]))
    .map((a) => [Math.min(...a) - 10, Math.max(...a) + 10])
  const box = [...bounds.map((a) => a[0]), ...bounds.map((a) => a[1] - a[0])].join(' ')
  const route = 'M' + trace.map((p) => p.join(',')).join('L') + 'Z'
  const map = (hud = false) =>
    `<svg class="map" viewBox="${box}"><path d="${route}" fill="none" stroke="#03080eb0" stroke-width="8" stroke-linejoin="round"/><path d="${route}" fill="none" stroke="#fff" stroke-width="4.5" stroke-linejoin="round"/>${hud ? '<g id="tags" aria-hidden="true"></g><g id="dots"></g>' : `<circle cx="${trace[0][0]}" cy="${trace[0][1]}" r="6" fill="#ff372c"/>`}</svg>`
  const result = { point, bounds, map }
  maps.set(circuit, result)
  return result
}
function card(d) {
  return `<span class="number" style="--team:${d.color}">${d.num}</span><span class="driver-text"><strong>${d.name}</strong><small><em style="background:${d.color}"></em>${d.team}</small></span>`
}
const lapsSelect = (laps, choose = true) =>
  `<div class="lapselect" data-pad-choice role="group" aria-label="Laps">Laps ${choose ? [1, 3, 5].map((n) => `<button data-a="laps-${n}" aria-pressed="${n === laps}" class="${n === laps ? 'active' : ''}">${n}</button>`).join('') : laps}</div>`
function circuitSelect(selected, choose = true) {
  const circuit = getCircuit(selected)
  const circuits = listCircuits()
  return `<div class="circuit-choice" role="group" aria-label="Circuit"><div><small>Circuit${choose ? '' : ' · Host choice'}</small>${choose ? '' : `<b>${escapeHtml(circuit.name)}</b>`}</div>${
    choose
      ? `<div class="levels" data-pad-choice>${circuits
          .map(
            (item) =>
              `<button data-a="circuit-${escapeHtml(item.id)}" aria-pressed="${item.id === selected}"${circuits.length === 1 ? ' disabled' : ''}>${escapeHtml(item.name)}</button>`,
          )
          .join('')}</div>`
      : ''
  }</div>`
}
function qualifyingSelect(enabled, choose = true) {
  const options = choose
    ? `<div data-pad-choice role="group" aria-label="Qualifying">
         <button data-a="qualifying-off" aria-pressed="${!enabled}">Off</button>
         <button data-a="qualifying-one" aria-pressed="${enabled}">One flying lap</button>
       </div>`
    : `<strong>${enabled ? 'One flying lap' : 'Off'}</strong>`
  return `<div class="transmission qualifying-choice"><small>Qualifying</small>${options}</div>
    ${enabled ? `<p class="qualifying-rules">Auto drive for ${ROLL_SECONDS} s. Take over at GO for one lap in ${SESSION_SECONDS / 60} min. No skip. ${IDLE_SECONDS} s stopped or offline ends your run. Cuts, recovery or pit entry invalidate the lap. Ties keep entry order. Untimed drivers start last.</p>` : ''}`
}
function difficultySelect(value, manual, choose = true, hasAI = true) {
  const selected = validDifficulty(value)
  const describe = (id) => {
    const controls =
      id === 'beginner'
        ? 'You steer. Auto braking and turn assist. Automatic pit stops.'
        : id === 'hard'
          ? `You steer and brake. Traction control is off. No racing line. ${manual ? 'Manual' : 'Automatic'} gears. Automatic pit stops.`
          : 'You steer and brake. Traction control is on. Stability control helps catch slides. Automatic pit stops.'
    return hasAI ? `${controls} ${difficulties[id].detail}` : controls
  }
  const options = Object.entries(difficulties)
    .map(
      ([id, level]) =>
        `<button data-a="difficulty-${id}" aria-pressed="${selected === id}" title="${describe(id)}">${level.name}</button>`,
    )
    .join('')
  return `<div class="difficulty" role="group" aria-labelledby="ai-label" aria-describedby="ai-detail">
    <div><small id="ai-label">Difficulty${choose ? '' : ' · Host choice'}</small>${choose ? '' : `<b>${difficulties[selected].name}</b>`}</div>
    ${choose ? `<div class="levels" data-pad-choice>${options}</div>` : ''}
    <p id="ai-detail" aria-live="polite">${describe(selected)}</p>
  </div>`
}
const garageStep = (label, action, text) =>
  steps(
    label,
    action,
    text,
    false,
    `data-pad-step="${action}" tabindex="-1" role="group" aria-label="${label}" aria-describedby="${action}-value"${action === 'team' ? ' data-pad-default' : ''}`,
  )
// A disabled stepper shows a setting the current mode does not use.
const steps = (label, action, text, disabled = false, attributes = '') =>
  `<div class="stepper${disabled ? ' off' : ''}"><small>${label}</small><div ${attributes}>${bt(action + '-prev', 'Previous ' + label, 'left', '', disabled)}<b id="${action}-value">${text}</b>${bt(action + '-next', 'Next ' + label, 'right', '', disabled)}</div></div>`
export function menu({
  screen,
  driver,
  setup,
  bias,
  manual,
  laps,
  qualifying = false,
  difficulty,
  room,
  muted,
  best,
  invite,
  busy,
  shot,
  name = '',
  suggestion = '',
  preview,
  board,
  circuit = defaultCircuit,
}) {
  const { map } = trackMap(circuit)
  const track = `<div class="venue">${map()}<div><strong>${escapeHtml(circuit.displayName)}</strong><small><img class="flag" src="${escapeHtml(circuit.flag)}" alt=""> ${escapeHtml(circuit.country)} <span>${(circuit.track.LENGTH / 1000).toFixed(3)} km</span>${circuit.track.TURNS.length} turns</small></div></div>`
  const d = drivers[driver]
  if (screen === 'inspect')
    return `<div class="inspect-view">
    <header><button class="back" data-a="back">${icon('left')} Garage</button>
      <div class="tools">${bt('zoomout', 'Zoom out', 'minus', 'tool')}${bt('zoomin', 'Zoom in', 'plus', 'tool')}${bt('reframe', 'Reset camera', 'reset', 'tool')}</div>
    </header>
    <footer>
      <div class="car-selection">${bt('team-prev', 'Previous team', 'left', 'tool')}
        <div aria-live="polite"><b><em style="background:${d.color}"></em>${d.team}</b><small>#${d.num} · ${d.name}</small></div>
        ${bt('team-next', 'Next team', 'right', 'tool')}
      </div>
      <nav aria-label="Inspect car">${angles.map((k) => `<button data-a="view-${k}" aria-pressed="${k === shot}">${k}</button>`).join('')}</nav>
    </footer>
  </div>`
  const home = screen === 'home'
  const hard = (room?.difficulty ?? difficulty) === 'hard'
  const host = room?.players[0].id === room?.you
  const back = `<button class="back" data-a="back">${icon('left')} Back</button>`
  let body = '',
    helpHeader = ''
  switch (screen) {
    case 'home':
      body =
        `<p class="introduction">${description}</p>` +
        ['Single player', 'Multiplayer', 'Garage']
          .map(
            (name, i) =>
              `<button data-a="${['single', 'multi', 'garage'][i]}" class="mode ${i === 0 ? 'on' : ''}">${icon(['single', 'multi', 'garage'][i])}<b>${name}</b>${icon('right')}</button>`,
          )
          .join('') +
        `<div class="home-guides"><button data-a="slides">Quick tutorial</button>${guideLink}</div>` +
        homeLeaderboard(preview, icon('right'), circuit.name)
      break
    case 'garage':
      body = `<div class="garage-title"><h1>Garage</h1><button data-a="inspect">${icon('inspect')} Inspect car</button></div>${garageStep('Team', 'team', `<em style="background:${d.color}"></em>${d.team}`)}${garageStep('Driver', 'driver', '#' + d.num + ' ' + d.name)}${garageStep('Car setup', 'setup', setups[setup])}${garageStep('Brake balance', 'bias', bias.toFixed(1) + '% front')}<div class="transmission"><small>Gearbox</small><div data-pad-choice role="group" aria-label="Gearbox">${['Automatic', 'Manual'].map((mode, i) => `<button data-a="transmission-${i ? 'manual' : 'auto'}" aria-pressed="${Boolean(i) === manual}">${mode}</button>`).join('')}</div></div><label class="name-field"><small>Driver name</small><input id="driver-name" aria-describedby="name-visibility" maxlength="${NAME_MAX * 2}" autocomplete="nickname" spellcheck="false" enterkeyhint="done" value="${escapeHtml(name)}" placeholder="${escapeHtml(suggestion)}"></label><p><span id="name-visibility">Your name is public on the leaderboard.</span> ${['Balanced grip and top speed.', 'Extra cornering grip at the cost of top speed.', 'Higher top speed with less grip in corners.'][setup]} ${bias < 56 ? 'More rotation, easier to lock the rears.' : bias > 57 ? 'Stable under braking, easier to lock the fronts.' : 'Balanced brake response.'}</p>${cmd('save', 'Confirm', 'red', 'arrow')}`
      break
    case 'single':
      body = `<h1>Single player</h1>${circuitSelect(circuit.id)}${lapsSelect(laps)}${difficultySelect(difficulty, manual)}${qualifyingSelect(qualifying)}${cmd('go', qualifying ? 'Start qualifying' : 'Race 7 opponents', 'red', 'flag')}${cmd('practice', 'Free practice')}${cmd('pit-drill', 'Pit stop practice')}${cmd('garage', 'Change car & driver')}<p>${qualifying ? 'After qualifying, release the pedals. ' : ''}Hold Shift + W or <span data-pad-hint="launch"></span>. Release clutch at lights-out. Jump start +5 s. ${manual ? 'Manual gearbox · Q / E or <span data-pad-hint="shifts"></span>. ' : ''}${best ? 'Personal best ' + clock(best) : ''}</p>`
      break
    case 'multi':
      body = `<h1>Multiplayer</h1>${cmd('create', 'Create room', 'red', 'multi')}<label for="code">Join a private race</label><div class="join"><input id="code" autocomplete="off" spellcheck="false" maxlength="5" placeholder="Room code" value="${invite}"><button data-a="join">Join ${icon('arrow')}</button></div>${cmd('garage', 'Change car & driver')}<p>${busy ? 'Connecting…' : 'Up to 8 drivers per room. Share the link or code with friends.'}</p>`
      break
    case 'room': {
      const { connected, ai, hint } = roomStatus(room)
      const roster = room.players.map((p, i) => {
        const d = drivers[p.driver]
        return `<div role="listitem"><em style="background:${d.color}"></em>
          <b>${d.tag}</b> <span>${seatHtml(p)}</span><small>${p.id === room.you ? 'You' : 'Player'} · ${i ? 'Ready' : 'Host'}</small></div>`
      })
      body = `<h1>Race room</h1><button class="invite" data-a="copy"><b>${room.code}</b>Copy invite ${icon('copy')}</button>
 <div class="room-status">
   <div id="room-count"><b>${connected}</b><span>${ai} AI at start</span></div>
   <div class="roster" role="list" aria-label="Connected players">${roster.join('')}</div>
   <p class="room-hint">${hint}</p>
 </div>
 ${circuitSelect(room.circuitId ?? circuit.id, host)}<div class="roomopts"${hard ? ' data-hard' : ''}>${lapsSelect(room.laps, host)}<button data-a="fill" ${host ? '' : 'disabled'}>AI field · ${room.fill ? 'On' : 'Off'}</button></div>
 ${difficultySelect(room.difficulty, manual, host, ai > 0)}
 ${qualifyingSelect(room.qualifying, host)}
 ${host ? cmd('start', room.qualifying ? 'Start qualifying' : 'Start race', 'red', 'flag') : ''}${cmd('garage', 'Change car & driver')}`
      break
    }
    case 'help':
      helpHeader = `<h1>Controls</h1>
        ${room || busy ? '' : `<div class="lessons">${cmd('briefing', 'Replay slides')}${cmd('tutorial', 'Driving tutorial')}</div>`}
        <div class="binding-tabs" role="tablist" aria-label="Driving controls">
          <button role="tab" id="keys-tab" data-a="help-keys" aria-controls="bindings">${icon('keys')} Keyboard</button>
          <button role="tab" id="pad-tab" data-a="help-pad" aria-controls="bindings">${icon('controller')} Controller</button>
        </div>`
      body = `<div id="bindings" role="tabpanel"></div>
 <p>In qualifying, the car drives for ${ROLL_SECONDS} seconds. Take over at GO. You can hold the accelerator through the countdown.</p><p>Race starts need one clutch press and release, even in Automatic. Gas first is safe. Hold gas and clutch to build revs. Release only the clutch when all five lights go out. Moving early costs 5 seconds.</p><p>With one finger or the mouse pedals, tap Clutch on its own. On Hard, wait for GO to press Gas. On Beginner and Intermediate, you can hold Gas early and the car waits for GO.</p>
 <p>Racing line · Accelerate on green chevrons, lift on split amber marks and brake on three red bars. Toggle it in Cockpit settings. Unavailable on Hard.</p>
 <p>In Beginner, you steer and the car brakes for corners. Start turning and the assist helps you make the bend. Let go and the car runs straight on. You can always brake harder.</p>
 <p>In Intermediate and Hard, brake in a straight line and ease off as you turn. Intermediate limits wheelspin and helps catch slides. Hard leaves throttle and slide control to you. On touch, slide a pedal down for less pressure. Drag the road to look around.</p><p>Choose Automatic or Manual in the Garage on any difficulty. Automatic shifts for you. In Manual, use the shift controls above or the touch paddles. You can also flick up on gas to upshift or on brake to downshift.</p><p>Pit stops are optional. Keep right after Turn 15 and slow to 80 km/h before the pit line. Speeding adds 5 seconds. The car takes you to your crew, stops for tyres (2.65 s) and a damaged front wing (+5 s), then drives out. Take over at “You drive”.</p>${cmd('back', 'Got it', 'red')}`
      break
  }
  const page = screen === 'leaderboard' && board
  const guestScroll =
    screen === 'room' && !host ? ' data-pad-scroll tabindex="-1" aria-label="Race room"' : ''
  return `<div class="menu ${screen}"><header>${home ? logo : back}<div class="tools">${bt('help', 'Controls', 'keys', 'tool')}${soundBtn(muted)}${document.fullscreenEnabled ? bt('screen', 'Full screen', 'screen', 'tool') : ''}</div></header>
    ${helpHeader ? `<div class="help-page">${helpHeader}<section id="sheet" data-pad-scroll tabindex="0" aria-label="Controls">${body}</section></div>` : page ? `<div class="board-page">${board.header}<section id="sheet" data-pad-scroll tabindex="0" aria-label="Lap times">${board.body}</section></div>` : `<section id="sheet"${guestScroll}>${body}</section>`}
    <footer>${track}<button class="driver" data-a="garage" aria-description="Select car and driver" title="Select car and driver" ${screen === 'garage' || screen === 'help' || screen === 'leaderboard' ? 'disabled' : ''}>${card(d)}${icon('right')}</button></footer></div>`
}
export function hud(muted, circuit = defaultCircuit) {
  const { map } = trackMap(circuit)
  return `<div id="hud"><div id="board" role="group" aria-label="Timing board"></div><div class="race-tools">${soundBtn(muted)}${bt('mirror', 'Wide mirror', 'mirror', 'tool')}${bt('reset', 'Recover and repair', 'reset', 'tool')}${bt('pause', 'Race menu', 'pause', 'tool')}</div>
 <div id="mirror" aria-hidden="true"></div><div id="proximity" aria-hidden="true"><div class="side-left">${icon('left')}</div><div class="side-right">${icon('right')}</div></div><div id="signal"></div><div id="qualifying-result"></div><div id="routecue"></div><div class="track-map" role="group" aria-label="Track map">${map(true)}<div id="map-key"></div></div>
 <div id="faults"></div><div id="telemetry"><div id="grip"></div><div id="assist" aria-live="polite"></div><div class="revs"><i></i></div><div class="metrics"><b id="gear"></b><span id="speed"></span><small>km/h</small></div><div class="inputs"><i id="braking"></i><i id="driving"></i></div><div class="timing"><b id="gearbox"></b><div id="timer"></div></div></div>
 <div id="paddles"><button data-key="downshift" aria-label="Downshift">−</button><button data-key="upshift" aria-label="Upshift">+</button></div><div id="touch">${['left', 'right', 'clutch', 'brake', 'gas'].map((k) => `<button data-key="${k}" aria-label="${k}">${k === 'clutch' ? 'CLUTCH' : k === 'gas' ? 'GAS' : k === 'brake' ? 'BRAKE' : icon(k)}</button>`).join('')}</div></div><div id="overlay"></div>`
}
export function pause(online, phase, difficulty) {
  const qualifying = phase === 'qualifying' || phase === 'lineup'
  const notice = online
    ? `<p>The online session continues.${difficulty === 'hard' ? ' No auto brake on Hard.' : ''}</p>`
    : ''
  return `<div class="pausepanel"><h1>${online ? 'Race menu' : 'Paused'}</h1>${notice}<div id="board-rank" class="board-rank" aria-live="polite"></div>${cmd('resume', 'Resume', 'red', 'right', true)}${cmd('cockpit', 'Cockpit settings', '', 'settings')}${online || qualifying ? '' : cmd('restart', 'Restart')}${cmd('exit', 'Leave race')}${cmd('controls', 'Controls', '', 'keys')}</div>`
}
export function cockpitPanel({
  eye,
  lens,
  pillar,
  minimal,
  reflect,
  performanceMode = false,
  showLine = true,
  lineAvailable = true,
}) {
  const lineOn = lineAvailable && showLine
  const lineHint = !lineAvailable
    ? 'Unavailable on Hard'
    : minimal
      ? 'Hidden with minimal HUD'
      : '<span>Accelerate</span> · <span>Lift</span> · <span>Brake</span>'
  return `<div class="pausepanel cockpit-panel"><h1>Cockpit</h1>
    ${steps('Seat height', 'eye', ['Low', 'Standard', 'High'][eye + 1])}
    ${steps('Field of view', 'lens', ['Narrow', 'Standard', 'Wide'][lens + 1])}
    ${steps('Halo pillar', 'pillar', ['Hidden', 'Faded', 'Solid'][pillar + 1])}
    <button class="opt" data-a="mirror" aria-pressed="${reflect}">Wide mirror <b>${reflect ? 'On' : 'Off'}</b></button>
    <button class="opt" data-a="hud" aria-pressed="${minimal}">HUD <b>${minimal ? 'Minimal' : 'Full'}</b></button>
    <button class="opt" data-a="performance" aria-pressed="${performanceMode}" aria-label="Performance mode" aria-describedby="performance-hint">
      <span>Performance mode<small id="performance-hint">Smoother play at lower 3D resolution</small></span>
      <b aria-hidden="true">${performanceMode ? 'On' : 'Off'}</b>
    </button>
    <button class="opt" data-a="racing-line" aria-pressed="${lineOn}" aria-label="Racing line" aria-describedby="line-hint"${lineAvailable ? '' : ' disabled'}>
      <span>Racing line<small id="line-hint">${lineHint}</small></span>
      <b aria-hidden="true">${lineOn ? 'On' : 'Off'}</b>
    </button>
    ${cmd('resume', 'Resume', 'red')}${cmd('pause-menu', 'Back', '', 'left', true)}</div>`
}
// Keyboard and controller input. Kept apart from the Cockpit panel, which
// must fit a 320 × 568 phone without scrolling.
export function controlsPanel({ inputMode = 'auto', lastDevice = 'keyboard', keySteer = 0 }) {
  const device = { keyboard: 'Keyboard', controller: 'Controller', touch: 'Touch' }
  const mode =
    inputMode === 'auto'
      ? 'Auto · ' + device[lastDevice]
      : inputMode === 'keyboard'
        ? 'Keyboard'
        : 'Controller'
  const modeHint = {
    auto: 'Keys build steering and throttle. Stick, triggers and touch stay analog.',
    keyboard: 'Keys and on-screen arrows build steering. Stick and triggers stay analog.',
    controller: 'Every input is direct. Keys give full steering at once.',
  }[inputMode]
  return `<div class="pausepanel cockpit-panel controls-panel"><h1>Controls</h1>
    ${steps('Input mode', 'input', mode)}<p class="input-hint">${modeHint}</p>
    ${
      inputMode === 'controller'
        ? steps('Key steering', 'steering', 'Not used', true)
        : steps('Key steering', 'steering', ['Gentle', 'Standard', 'Quick'][keySteer + 1])
    }
    ${layoutPicker}
    ${cmd('resume', 'Resume', 'red')}${cmd('pause-menu', 'Back', '', 'left', true)}</div>`
}
function classificationRow(car, me, players, place, result) {
  const d = drivers[car.driver]
  return `<div class="${car.id === me.id ? 'me' : ''}">
    <b>${place}</b><em style="background:${d.color}"></em>${seatHtml(car, players)}
    <small class="identity">${driverLabel(car, me, players)}</small><span>${result}</span></div>`
}
export function results(state, me, room) {
  const circuit = getCircuit(state.circuitId ?? defaultCircuit.id)
  const rows = state.cars
    .slice()
    .sort(order)
    .map((car, i) => {
      const penalty = car.penalty ? '<strong>+' + car.penalty + ' s</strong> ' : ''
      const time = car.finish
        ? clock(officialTime(car))
        : state.firstHuman && (car.resultBot ?? car.bot)
          ? 'Behind'
          : 'DNF'
      return classificationRow(car, me, room?.players, i + 1, penalty + time)
    })
  return `<div class="pausepanel results" data-pad-scroll tabindex="-1" aria-label="Race results"><h1>Race results</h1><p>${escapeHtml(circuit.displayName)} · ${state.laps} lap${state.laps === 1 ? '' : 's'} · Best lap ${clock(me.best)}</p><div id="board-rank" class="board-rank" aria-live="polite"></div><div class="classification">${rows.join('')}</div>${room ? (state.host === me.id ? cmd('again', 'Back to room', 'red') : '<p>Waiting for host to return to the room.</p>') : cmd('restart', 'Race again', 'red')}${cmd('exit', 'Main menu', '', 'right', true)}</div>`
}
export const startLights = (count) =>
  `<div class="lamps" aria-label="${count} red lights">${Array.from({ length: 5 }, (_, i) => '<i class="' + (i < count ? 'lit' : '') + '"></i>').join('')}</div>`
const startKey = (label) => `<kbd>${label}</kbd>`
function startPanel(c, tick, pad, blocked, control, hard) {
  const reds = tick < 0
  const lights = reds ? startLights(lightCount(tick)) : ''
  if (c.start === 'away') {
    if (c.reaction < 0 && tick * DT <= 1.55)
      return (
        (lights ? `<div class="start-status">${lights}</div>` : '') +
        `<div class="penalty jump-start">Jump start &nbsp; +${JUMP_PENALTY} s</div>`
      )
    if (c.reaction == null || tick * DT - c.reaction > 1.55) return ''
    return '<span class="reaction">Reaction &nbsp; ' + c.reaction.toFixed(3) + ' s</span>'
  }
  const mouse = !pad && $('#hud').classList.contains('mouse-pedals')
  const touch = matchMedia('(pointer: coarse), (hover: none)').matches
  const clutch = pad ? pad.hold : touch ? 'Clutch' : 'Shift'
  const gas = pad ? pad.gas : touch || mouse ? 'Gas' : 'W / ↑'
  const accelerator = gas.split(' / ').map(startKey).join(' / ')
  // The brake can come from a different device than the clutch.
  const brake = touch || mouse ? startKey('Brake') : 'brake'
  const power = hasThrottle(control)
  const oneFinger = hard && reds ? 'Clutch · Gas at GO' : 'Clutch, then hold Gas'
  let action,
    held = '',
    hint = '',
    option = ''
  if (blocked) action = 'Release ' + startKey(pad.clutch) + ' and ' + startKey(gas)
  else if (mouse && c.start === 'grid') {
    // A single pointer has to leave Gas to reach the clutch.
    action = power ? 'Release ' + startKey('Gas') : 'Click ' + startKey('Clutch')
    hint = power ? 'Click ' + oneFinger : hard && reds ? 'Gas at GO' : 'Then hold Gas'
    if (reds && !hard) option = '<small>Launches at lights-out</small>'
  } else if (c.start === 'grid') {
    if (power) held = 'Keep gas down'
    action = 'Hold ' + startKey(clutch) + (power ? '' : ' + ' + accelerator)
    hint = 'Release ' + clutch + (reds ? ' at lights-out' : ' to launch')
    if (!pad && !power)
      option = touch
        ? '<small>One finger · Tap ' + oneFinger + '</small>'
        : '<button data-a="mouse-pedals">Show mouse pedals</button>'
  } else if (c.start === 'clutch') {
    if (control.brake) {
      held = 'Hold ' + clutch
      action = 'Release ' + brake
    } else if (mouse && !power) {
      action = 'Release ' + startKey('Clutch')
      hint = hard && reds ? 'Gas at GO' : 'Then hold Gas'
    } else if (!power) {
      held = 'Hold ' + clutch
      action = 'Add ' + accelerator
    } else if (reds) {
      action = 'Hold ' + startKey(clutch)
      hint = 'Release at lights-out'
    } else {
      action = 'Release ' + startKey(clutch)
      hint = 'Keep gas down'
    }
  } else if (reds) {
    held = 'Clutch ready'
    if (hard) {
      action = control.brake && !power ? 'Release ' + brake : 'Wait for GO'
      hint =
        (control.brake && power ? 'Release brake' : 'Press ' + gas) + ' at GO · Early +' + JUMP_PENALTY + ' s'
    } else {
      action = control.brake ? 'Release ' + brake : power ? 'Keep gas down' : 'Hold ' + accelerator
      hint = 'Wait for lights-out'
    }
  } else action = control.brake ? 'Release ' + brake : 'Press ' + accelerator

  const rpm = c.start === 'clutch' ? engineSpeed(c) : 0
  const warning = reds && power && !control.brake ? ` · Jump start +${JUMP_PENALTY} s` : ''
  const copy = [
    held && `<div>${held}</div>`,
    `<strong>${action}</strong>`,
    hint && `<div>${hint}</div>`,
    rpm && `<small><samp></samp> RPM${warning}</small>`,
  ]
    .filter(Boolean)
    .join(' ')
  return { lights: lights || '<b>GO</b>', copy, rpm, option }
}

// Keep the mouse option mounted and focused through lamp changes and GO.
function signalContent(el, signal) {
  if (typeof signal === 'string') return content(el, signal)
  content(
    el,
    `<div class="start-status"></div> <div class="start-cue"><div class="start-copy"></div> ${signal.option}</div>`,
  )
  content(el.firstElementChild, signal.lights)
  content(el.querySelector('.start-copy'), signal.copy)
  if (signal.rpm) content(el.querySelector('samp'), signal.rpm)
}
const $ = (s) => document.querySelector(s)
function content(el, text) {
  if (el._html !== text) {
    el.innerHTML = text
    el._html = text
  }
}
function faults(c, pad, practice) {
  if (c.pitService || c.pitApproach || !c.damage.some(Boolean)) return ''
  const d = c.damage,
    list = damageReport(c)
  if (!list.length) return ''
  // A high-energy impact can break more than one corner. Group them
  // so the driver can still see a lost wing and a failed tyre together.
  if (c.wrecked) {
    const arms = list.filter((t) => t.endsWith('suspension broken'))
    const remaining = list.filter((t) => !arms.includes(t))
    remaining.sort((a, b) => Number(b.includes('wing lost')) - Number(a.includes('wing lost')))
    list.splice(
      0,
      list.length,
      arms.map((t) => t.slice(0, 2)).join(' / ') + ' suspension broken',
      ...remaining,
    )
  }
  const colour = (v, fail = 1) => (v >= fail ? '#ff3f2d' : v > 0.03 ? '#ffc349' : '#82949f')
  const prompt = pad ? pad.recover : matchMedia('(pointer: coarse), (hover: none)').matches ? '↻' : 'R'
  const repair = c.repair
    ? 'Servicing car'
    : c.inPits && !c.wrecked
      ? !c.pitServed && (d[0] || d[1] || d.slice(TYRE, ARM).some(Boolean))
        ? 'Auto stop · #' + drivers[c.driver].num
        : 'Repair after pit exit'
      : prompt + ' &nbsp; Repair · ' + serviceDuration(c, practice) + ' s'
  const wheels = [0, 1, 2, 3]
    .map((i) => {
      const x = i % 2 ? 31 : 1,
        y = i < 2 ? 11 : 47
      return (
        '<path d="M' +
        (x + 4) +
        ' ' +
        (y + 6) +
        'H20" stroke="' +
        colour(d[ARM + i]) +
        '" stroke-width="3"/><rect x="' +
        x +
        '" y="' +
        y +
        '" width="8" height="13" rx="2" fill="' +
        colour(d[TYRE + i], flat) +
        '"/>'
      )
    })
    .join('')
  return `<svg viewBox="0 0 40 72" aria-hidden="true">
    <path d="M3 4H20" stroke="${colour(d[0])}" stroke-width="6"/>
    <path d="M20 4H37" stroke="${colour(d[1])}" stroke-width="6"/>
    ${wheels}
    <path d="M17 2h6l1 23 5 4v15l-5 5-1 16h-6l-1-16-5-5V29l5-4z" fill="${colour(d[FLOOR])}"/>
    <path d="M6 67H34" stroke="${colour(d[2])}" stroke-width="7"/>
    </svg><div><b>${c.wrecked ? 'Stop · ' : ''}${list[0]}</b>${list.length > 1 ? '<div>' + list.slice(1, 3).join(' · ') + '</div>' : ''}
    <small>${repair}</small></div>`
}
function pitCue(c, cars, hard, circuit) {
  const { EXIT, PIT_IN, PIT_OUT, HAND_BACK, PIT_SPEED, boxDistance, pitStation, occupied } = circuit.pitlane
  const { pitRoute } = createGuidance(circuit)
  if (c.finish || c.repair || c.wrecked) return ''
  const route = pitRoute(c)
  const station = pitStation(c.s)
  const info = (text, value, detail, style = '') =>
    '<div class="' + style + '">' + text + '<b>' + value + '</b></div><span>' + detail + '</span>'
  const metres = (gap) => Math.max(0, Math.round(gap)) + ' m'
  if (c.pitHandover) return info('You drive', 'Now', 'Steer + use pedals', 'release')
  if (!route) return ''
  if (route === 'entry') {
    const slow = !hard && c.v > PIT_SPEED
    return info(
      slow ? 'Brake' : 'Pit in',
      metres(PIT_IN - station),
      'Auto pit · 80 km/h',
      slow ? 'braking' : '',
    )
  }
  if (route === 'merge')
    return hard
      ? info('Pit exit', metres(EXIT - station), 'Merge')
      : info(icon('left') + 'Merge', metres(EXIT - station), 'Check mirrors')
  const gap = boxDistance(c)
  const num = '#' + drivers[c.driver].num
  const work = c.damage[0] || c.damage[1] ? 'Tyres + front wing' : 'Fresh tyres'
  if (c.pitService) return info('Auto · Hold', c.pitService.toFixed(2) + ' s', work, 'braking')
  if (c.pitWaiting) return info('Auto · Wait', num, 'Traffic passing')
  if (c.pitApproach) return info('Auto stop', num, work)
  if (c.pitServed) {
    const left = HAND_BACK - station
    if (station > PIT_OUT && c.v < 1) return info('Auto · Wait', 'Exit', 'Traffic passing')
    if (left <= 65) return info('Take over in', metres(left), 'Auto pit · Check left')
    if (gap > -9) return info('Auto · Go', num, 'Driving out', 'release')
    return info('Auto exit', metres(left), 'Pit limit 80 km/h')
  }
  if (occupied(c, cars)) return info('Auto · Wait', num, 'Crew busy')
  return info('Auto pit ' + num, metres(gap), 'Limit 80 km/h')
}
function sessionClock(tick) {
  const left = Math.max(0, Math.ceil(SESSION_SECONDS - sessionTime(tick * DT)))
  return Math.floor(left / 60) + ':' + String(left % 60).padStart(2, '0')
}
function flyingCue(car, tick) {
  if (car.idle * DT > 5)
    return `<div class="penalty">Move within ${Math.ceil(IDLE_SECONDS - car.idle * DT)} s · No time</div>`
  if (tick * DT < ROLL_SECONDS + 1 && !car.invalid) {
    const count = Math.ceil(ROLL_SECONDS - tick * DT)
    return `<div class="flying-countdown${count ? '' : ' go'}" role="status"><b>${count || 'GO'}</b>${count ? 'Take over at GO' : 'Timer started'}</div>`
  }
  return ''
}
function qualifyingResult(r, me, players) {
  const grid = r.phase === 'lineup'
  const cars = grid ? r.cars : r.cars.slice().sort(qualifyingOrder)
  const result = (car) => {
    if (!grid && !car.finish) return car.absent ? 'Stopped' : 'On track'
    const { time, invalid } = car.qualifying || { time: qualifyingTime(car), invalid: car.invalid }
    return invalid ? 'Invalid' : time ? clock(time) : 'No time'
  }
  const rows = cars.map((car, i) =>
    classificationRow(car, me, players, grid || qualifyingTime(car) ? i + 1 : '–', result(car)),
  )
  const next = grid
    ? `Release pedals · Lights in ${Math.ceil(LINEUP_SECONDS - r.tick * DT)} s`
    : `Waiting for drivers · ${sessionClock(r.tick)} left`
  return `<section><small>${grid ? 'Starting grid' : 'Qualifying'}</small>
    <h1>${grid ? 'P' + (me.i + 1) : 'You'} · ${result(me)}</h1>
    <div class="classification">${rows.join('')}</div><strong>${next}</strong></section>`
}
function timingRows(sorted, start, me, players) {
  const rows = [],
    others = []
  for (const [index, car] of sorted.entries()) {
    const d = drivers[car.driver]
    const label = driverLabel(car, me, players)
    const finish = car.finish
      ? '<svg class="finish" role="img" aria-label="Finished" viewBox="0 0 12 12"><path fill="currentColor" d="M0 0h12v9H1v3H0z"/><path fill="#56606e" d="M1 0h3v3H1zm6 0h3v3H7zM4 3h3v3H4zm6 0h2v3h-2zM1 6h3v3H1zm6 0h3v3H7z"/></svg>'
      : ''
    const penalty = car.penalty ? '<strong>+' + car.penalty + ' s</strong>' : ''
    const who = timingName(car, players)
    if (index < start || index >= start + 4) {
      if (label !== 'AI') others.push(`<div>P${index + 1} ${who} ${label} ${penalty}${finish}</div>`)
      continue
    }
    rows.push(`<div class="timing-row${car === me ? ' highlight' : ''}"><b>${index + 1}</b>
      <em style="background:${d.color}"></em>${who}
      <small class="identity">${label}</small>${penalty}${finish}</div>`)
  }
  return rows.join('') + (others.length ? `<aside class="other-players">${others.join('')}</aside>` : '')
}

function drawMap(traffic, me, players, circuit) {
  const { point, bounds } = trackMap(circuit)
  const markers = [...traffic.filter((a) => a !== me && !a.finish), me].map((car) => {
    const [x, y] = point(car.s)
    const label = driverLabel(car, me, players)
    const driver = drivers[car.driver]
    return {
      x,
      y,
      label,
      driver,
      name: seatHtml(car, players),
      mine: car === me,
      rival: car !== me && label !== 'AI',
    }
  })
  content(
    $('#dots'),
    markers
      .map(
        ({ x, y, name, label, mine }) =>
          `<circle role="img" aria-label="${name} · ${label}" cx="${x}" cy="${y}" r="${mine ? 8 : label === 'Player' ? 2 : 4}"
      fill="${mine ? '#ff372c' : 'white'}" stroke="${mine ? 'white' : 'black'}" stroke-width="2"/>`,
      )
      .join(''),
  )
  const tags = placeTags(markers, bounds)
  const lines = tags.map(
    ({ x, y, u, v }) => `<path d="M${x} ${y}L${u} ${v}" stroke="white" stroke-width="1.5"/>`,
  )
  const labels = tags.map(({ x, y, u, v, driver, label }) => {
    const sub = label === 'AI sub'
    return `<g class="${sub ? 'sub' : 'player'}">
      ${sub ? '' : `<path d="M${x} ${y - 7}l7 7-7 7-7-7Z" stroke="#07101b" stroke-width="2"/>`}
      <rect x="${u - 20}" y="${v - 9}" width="40" height="18" rx="3"/>
      <text x="${u}" y="${v + 5}" text-anchor="middle">${driver.tag}${sub ? ' AI' : ''}</text></g>`
  })
  content($('#tags'), lines.join('') + labels.join(''))
  content(
    $('#map-key'),
    traffic.length < 2
      ? ''
      : '<span class="self-dot">You</span>' +
          (tags.some((m) => m.label === 'Player') ? '<span class="player">Player</span>' : '') +
          (markers.some((m) => m.label.startsWith('AI')) ? '<span>AI</span>' : ''),
  )
}
export function telemetry(r, c, practice, pad, blocked = false, control = {}, players) {
  const circuit = getCircuit(r.circuitId ?? defaultCircuit.id)
  const { sample, LENGTH, wrap } = circuit.track
  const { PIT_IN, pitStation } = circuit.pitlane
  const tick = r.tick
  const hard = unassisted(r.difficulty, c)
  const qualifying = r.phase === 'qualifying'
  const traffic = qualifying ? [c] : r.cars
  const classified = r.phase === 'lineup' || (qualifying && !!c.finish)
  $('#hud').classList.toggle('qualifying', qualifying)
  $('#hud').classList.toggle('classified', classified)
  const paddles = $('#paddles')
  const autoDrive = (qualifying && !c.lap) || (c.inPits && !c.wrecked)
  if (paddles.inert !== autoDrive) {
    paddles.inert = autoDrive
    $('[data-a="reset"]').disabled = autoDrive
  }
  content($('#qualifying-result'), classified ? qualifyingResult(r, c, players) : '')
  if (classified) return
  const sorted = r.cars.slice().sort(order),
    pos = sorted.indexOf(c)
  const start = Math.max(0, Math.min(pos - 1, sorted.length - 4))
  if (qualifying) {
    content(
      $('#board'),
      `<div class="position">Qualifying <span>${sessionClock(tick)}</span></div>
      <div>${c.lap ? 'Flying lap' : 'Auto drive'} <span>${c.invalid ? '<strong>Invalid</strong>' : '1 / 1'}</span></div>`,
    )
  } else
    content(
      $('#board'),
      `<div class="position">${practice ? 'Practice' : 'P' + (pos + 1) + '<small> / ' + sorted.length + '</small>'} <span>Lap ${c.lap || 1}${practice ? '' : ' / ' + r.laps}</span></div>${practice ? '<div>Best ' + clock(c.best) + '</div>' : timingRows(sorted, start, c, players)}`,
    )
  // Project opponents into the driver's frame for an early warning of
  // overlap, including when they are just outside the mirror field.
  const close = [0, 0]
  if (!c.repair && !c.ghost && c.start === 'away') {
    const p = sample(c.s),
      a = p.angle + c.hdg
    for (const rival of traffic) {
      if (
        rival === c ||
        rival.finish ||
        rival.ghost ||
        rival.repair ||
        (rival.inPits !== c.inPits && Math.abs(c.d - rival.d) > 5)
      )
        continue
      const delta = wrap(rival.s - c.s + LENGTH / 2) - LENGTH / 2
      if (Math.abs(delta) > 22) continue
      const q = sample(rival.s)
      const dx = q.x - p.x + rival.d * Math.cos(q.angle) - c.d * Math.cos(p.angle)
      const dz = q.z - p.z + rival.d * Math.sin(q.angle) - c.d * Math.sin(p.angle)
      const side = dx * Math.cos(a) + dz * Math.sin(a),
        ahead = dx * Math.sin(a) - dz * Math.cos(a)
      if (Math.abs(side) < 1.15 || Math.abs(side) > 7.3 || ahead > 4.5 || ahead < -12) continue
      const k = side < 0 ? 0 : 1
      close[k] = Math.max(close[k], ahead > -5.5 && Math.abs(side) < 4.1 ? 2 : 1)
    }
  }
  for (const [i, el] of Array.from($('#proximity').children).entries()) {
    const level = String(close[i])
    if (el.dataset.near !== level) el.dataset.near = level
  }
  const grid = c.start !== 'away'
  $('#hud').classList.toggle('starting', grid)
  $('#hud').classList.toggle('manual', !!c.manual)
  const gear = c.gear || gearInfo(c.v).gear
  $('#gearbox').textContent = c.manual ? 'MAN' : 'AUTO'
  const rpm = engineSpeed(c)
  $('.revs').classList.toggle('limit', !!c.limiter)
  $('.revs').classList.toggle('shift', rpm > 12100)

  $('#gear').textContent = c.start === 'grid' ? 'N' : gear
  $('#speed').textContent = Math.round(c.v * 3.6)
  $('.revs i').style.clipPath =
    'inset(0 ' + 100 * (1 - Math.min(1, Math.max(0, (rpm - 4300) / 8400))) + '% 0 0)'
  $('#braking').style.transform = 'scaleX(' + c.brake + ')'
  $('#driving').style.transform = 'scaleX(' + c.throttle + ')'
  content(
    $('#grip'),
    c.repair || c.wrecked
      ? ''
      : c.inPits
        ? 'Auto pit'
        : c.ghost
          ? 'Rejoining'
          : c.rough > 0.1 && (c.surface === 'grass' || c.surface === 'gravel')
            ? c.surface
            : c.lockup > 0.5
              ? 'Lock-up'
              : c.spin > 0.34
                ? 'Wheelspin'
                : !hard && c.manual && c.limiter && gear < 8
                  ? 'Shift up'
                  : c.heat > 0.79
                    ? 'Tyres hot'
                    : c.wear > 0.72
                      ? 'Tyres worn'
                      : c.invalid
                        ? 'Invalid lap'
                        : '',
  )
  content($('#faults'), faults(c, pad, practice))
  $('#hud').classList.toggle('invalid', !!c.invalid)
  const elapsed = qualifying && !c.lap ? 0 : c.finish ? c.last : Math.max(0, tick * DT - c.split)
  $('#timer').textContent = qualifying && !elapsed ? '0:00.000' : clock(elapsed)
  signalContent(
    $('#signal'),
    c.finish
      ? 'Finished · Waiting for drivers'
      : c.repair
        ? '<span>Repairs &nbsp; ' + c.repair.toFixed(1) + ' s</span>'
        : (c.pitSpeeding && pitStation(c.s) < PIT_IN + 75
            ? '<div class="penalty">Pit speeding &nbsp; +5 s</div>'
            : '') ||
          (qualifying ? flyingCue(c, tick) : startPanel(c, tick, pad, blocked, control, hard)) ||
          (c.off && c.v < 3 && !c.wrecked
            ? `<span>Off track${hard ? '' : ' · Steer back or recover'}</span>`
            : ''),
  )
  const pit = pitCue(c, traffic, hard, circuit)
  $('#hud').classList.toggle('pit', !!pit)
  content($('#routecue'), pit)
  const assisted = r.difficulty === 'beginner' && !c.inPits && !c.repair && !c.wrecked && !c.finish
  content(
    $('#assist'),
    assisted ? (c.autoBrake ? '<b class="braking">Auto brake</b>' : 'Brake + steer assist') : '',
  )
  drawMap(traffic, c, players, circuit)
}
