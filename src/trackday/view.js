import { escapeHtml as esc, NAME_MAX } from '../net/name-rules.js'
import { carById, cars } from './roster.js'
import { difficulties, validDifficulty } from '../race/difficulty.js'
import { circuitMap } from './map.js'
import { defaultCircuit, getCircuit, listCircuits } from '../circuits/registry.js'
import { classifiedTime, clock, standings, write } from './standings.js'
import { aids as drivingAids, condition, diagram, faults, gripCue, pitCue } from './feedback.js'

const paths = {
  sound: 'M3 9h4l5-4v14l-5-4H3z M16 8q4 4 0 8 M19 5q7 7 0 14',
  muted: 'M3 9h4l5-4v14l-5-4H3z M16 9l6 6m0-6-6 6',
  help: 'M4 5h16v13H4z M7 9h1m3 0h1m3 0h1 M9 14h6',
  menu: 'M8 5v14m8-14v14',
  lights: 'M11 7q11-5 11 5t-11 5z M3 7h5M2 12h6m-5 5h5',
  camera: 'M3 7h5l2-3h4l2 3h5v13H3z M16 13a4 4 0 1 1-8 0 4 4 0 0 1 8 0',
  reset: 'M4 11a8 8 0 1 1 2 7M4 5v6h6',
  create: 'M6 4v16M6 5q4-3 8-1t7 0v9q-3 2-7 0t-8 1',
  join: 'M13 4h7v16h-7 M3 12h12m-5-5 5 5-5 5',
  practice: 'M12 7a7 7 0 1 1 0 14 7 7 0 0 1 0-14M10 3h4m-2 0v4m0 7 3-3M17 8l2-2',
  prev: 'M15 5l-7 7 7 7',
  next: 'M9 5l7 7-7 7',
  copy: 'M9 9h11v12H9z M5 16H3V3h12v2',
  plus: 'M5 12h14M12 5v14',
  minus: 'M5 12h14',
  orbit: 'M14 5q8 2 8 7t-10 5Q2 17 2 12q0-4 6-6M5 4l4 2-2 4',
}
const icon = (id) => `<svg aria-hidden="true" viewBox="0 0 24 24"><path d="${paths[id]}"/></svg>`
const tool = (id, label, glyph = id) =>
  `<button class="tool" data-do="${id}" title="${label}" aria-label="${label}">${icon(glyph)}</button>`
const command = (id, label, primary = false, glyph) =>
  `<button class="command ${primary ? 'primary' : ''}" data-do="${id}">${glyph ? icon(glyph) : ''}${label}${icon('next')}</button>`
const leave = (label = 'Leave room') => `<button class="subtle" data-do="leave">${label}</button>`
const ranking =
  '<section class="ranking" aria-label="Public GP laps"><div class="lap-ranking" role="status"></div></section>'
const short = { i20: 'Elite i20', vitara: 'Grand Vitara', xcent: 'Xcent', venue: 'Venue' }
const swatch = (car) => `<i class="swatch" style="background:${car.color}"></i>`

export function soundTool(sound) {
  return tool('sound', `Turn sound ${sound ? 'off' : 'on'} (M)`, sound ? 'sound' : 'muted')
}

export function bay(panel, sound, circuit = defaultCircuit) {
  return `<section class="panel"><div class="stack">
    <header>
      <h1><svg aria-hidden="true" viewBox="0 0 74 40"><path d="M0 37 18 4h46q13 0 5 13l-5 8H49l8 12H39L26 17h27l2-4H27L14 37z"/></svg>Gridline <em>Track Day</em></h1>
      <div class="venue" data-short="${esc(circuit.name)}"><img src="${esc(circuit.flag)}" alt="${esc(circuit.country)}">${esc(circuit.displayName)}</div>
    </header>${panel}
    <small class="pad-hint">D-pad Move · A / × Select · B / ○ Back · LB / RB Car</small>
    </div></section>
    <div class="stage">
      <div class="tools">${soundTool(sound)}<button class="tool help" data-do="help">${icon('help')}Controls</button></div>
      <div class="inspect"><span>${icon('orbit')}Drag to orbit</span>${tool('plus', 'Zoom in')}${tool('minus', 'Zoom out')}</div>
    </div>`
}

export function selection(carId) {
  const car = carById(carId)
  return `<div class="model" aria-live="polite">
    <div class="label"><span>${swatch(car)}${car.paint}</span>0${cars.indexOf(car) + 1} / 04</div>
    <h2>${car.name}</h2></div>
    <div class="picks">${cars
      .map(
        (item) =>
          `<button data-do="pick" data-value="${item.id}" aria-pressed="${item === car}">${short[item.id]}</button>`,
      )
      .join('')}</div>`
}

export function garage(choice, code, edit, difficulty, circuit = defaultCircuit) {
  const create = command('create', 'Create room', !code, 'create')
  const join = `<div class="join">
    <input id="code" aria-label="Room code" placeholder="Code" value="${esc(code)}" maxlength="5" spellcheck="false" autocomplete="off" autocapitalize="characters" enterkeyhint="go">
    ${command('join', 'Join', !!code, 'join')}
  </div>`
  return `<div id="selection">${selection(choice.carId)}</div>
    <label class="plate"><span class="label">Plate name</span>
      <input id="name" autocomplete="off" spellcheck="false" maxlength="${NAME_MAX}" value="${esc(choice.name)}" placeholder="Driver" enterkeyhint="done">
    </label>
    ${edit ? '' : circuitSelect(circuit.id, true) + levels(difficulty, 'Difficulty · Solo &amp; new rooms')}
    <div class="actions">${
      edit
        ? command('save', 'Save choice', true) + '<button class="subtle" data-do="back">Cancel</button>'
        : (code ? join + create : create + join) + command('practice', 'Solo practice', false, 'practice')
    }
    </div>
    ${edit ? '' : ranking}`
}

export const aids = {
  beginner: 'Steering assist · Car brakes for bends',
  intermediate: 'Limits wheelspin and helps catch slides.',
  hard: 'No driving aids or racing line.',
}

const options = (field, choices, active) =>
  `<div class="picks">${choices
    .map(
      (value) =>
        `<button data-do="${field}" data-value="${value}" aria-pressed="${value === active}">${difficulties[value]?.name ?? value}</button>`,
    )
    .join('')}</div>`

function circuitSelect(id, choose) {
  const selected = getCircuit(id)
  const circuits = listCircuits()
  // The bay header already identifies the only circuit. Show controls when
  // there is a real choice, keeping the phone garage compact in the meantime.
  if (circuits.length === 1) return ''
  return `<div class="setting" role="group" aria-label="Circuit"><span class="label">Circuit${choose ? '' : ' · Host choice'}</span>${
    choose
      ? `<div class="picks">${circuits
          .map(
            (item) =>
              `<button data-do="circuitId" data-value="${esc(item.id)}" aria-pressed="${item.id === id}"${circuits.length === 1 ? ' disabled' : ''}>${esc(item.name)}</button>`,
          )
          .join('')}</div>`
      : `<strong>${esc(selected.name)}</strong>`
  }</div>`
}

function levels(value, label) {
  const active = validDifficulty(value)
  return `<div class="levels" role="group" aria-labelledby="difficulty-label" aria-describedby="aids">
    <span id="difficulty-label" class="label">${label}</span>
    ${options('difficulty', Object.keys(difficulties), active)}
    <div class="guidance">
      <p id="aids" aria-live="polite">${aids[active]}</p>
      <span>Valid laps rank publicly under your GP name.</span>
    </div>
  </div>`
}

export function lobby({ code, players, you, host, laps, difficulty, circuitId = defaultCircuit.id }) {
  const active = validDifficulty(difficulty)
  const own = you === host
  return `<button data-do="copy" class="copy" aria-label="Copy invite link for room ${esc(code)}">
      <span class="label">Room</span><strong>${esc(code)}</strong>${icon('copy')} Copy link</button>
    <div class="grid"><div class="label">Starting grid · ${players.length}</div>
    ${players
      .map(
        (player, index) => `<div class="row ${player.id === you ? 'me' : ''}">
      <b>${index + 1}</b><span><bdi>${esc(player.name)}</bdi>${player.id === you ? ' · You' : ''}${player.id === host ? ' · Host' : ''}</span>
      ${swatch(carById(player.carId))}${short[player.carId]}
    </div>`,
      )
      .join('')}</div>
    <button class="change" data-do="edit">Change car &amp; plate ${icon('next')}</button>
    ${circuitSelect(circuitId, own)}
    ${
      own
        ? `<div class="setting" role="group" aria-label="Laps">
        <span class="label">Laps</span>${options('laps', [1, 3, 5], laps)}
      </div>
      ${levels(active, 'Room difficulty')}
      ${command('start', 'Start race', true, 'create')}`
        : `<div class="waiting"><strong>${laps} lap${laps === 1 ? '' : 's'} · ${difficulties[active].name}</strong>
        <p id="aids">${aids[active]}</p>Waiting for the host to start</div>`
    }
    ${leave()}`
}

export function results({ cars, host, circuitId }, you, order) {
  const circuit = getCircuit(circuitId ?? defaultCircuit.id)
  return `<section class="overlay"><div class="sheet"><div class="label">${esc(circuit.name)} · Race results</div>
    <h2>Classification</h2>
    ${[...cars]
      .sort(order)
      .map(
        (car, index) => `
      <div class="row ${car.id === you ? 'me' : ''}">
        <b>${index + 1}</b>${swatch(carById(car.carId))}
        <span><bdi>${esc(car.name)}</bdi>${car.id === you ? ' · You' : ''}<small>${short[car.carId]}</small></span>
        <div class="classified">${car.finish && !car.dnf ? clock(classifiedTime(car)) : 'DNF'}
          ${car.penalty ? `<small>+${Number(car.penalty)} s penalty</small>` : ''}</div>
      </div>`,
      )
      .join('')}
    ${ranking}
    ${host === you ? command('again', 'Rematch', true) : '<div class="waiting">Waiting for the host to rematch</div>'}
    ${leave()}</div></section>`
}

export function help(racing, solo, difficulty, showLine) {
  const hard = difficulty === 'hard'
  return `<div class="overlay"><section class="sheet">
    <div class="label">${!racing ? 'Track Day' : solo ? 'Practice paused' : 'Online · Race continues'} · ${difficulties[validDifficulty(difficulty)].name}</div>
    <h2>Controls</h2>
    <div class="help-actions">${command('back', racing ? 'Resume' : 'Back', true)}
      ${racing ? leave(solo ? 'End practice' : 'Leave race') : ''}</div>
    <button class="change" data-do="line" aria-pressed="${showLine}" ${hard ? 'disabled' : ''}>
      Racing line <b>${hard ? 'Off on Hard' : showLine ? 'On' : 'Off'}</b>
    </button>
    ${racing ? ranking : ''}
    <table><thead><tr><th></th><th>Keyboard</th><th>Controller</th></tr></thead>
    <tbody>${[
      ['Steer', 'A D / ← →', 'Left stick'],
      ['Accelerate', 'W / ↑', 'RT / R2'],
      ['Brake', 'S / ↓ / Space', 'LT / L2'],
      ['Camera', 'C', 'Y / △'],
      ['Headlights', 'H', 'D-pad up'],
      ['Recover', 'R', 'X / □'],
      ['Sound', 'M', 'D-pad down'],
      ['Menu', 'Esc', 'Menu / Options'],
    ]
      .map((row) => `<tr>${row.map((cell) => `<td>${cell}</td>`).join('')}</tr>`)
      .join('')}</tbody></table>
    <p>Hold an arrow and a pedal together. Slide inward to ease steering or down to ease off a pedal.</p>
    <p>Recovery repairs the car and invalidates this lap. More damage costs more time in a race.</p>
    ${racing ? '' : '<p>Change cars with ← → or the bumpers. Drag or use the right stick to orbit. Pinch, scroll or use triggers to zoom.</p>'}
  </section></div>`
}

export function instruments(sound, circuit = defaultCircuit) {
  const hold = (id, text) => `<button tabindex="-1" data-hold="${id}" aria-label="${id}">${text}</button>`
  return `<div id="hud">
    <div class="timing" id="board">
      <div class="position"><strong id="place"></strong><span id="lap"></span></div>
      <div id="standings" aria-label="Standings · Gap to leader · Grid number"></div>
    </div>
    <div class="tools">
      ${tool('camera', 'Switch camera (C)')}${tool('lights', 'Headlights (H)')}${tool('reset', 'Recover and repair (R)')}${soundTool(sound)}${tool('menu', 'Race menu (Esc)')}
    </div>
    <div class="track-map">${circuitMap(circuit).html}<div id="map-key"><span>You</span><span>Grid no.</span></div></div>
    <div class="signals">
      <div id="cue" role="status"></div>
      <div id="grip"></div>
      <div id="routecue"></div>
      <div id="faults" hidden>${diagram}<div><b id="fault"></b><span id="effect"></span>
        <span class="recovery"><span class="prompt"></span><span id="repair"></span></span></div>
      </div>
    </div>
    <div class="dash">
      <div class="instruments">
        <div id="difficulty"></div>
        <div id="assist"></div>
        <div class="revs"><i id="rpm"></i></div>
        <div class="metrics"><b id="gear"></b><strong id="speed"></strong><small>km/h</small></div>
        <div class="inputs"><i id="brake"></i><i id="steer"></i><i id="gas"></i></div>
      </div>
      <div class="clocks">
        <div><span id="validity"></span><b id="timer"></b></div>
        <div><span id="last-label"></span><b id="last"></b></div>
        <div><span>Best</span><b id="best"></b></div>
        <div><span id="elapsed"></span><b id="time"></b></div>
      </div>
    </div>
    <div class="touch"><div>${hold('left', icon('prev'))}${hold('right', icon('next'))}</div>
      <div>${hold('brake', 'Brake')}${hold('gas', 'Gas')}</div></div>
  </div>`
}

export function dashboard(root, order, dt) {
  const nodes = Object.fromEntries([...root.querySelectorAll('#hud, #hud [id]')].map((el) => [el.id, el]))
  const pedals = [...root.querySelectorAll('[data-hold]')]
  const parts = [...nodes.faults.querySelectorAll('[data-part]')]
  const set = (key, value) => write(nodes[key], value)
  let updateField, hits, impactUntil
  return (state, you, input) => {
    const circuit = getCircuit(state.circuitId ?? defaultCircuit.id)
    const { cars, tick, laps } = state
    const car = cars.find((c) => c.id === you)
    const sorted = [...cars].sort(order)
    updateField ??= standings(nodes, cars, you, circuit)
    updateField(sorted, car, laps)

    const time = tick * dt
    const ended = car.finish || car.dnf
    const current = car.finish ? car.last : car.lap && !car.dnf ? time - car.split : null
    set('place', laps ? `P${sorted.indexOf(car) + 1} / ${cars.length}` : 'Practice')
    set('lap', laps ? `Lap ${Math.min(laps, car.lap || 1)} / ${laps}` : `Lap ${car.lap || 1}`)
    // GP clears invalid at the stripe, including at the flag. The latest
    // eligible lap number identifies an invalid last lap even after that.
    const completed = car.finish ? car.lap : car.lap - 1
    const invalidLast = !!car.last && car.invalid !== undefined && car.validLap?.number !== completed
    const invalid = car.finish ? invalidLast : !!car.invalid
    set('validity', invalid ? 'Invalid lap' : 'Lap')
    set('last-label', invalidLast ? 'Last invalid' : 'Last')
    nodes.hud.classList.toggle('invalid', invalid)
    nodes.hud.classList.toggle('invalid-last', invalidLast)
    set('elapsed', car.finish ? 'Total' : 'Elapsed')
    set('time', clock(car.finish ? classifiedTime(car) : time))
    set('timer', current == null ? '—' : clock(current))
    set('last', car.last ? clock(car.last) : '—')
    set('best', car.best ? clock(car.best) : '—')
    const cue = car.dnf
      ? 'DNF'
      : car.finish
        ? 'Finished'
        : time < 0
          ? Math.ceil(-time)
          : time < 1 && laps
            ? 'GO'
            : ''
    set('cue', cue)
    nodes.cue.classList.toggle('go', cue === 'GO')

    const difficulty = validDifficulty(state.difficulty)
    set('difficulty', difficulties[difficulty].name)
    const aid = drivingAids(car, difficulty)
    set('assist', aid)
    nodes.assist.classList.toggle('braking', aid === 'Auto brake')
    if (hits !== car.hits) {
      hits = car.hits
      if (car.impact) impactUntil = time + 1
    }
    set('grip', gripCue(car, car.impact > 0.05 || time < impactUntil))
    set('routecue', pitCue(car, cars, difficulty === 'hard', circuit))
    const report = faults(car, !laps)
    nodes.faults.toggleAttribute('hidden', !report)
    if (report) {
      set('fault', report.title)
      set('effect', report.effect)
      set('repair', report.action)
      nodes.faults.classList.toggle('wrecked', !!car.wrecked)
      nodes.faults.classList.toggle('recover', !car.repair && (!car.inPits || car.wrecked))
      for (const part of parts) {
        const index = Number(part.dataset.part)
        const stroke = condition(car.damage[index], index)
        if (part.getAttribute('stroke') !== stroke) part.setAttribute('stroke', stroke)
      }
    }

    set('speed', Math.round(Math.abs(car.v) * 3.6))
    set('gear', car.gear < 0 ? 'R' : car.gear || 'N')
    const revs = Math.min(1, Math.max(0, (car.rpm - 4300) / 8400))
    nodes.rpm.style.clipPath = `inset(0 ${100 * (1 - revs)}% 0 0)`
    nodes.rpm.classList.toggle('shift', car.rpm > 12100)
    nodes.rpm.classList.toggle('limit', !!car.limiter)
    nodes.gas.style.transform = `scaleX(${ended ? 0 : car.throttle})`
    nodes.brake.style.transform = `scaleX(${ended ? 0 : car.brake})`
    nodes.steer.style.left = `${50 + 45 * input.steer}%`
    for (const pedal of pedals) {
      const key = pedal.dataset.hold
      pedal.classList.toggle(
        'pressed',
        key === 'left' ? input.steer < 0 : key === 'right' ? input.steer > 0 : input[key] > 0,
      )
    }
  }
}
