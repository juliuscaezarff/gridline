import './ui/style.css'
import './ui/qualifying.css'
import './ui/player-labels.css'
import './ui/tutorial.css'
import './ui/bindings.css'
import './ui/driver-name.css'
import './ui/leaderboard.css'
import './ui/home-leaderboard.css'
import { paintLayout, selectBindings } from './ui/bindings.js'
import { controllerLayout, layouts } from './ui/controller-layout.js'
import { roomChange } from './ui/player-labels.js'
import { introduction } from './ui/welcome.js'
import { briefingStatus, firstDrive, tutorialStatus } from './ui/tutorial.js'
import { guideHints } from './ui/guide-hints.js'
import { showBriefing, updateHints } from './ui/briefing.js'
import { inspectionControls } from './scene/showroom.js'
import { drivers, grid, entry, biases, validBias } from './race/roster.js'
import { defaultDifficulty, validDifficulty } from './race/difficulty.js'
import { DT, play, race, rolling } from './race/race.js'
import { defaultCircuit, getCircuit } from './circuits/registry.js'
import { assistPace, condition } from './sim/sim.js'
import { controlHistory, present, raceView } from './net/prediction.js'
import { raceLink } from './net/race-link.js'
import { controller } from './ui/controls.js'
import {
  KEY_STEER_SCALE,
  advanceKeys,
  combineInput,
  keyOutput,
  rampedHolds,
  keyState,
  validInputMode,
  validKeySteer,
} from './ui/input-profile.js'
import { guideKey, navigation } from './ui/navigation.js'
import { hasThrottle, lightCount, startingInput } from './race/start.js'
import {
  menu,
  hud,
  results,
  telemetry,
  pause,
  cockpitPanel,
  controlsPanel,
  soundBtn,
  clock,
} from './ui/interface.js'
import { checkPlayerDay, reportPlayer, reportVisit } from './net/player-count.js'
import { driverMix, raceMix, reportRace } from './net/race-count.js'
import {
  NAME_MAX,
  cleanName,
  escapeHtml,
  loadName,
  saveName,
  storageWorks,
  suggestName,
} from './net/driver-name.js'
import { lapReporter, lapTracker } from './net/leaderboard.js'
import { rankPanel } from './ui/leaderboard-panel.js'
import { rankText } from './ui/leaderboard-view.js'
import { homeRows } from './ui/home-leaderboard.js'
import { trackPresence } from './net/presence.js'
import { sound } from './audio/audio.js'

void reportVisit()

const $ = (selector) => document.querySelector(selector)
const canvas = $('#world'),
  app = $('#app')
const reduce = matchMedia('(prefers-reduced-motion:reduce)').matches
const store = {
  get(k) {
    return Number(this.read(k)) || 0
  },
  read(k) {
    try {
      return localStorage.getItem('rgp1-' + k)
    } catch {
      return null
    }
  },
  set(k, v) {
    try {
      localStorage.setItem('rgp1-' + k, String(v))
    } catch {}
  },
}
const linkedRoom = () => new URL(location.href).searchParams.get('room')?.trim().toUpperCase() || ''
let invite = linkedRoom()
if (!/^[A-Z0-9]{5}$/.test(invite)) invite = ''
// Treat this fragment as a one-time request. Preserve the original path,
// query (including invite order and escaping) and browser history state.
function consumeTutorialLink() {
  if (location.hash !== '#tutorial') return false
  history.replaceState(history.state, '', location.href.split('#')[0])
  return true
}
const replay = consumeTutorialLink()
let screen = invite ? 'multi' : replay || !briefingStatus() ? 'briefing' : 'home',
  prev = 'home',
  beforeHelp = 'home',
  lesson = null,
  slide = 0,
  driver = store.get('driver'),
  setup = store.get('setup'),
  bias = validBias(store.get('bias')),
  manual = !!store.get('manual'),
  laps = 1,
  qualifying = false,
  difficulty = defaultDifficulty,
  best = store.get(defaultCircuit.id + '-best')
if (!drivers[driver]) driver = 0
if (![0, 1, 2].includes(setup)) setup = 0
// The driver name lives only in this browser. With storage blocked, a
// suggestion stands in for the session and Play is never held up.
let playerName = loadName() || (storageWorks() ? null : suggestName()),
  nameSkipped = false,
  nameDraft = null
const nameSuggestion = suggestName()
let muted = Boolean(store.get('mute')),
  socket = null,
  room = null,
  busy = false,
  saveFromRoom = null,
  startingRoom = false,
  pendingSettings = null,
  requestedSettings = null
let state = null,
  me = null,
  practice = false,
  paused = false,
  eye = Math.sign(store.get('eye')),
  pillar = Math.sign(store.get('pillar')),
  lens = Math.sign(store.get('lens')),
  minimal = !!store.get('minimal'),
  showLine = store.read('racing-line') !== '0',
  performanceMode = store.read('performance') === '1',
  extra = Math.sign(store.get('mirror')),
  inputMode = validInputMode(store.read('input-mode')),
  keySteer = validKeySteer(store.get('key-steer')),
  lastDevice = 'keyboard',
  keyboard = keyState(),
  gaze = 0,
  mirrorRect = null,
  angleOffset = 0,
  toastTimeout
let then = performance.now(),
  carry = 0,
  lastDraw = 0,
  lastSent = -Infinity,
  lastPacket = 0,
  lastHud = 0,
  lastService = 0
let drag = null,
  reset = false,
  shiftRequest = 0,
  target = null,
  lapSeen = 0,
  rankHint = false
// The in-game Leaderboard screen loads on demand. Lap reports never block.
const boardView = { board: defaultDifficulty, period: 'all', view: undefined }
let boardScreen = null
let lapReports = lapReporter(lapChanged)
let rankedLaps
const viewing = () => !state && screen === 'inspect'
// Online, the host chooses the session difficulty for everyone.
const hardSession = () => state?.difficulty === 'hard'
const inspector = inspectionControls(canvas, viewing, reduce)
const gamepad = controller()
const layout = controllerLayout(store.read('controller-layout'))
const hints = guideHints(app, layout)
function refreshHints() {
  if (screen === 'briefing') updateHints(app, hints)
  else lesson?.updateHints()
}
const navigatorUI = navigation(app, refreshHints, layout)

function controllerHints() {
  const buttons = layout.buttons
  if (screen === 'single')
    for (const el of app.querySelectorAll('[data-pad-hint]')) el.textContent = buttons[el.dataset.padHint]
  if (viewing()) {
    const inspect =
      'Inspect the parked car. Drag or use arrow keys to rotate. Pinch, scroll or press plus and minus to zoom.'
    const padHint = ` On a controller, rotate with the right stick and zoom with ${buttons.brake} and ${buttons.gas}.`
    canvas.setAttribute('aria-label', layout.cockpit ? inspect + padHint : inspect)
  }
  if (state) {
    for (const [action, key, name] of [
      ['reset', 'R', buttons.recover],
      ['mirror', 'C', buttons.mirror],
      ['pause', 'Escape', buttons.menu],
    ]) {
      const shortcut = key + ' on keyboard' + (layout.cockpit ? `, ${name} on controller` : '')
      $(`[data-a="${action}"]`)?.setAttribute('aria-description', shortcut)
    }
  }
  paintLayout(app, layout)
}

function refreshLayout() {
  navigatorUI.updateLayout()
  controllerHints()
  refreshHints()
}
const inputs = controlHistory()
let pad = null,
  blurred = !document.hasFocus()
const keys = new Set(),
  fingers = new Map()
sound.mute(muted)

// The menu, settings and driving lesson work without a 3D context. Only
// start loading the circuit once there is something for it to display.
let scene,
  loading,
  selectedCircuit = defaultCircuit,
  circuitGeneration = 0
sound.setCircuit(selectedCircuit)
function prepareCircuit() {
  if (!loading) {
    const circuit = selectedCircuit
    const generation = circuitGeneration
    loading = import('./scene/scene.js')
      .then(({ makeScene }) => makeScene(canvas, circuit))
      .then((world) => {
        if (generation !== circuitGeneration) return world.dispose()
        // Compile the first frame before we start a race clock or join a room.
        world.draw({ driver, time: 0, dt: 0, angleOffset, compactMenu: screen !== 'home' })
        scene = world
        $('#cover').remove()
        lastDraw = -Infinity
      })
      .catch(() => {
        if (generation === circuitGeneration) {
          loading = null
          message('Circuit unavailable. Check your connection and WebGL 2 support.')
        }
      })
  }
  return loading
}
async function whenReady(next) {
  if (scene) return next()
  if (app.querySelector('dialog[open]')) return
  const dialog = document.createElement('dialog')
  dialog.className = 'circuit-load'
  dialog.setAttribute('aria-labelledby', 'load-title')
  dialog.innerHTML = `<h2 id="load-title">Loading ${selectedCircuit.name}</h2>
    <progress aria-label="Loading circuit"></progress>
    <form method="dialog"><button class="cmd" data-pad-back>Cancel</button></form>`
  app.append(dialog)
  dialog.addEventListener('close', () => dialog.remove(), { once: true })
  dialog.showModal()
  let generation
  do {
    generation = circuitGeneration
    await prepareCircuit()
  } while (generation !== circuitGeneration && dialog.open && dialog.isConnected)
  // Escape, controller Back or a change of screen cancels the intent,
  // even if the shared asset request completes much later.
  if (!dialog.open || !dialog.isConnected) return
  if (!scene) {
    clearMessage()
    dialog.innerHTML = `<h2 id="load-title">Gridline</h2>${introduction}
      <p>${selectedCircuit.name} couldn’t load. Check your connection and enable WebGL 2, then try again.</p>
      <button class="cmd red" type="button">Retry</button>
      <form method="dialog"><button class="cmd" data-pad-back>Back</button></form>`
    const retry = dialog.querySelector('button')
    retry.onclick = () => location.reload()
    retry.focus()
    return
  }
  dialog.close()
  next()
}
function clearMessage() {
  clearTimeout(toastTimeout)
  $('#toast').textContent = ''
}
function message(text) {
  $('#toast').textContent = text
  clearTimeout(toastTimeout)
  toastTimeout = setTimeout(clearMessage, 3200)
}
function show(next) {
  // Keep a scrolled phone lobby and keyboard focus in place on settings updates.
  const redraw = next === screen && ['garage', 'single', 'room', 'leaderboard'].includes(screen)
  const scroll = redraw && $('#sheet')?.scrollTop
  const focus = redraw && document.activeElement?.dataset
  // Re-rendering the Garage must not lose a name that is still being typed.
  if (screen === 'garage' && $('#driver-name')) nameDraft = $('#driver-name').value
  if (screen === 'multi' && $('#code'))
    invite = $('#code')
      .value.trim()
      .toUpperCase()
      .replace(/[^A-Z0-9]/g, '')
      .slice(0, 5)
  if (next === 'garage' && !['garage', 'inspect', 'help', 'tutorial', 'briefing'].includes(screen))
    prev = screen
  if (next === 'inspect' && screen !== 'inspect') inspector.select('Car', true)
  if (next !== screen) {
    // Returning home ends the solo setup.
    if (next === 'home') difficulty = defaultDifficulty
    inspector.clear()
    drag = null
  }
  if (next === 'home') {
    boardView.period = 'all'
    readBoard(screen === 'leaderboard' || screen === 'home')
  }
  screen = next
  // Restore a saved livery on Home, after the first-visit briefing.
  if (['single', 'multi', 'garage'].includes(screen) || (screen === 'home' && driver !== 0)) prepareCircuit()
  if (!viewing()) canvas.removeAttribute('aria-label')
  lastDraw = -Infinity
  if (screen === 'briefing') return showBriefing(app, slide, beforeHelp, hints)
  if (screen === 'tutorial') return lesson.render()
  app.innerHTML = menu({
    circuit: selectedCircuit,
    screen,
    driver,
    setup,
    bias,
    manual,
    laps,
    qualifying,
    difficulty,
    room: requestedSettings ? { ...room, ...requestedSettings } : room,
    muted,
    best,
    invite,
    busy,
    shot: inspector.shot,
    name: nameDraft ?? playerName ?? '',
    suggestion: nameSuggestion,
    preview: boardView,
    board:
      screen === 'leaderboard' &&
      boardScreen?.render({
        ...boardView,
        circuitId: selectedCircuit.id,
        outcome: lapReports.outcome(boardView.board),
      }),
  })
  if (screen === 'help') selectBindings(app, app.hasAttribute('data-gamepad'), layout)
  if (screen === 'single' || viewing()) controllerHints()
  if (busy) for (const b of app.querySelectorAll('#sheet button, #sheet input')) b.disabled = true
  const startButton = $('[data-a="start"]')
  if (startButton) startButton.disabled = !canStartRoom()
  if (room && screen === 'garage') $('[data-a="save"]').disabled = !!saveFromRoom || startingRoom
  if (scroll) $('#sheet').scrollTop = scroll
  if (focus?.padStep) app.querySelector(`[data-pad-step="${focus.padStep}"]`)?.focus({ preventScroll: true })
  else if (focus?.a)
    app.querySelector(`[data-a="${focus.a}"]`)?.focus({ preventScroll: app.hasAttribute('data-gamepad') })
}
function openSlides() {
  if (screen === 'home') beforeHelp = 'home'
  slide = 0
  show('briefing')
}
window.addEventListener('hashchange', () => {
  if (consumeTutorialLink() && screen === 'home' && !room && !busy && !state) openSlides()
})
function endTutorial(outcome) {
  if (lesson) tutorialStatus(outcome)
  else briefingStatus(outcome)
  lesson = null
  hints.select(null)
  show(beforeHelp)
  if (!app.hasAttribute('data-gamepad'))
    app.querySelector('#sheet button:enabled')?.focus({ preventScroll: true })
}
// A narrow viewport can hide both mirror pods. Show the wider internal
// mirror there by default, until the player sets a personal preference.
function mirrorEnabled() {
  return extra ? extra > 0 : innerWidth / innerHeight < 1.35
}
function cockpit() {
  const root = $('#hud')
  if (!root) return
  root.classList.toggle('minimal', minimal)
  root.classList.toggle('reflect', mirrorEnabled())
  $('[data-a="mirror"]').setAttribute('aria-pressed', String(mirrorEnabled()))
  mirrorRect = mirrorEnabled() ? $('#mirror').getBoundingClientRect() : null
  lastDraw = -Infinity
}
window.addEventListener('resize', () =>
  $('.controls-panel') ? controls() : $('.cockpit-panel') ? configure() : cockpit(),
)
function configure() {
  cockpit()
  const panel = $('.cockpit-panel')
  const scroll = panel?.scrollTop
  const focus = panel?.contains(document.activeElement) && document.activeElement.dataset.a
  $('#overlay').innerHTML = cockpitPanel({
    eye,
    lens,
    pillar,
    minimal,
    reflect: mirrorEnabled(),
    performanceMode,
    showLine,
    lineAvailable: !hardSession(),
  })
  if (scroll) $('.cockpit-panel').scrollTop = scroll
  if (focus) $(`.cockpit-panel [data-a="${focus}"]`)?.focus({ preventScroll: true })
}
// Race menu → Controls
function controls() {
  const panel = $('.controls-panel')
  const focus = panel?.contains(document.activeElement) && document.activeElement.dataset.a
  $('#overlay').innerHTML = controlsPanel({ inputMode, lastDevice, keySteer })
  paintLayout(app, layout)
  // A choice that becomes disabled hands focus to the mode stepper.
  const next = focus && $(`.controls-panel [data-a="${focus}"]:enabled`)
  if (focus) (next || $('.controls-panel [data-a="input-next"]')).focus({ preventScroll: true })
}
function cancelLaunch() {
  // Any device's clutch press can be in flight before its echo reaches us.
  if (me && me.start !== 'away' && state.phase === 'race' && !state.done) {
    if (room) send('input', { cancel: true })
    else startingInput(me, { cancel: true })
  }
}
function clear() {
  cancelLaunch()
  gamepad.reset()
  keys.clear()
  if (!viewing()) canvas.removeAttribute('aria-label')
  inspector.clear()
  drag = null
  gaze = 0
  pad = null
  keyboard = keyState()
  lesson?.reset()
  fingers.clear()
  shiftRequest = 0
  reset = false
  document.querySelectorAll('.pressed').forEach((el) => el.classList.remove('pressed'))
}
const key = (...codes) => +codes.some((k) => keys.has(k))
function finger(name) {
  let value = 0
  for (const f of fingers.values()) if (f.name === name) value = Math.max(value, f.value)
  return value
}
const devices = () => ({
  keys: {
    left: key('ArrowLeft', 'KeyA'),
    right: key('ArrowRight', 'KeyD'),
    gas: key('ArrowUp', 'KeyW'),
    brake: key('ArrowDown', 'KeyS', 'Space'),
    clutch: key('ShiftLeft', 'ShiftRight'),
  },
  touch: Object.fromEntries(['left', 'right', 'gas', 'brake', 'clutch'].map((n) => [n, finger(n)])),
})
// Advance the keyboard profile once per frame. input() only reads it,
// because key and pad edges also sample the controls between frames.
function advanceKeyboard(dt) {
  const { keys, touch } = devices()
  const held = rampedHolds(inputMode, keys, touch)
  keyboard = advanceKeys(keyboard, held, dt, me?.v || 0, KEY_STEER_SCALE[keySteer + 1], me?.start === 'away')
}
function input() {
  // Rooms keep running in the menu. On Hard, release the pedals and coast.
  if (paused) return { gas: 0, steer: 0, brake: hardSession() ? 0 : 1, cancel: true }
  return combineInput({
    mode: inputMode,
    ...devices(),
    pad,
    shaped: keyOutput(keyboard),
    away: me?.start === 'away',
  })
}
function startEdge() {
  if (!me || me.start === 'away' || state.phase === 'lineup' || paused || state.done) return
  const control = input()
  if (room) {
    send('input', control)
    lastSent = performance.now()
  } else startingInput(me, control)
}
// Rebind by seat whenever the field is rebuilt. No old predicted pose,
// latched throttle or queued paddle should follow a driver onto the grid.
function bindDriver() {
  inputs.clear()
  lapSeen = 0
  me = state.cars.find((c) => c.id === (room?.you || 'you'))
  rankedLaps.bind(me)
  lastSent = -Infinity
  lastHud = -Infinity
  target = null
  sound.stop()
  clear()
}
function start(r) {
  if (room) clearMessage()
  state = r
  screen = 'race'
  canvas.classList.add('driving')
  paused = false
  then = performance.now()
  carry = 0
  angleOffset = 0
  app.innerHTML = hud(muted, selectedCircuit)
  controllerHints()
  if (rolling(r)) $('#toast').textContent = ''
  rankedLaps = lapTracker()
  bindDriver()
  lapReports.begin()
  rankHint = false
  boardView.board = r.difficulty
  // The host can start while a guest is editing an unconfirmed gearbox choice.
  if (room) manual = me.manual
  void reportPlayer()
  cockpit()
}
function solo(isPractice, drill = false) {
  practice = isPractice
  const line = grid([entry('you', { driver, setup, bias, manual, name: playerName })], !practice)
  if (!practice) line.splice(3, 0, line.shift())
  const r = race(line, practice ? Infinity : laps, {
    qualifying: !practice && qualifying,
    difficulty,
    circuitId: selectedCircuit.id,
  })
  if (drill) {
    const { FAST_LANE, boxStation, teamOf } = selectedCircuit.pitlane
    // Isolated, local-only pit practice. Start before the lap line for
    // every team. The first racing lap is still a complete timed lap.
    r.drill = true
    const c = r.cars[0]
    c.s = boxStation(teamOf(c)) - 65
    c.d = FAST_LANE
    c.inPits = true
    c.damage[0] = 1
    c.wear = 0.69
    c.tyreWear = [0.67, 0.66, 0.69, 0.67]
    clearMessage()
  }
  reportRace(practice ? 'practice' : 'solo', raceMix({ practice, difficulty, laps, qualifying, manual }, app))
  start(r)
}
function raceMenu(value) {
  if (!state || state.done) return
  paused = value
  clear()
  if (paused) {
    sound.stop()
    // The HUD samples every other physics step. Show the frozen clock
    // and cleared clutch now, before the solo pause menu opens.
    if (!room) telemetry(state, me, practice, layout.cockpit)
  }
  $('#overlay').innerHTML = paused ? pause(Boolean(room), state.phase, state.difficulty) : ''
  paintRank()
}
function recordBest(session, car) {
  if (car.best && (!best || car.best < best)) {
    best = car.best
    store.set(selectedCircuit.id + '-best', best)
  }
  const lap = rankedLaps.take(session, car)
  if (lap) lapReports.offer(session.difficulty, lap, { manual: car.manual, input: lastDevice })
}
function paintRank() {
  const slot = $('#board-rank')
  if (!slot || !state) return
  const html = rankPanel(lapReports.outcome(state.difficulty), state.difficulty, state.done ? me : null)
  if (slot._html === html) return
  slot.innerHTML = html
  slot._html = html
}
function lapChanged(board) {
  paintRank()
  const outcome = lapReports.outcome(board)
  const refresh = outcome?.state === 'ranked' || outcome?.state === 'cleared'
  if (screen === 'home' && board === boardView.board && refresh) readBoard()
  if (screen === 'leaderboard' && board === boardView.board) {
    $('#board-own').innerHTML = boardScreen.own(board, outcome)
    if (refresh) loadBoard()
  }
  if (!outcome || !state || state.done || paused || screen !== 'race' || board !== state.difficulty) return
  const result = outcome.result
  let text = ''
  if (outcome.state === 'ranked' && result?.rank && (result.improved || result.week?.improved))
    text = rankText(result)
  else if (outcome.state === 'needs-name' && !rankHint) {
    rankHint = true
    text = practice ? 'Pause to rank your lap' : 'Rank it at the finish'
  }
  if (!text) return
  const toast = $('#toast').textContent
  message(toast.startsWith('Lap ') ? toast + ' · ' + text : text)
}
function openBoard() {
  void lapReports.retry()
  const trigger = $('[data-a="leaderboard"]')
  import('./ui/leaderboard-screen.js')
    .then((module) => {
      if (!trigger?.isConnected || app.querySelector('dialog[open]')) return
      boardScreen = module
      loadBoard(true)
      if (!app.hasAttribute('data-gamepad'))
        $(`[data-a="lb-${boardView.board}"]`)?.focus({ preventScroll: true })
    })
    .catch(() => message('Leaderboard unavailable. Check your connection.'))
}
function loadBoard(reuse) {
  readBoard(reuse)
  show('leaderboard')
}
// Both surfaces use the same response, including an in-flight or unavailable
// one. Only share a recent read on a direct transition, never after driving.
function readBoard(reuse = false) {
  const { board, period, request: last } = boardView
  const now = performance.now()
  if (reuse && last?.board === board && last.period === period && now - last.at < 10000) return
  const request = (boardView.request = { board, period, at: now })
  boardView.view = undefined
  lapReports.board(board, period).then((view) => {
    if (boardView.request !== request) return
    boardView.view = view
    // Keep the focused control and the rest of the menu in place.
    if (screen === 'home') $('.home-laps').innerHTML = homeRows(view, selectedCircuit.name)
    if (screen === 'leaderboard') $('#board-rows').innerHTML = boardScreen.rows(boardView)
  })
}
function finish() {
  if (screen === 'results') return
  if (!room && !practice) reportRace('solo-finish')
  screen = 'results'
  paused = false
  sound.stop()
  clear()
  $('#overlay').innerHTML = results(state, me, room)
  paintRank()
}
function send(type, fields = {}) {
  if (!socket?.ready) return
  const inputId = type === 'input' ? inputs.record(fields, performance.now()) : undefined
  socket.send(JSON.stringify({ type, ...fields, inputId, phase: type === 'input' ? state.phase : undefined }))
}
function canStartRoom() {
  return (
    socket?.ready &&
    room.players[0].id === room.you &&
    (room.fill || room.players.length > 1) &&
    !pendingSettings &&
    !saveFromRoom &&
    !startingRoom
  )
}
// Only the host can edit rules. Keep one request in flight and display the latest
// choices while waiting. A roster broadcast alone doesn't acknowledge a change.
function updateSettings(changes) {
  if (room.players[0].id !== room.you || !socket?.ready || startingRoom) return
  requestedSettings = { ...requestedSettings, ...changes }
  flushSettings()
  show('room')
}
function flushSettings() {
  if (!requestedSettings || pendingSettings) return
  for (const key of Object.keys(requestedSettings))
    if (requestedSettings[key] === room[key]) delete requestedSettings[key]
  if (!Object.keys(requestedSettings).length) {
    requestedSettings = null
    return
  }
  pendingSettings = requestedSettings
  send('settings', pendingSettings)
}
const matches = (actual, expected) => Object.entries(expected).every(([key, value]) => actual[key] === value)

function clearRoomRequests() {
  saveFromRoom = pendingSettings = requestedSettings = null
  startingRoom = false
}
function disconnect() {
  if (socket) {
    const old = socket
    socket = null
    old.close()
  }
  busy = false
  room = null
  target = null
  clearRoomRequests()
}
function leave() {
  clearMessage()
  disconnect()
  clear()
  sound.stop()
  state = null
  canvas.classList.remove('driving')
  me = null
  paused = false
  practice = false
  if (location.search) history.replaceState({}, '', location.pathname)
  show('home')
}
function connect(type) {
  if (busy) return
  const code = $('#code').value.trim().toUpperCase()
  if (type === 'join' && !/^[A-Z0-9]{5}$/.test(code)) {
    message('Enter the five-character room code.')
    $('#code').focus()
    return
  }
  return askName(type, () => whenReady(() => openRoom(type, code)))
}
function rememberName(name) {
  playerName = name
  if (!saveName(name)) message('Name for this tab only. Save it in the Garage to rank laps.')
}

// Ask once for a driver name when Play is pressed without one. Solo can skip
// it until the page reloads. A room needs a name, but the suggestion counts.
function askName(intent, next) {
  const ranking = intent === 'rank'
  const required = ranking || ['multi', 'create', 'join'].includes(intent)
  if (!ranking && (playerName || (!required && nameSkipped))) return next()
  if (app.querySelector('dialog[open]')) return
  const go =
    { rank: 'Rank lap', multi: 'Continue', create: 'Create room', join: 'Join room', go: 'Race' }[intent] ||
    'Drive'
  const dialog = document.createElement('dialog')
  dialog.className = 'name-prompt'
  dialog.setAttribute('aria-labelledby', 'name-title')
  dialog.innerHTML = `<form method="dialog">
    <h2 id="name-title">Your driver name</h2>
    <p>Shown in online rooms and publicly with your best laps. Change it in the Garage.</p>
    <div class="name-row"><input id="name-input" aria-labelledby="name-title" maxlength="${NAME_MAX * 2}" autocomplete="nickname" spellcheck="false" enterkeyhint="go" value="${escapeHtml(suggestName())}"><button type="button" class="shuffle">New name</button></div>
    <p class="name-error" role="alert"></p>
    <button class="cmd red" value="save" data-pad-default>${go}</button>
    <button class="cmd" value="${required ? 'cancel' : 'skip'}" data-pad-back>${required ? 'Cancel' : 'Skip for now'}</button>
  </form>`
  const input = dialog.querySelector('input')
  const error = dialog.querySelector('.name-error')
  let chosen = null
  dialog.querySelector('.shuffle').onclick = () => {
    input.value = suggestName(Math.random, input.value)
    error.textContent = ''
  }
  dialog.querySelector('form').addEventListener('submit', (e) => {
    if (e.submitter && e.submitter.value !== 'save') return
    chosen = cleanName(input.value)
    if (chosen) return
    e.preventDefault()
    error.textContent = 'Use 2–16 letters, numbers or spaces, and keep it friendly.'
    input.focus()
  })
  dialog.addEventListener(
    'close',
    () => {
      dialog.remove()
      if (chosen) {
        rememberName(chosen)
        next()
      } else if (!required) {
        // Skip, Escape or controller Back. The race still starts.
        nameSkipped = true
        next()
      }
    },
    { once: true },
  )
  app.append(dialog)
  dialog.showModal()
  if (!app.hasAttribute('data-gamepad') && matchMedia('(pointer: fine)').matches) input.select()
  else dialog.querySelector('[value="save"]').focus()
}
function openRoom(type, code) {
  busy = true
  show('multi')
  // The editable lobby field survives redraws. Only the URL identifies an invitation.
  const via = type === 'join' ? (code === linkedRoom() ? 'invite' : 'code') : undefined
  socket = raceLink(
    (location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + '/race',
    {
      type,
      code,
      via,
      driver,
      setup,
      bias,
      manual,
      circuitId: selectedCircuit.id,
      name: playerName,
      mix: driverMix(app),
    },
    {
      interrupted() {
        target = null
        inputs.clear()
        clear()
        sound.stop()
        clearTimeout(toastTimeout)
        $('#toast').textContent = 'Reconnecting to race…'
      },
      lost(reason) {
        leave()
        show('multi')
        message(reason)
      },
      receive: receivePacket,
    },
  )
}
function selectCircuit(circuit) {
  if (circuit !== selectedCircuit) {
    const previousLoad = loading
    circuitGeneration++
    scene?.dispose()
    scene = loading = null
    best = store.get(circuit.id + '-best')
    lapReports = lapReporter(lapChanged, Date.now, circuit.id)
    boardView.view = undefined
    boardView.request = null
    selectedCircuit = circuit
    sound.setCircuit(circuit)
    // Do not build two renderers on the same canvas concurrently.
    if (previousLoad) {
      const generation = circuitGeneration
      loading = Promise.resolve(previousLoad).then(() => {
        if (generation !== circuitGeneration) return
        loading = null
        return prepareCircuit()
      })
    } else prepareCircuit()
  }
}
function receivePacket(m, resumed) {
  if ((m.type === 'lobby' || m.type === 'race') && m.circuitId) {
    try {
      selectCircuit(getCircuit(m.circuitId))
    } catch {
      disconnect()
      show('multi')
      message('This circuit is not available in this version of the game.')
      return
    }
  }
  if (m.type === 'error') {
    message(m.message)
    if (!room) {
      disconnect()
      show('multi')
    } else {
      saveFromRoom = null
      startingRoom = false
      if (screen === 'garage' || screen === 'room') show(screen)
    }
  }
  if (m.type === 'lobby') {
    const first = !room
    if (state) clearMessage()
    else if (!first) {
      const { notice, driverChanged } = roomChange(room, m)
      if (notice) message(notice)
      else if (driverChanged) clearMessage()
    }
    room = m
    busy = false
    if (pendingSettings && matches(room, pendingSettings)) {
      pendingSettings = null
      flushSettings()
    }
    const user = room.players.find((p) => p.id === room.you)
    const saved = saveFromRoom && matches(user, saveFromRoom)
    // One choice can be pending. A newer server may accept the car but
    // reject a name that passed this browser's older validation rules.
    if (saveFromRoom && room.choiceApplied && !saved) {
      saveFromRoom = null
      if (screen === 'garage') show('garage')
      message('Car saved with its roster name. Try another driver name.')
    }
    if (first || saved || !['garage', 'inspect', 'help'].includes(screen)) {
      if (first && driver !== user.driver)
        message('Driver taken. You joined as ' + drivers[user.driver].name + '.')
      driver = user.driver
      setup = user.setup
      bias = validBias(user.bias)
      manual = !!user.manual
      if (saved) {
        rememberName(user.name)
        saveFromRoom = null
      }
      state = me = null
      canvas.classList.remove('driving')
      practice = paused = false
      if (screen !== 'room') clear()
      show('room')
    }
  }
  if (m.type === 'race') {
    if (!state) {
      clearRoomRequests()
      start(raceView(m))
    } else if (resumed || state.phase !== m.phase) {
      state = raceView(m, state)
      bindDriver()
      if (resumed) {
        const waiting = rolling(m) || m.phase === 'lineup' || me.finish
        message(m.done ? 'Race finished' : waiting ? 'Reconnected' : 'Reconnected · Controls live')
      }
    }
    // Consume every accepted timing snapshot. Rendering can pause or
    // coalesce packets, and validLap only holds the latest clean crossing.
    const car = m.cars.find((c) => c.id === room.you)
    if (m.done) {
      state = m
      me = car
      target = null
      recordBest(m, car)
      finish()
      $('#overlay').innerHTML = results(state, me, room)
      paintRank()
      return
    }
    recordBest(m, car)
    target = m
    lastPacket = performance.now()
  }
}
function action(a) {
  if (a === 'board-name') return askName('rank', () => lapReports.retry())
  if (a === 'board-retry') return lapReports.retry()
  if ((screen === 'help' || paused) && a.startsWith('layout-') && Object.hasOwn(layouts, a.slice(7))) {
    layout.choice = a.slice(7)
    store.set('controller-layout', layout.choice)
    return refreshLayout()
  }
  if ((screen === 'briefing' || lesson) && a.startsWith('hint-')) {
    hints.select(a.slice(5))
    return refreshHints()
  }
  if (screen === 'home' && a === 'slides') return openSlides()
  if (screen === 'briefing') {
    if (a === 'briefing-skip' || a === 'back') return endTutorial('skipped')
    if (a === 'briefing-finish') return endTutorial('seen')
    if (a === 'tutorial') {
      briefingStatus('seen')
      lesson = firstDrive(app, manual, hints)
      return show('tutorial')
    }
    if (a === 'briefing-next') slide++
    else if (a === 'briefing-prev') slide--
    else return
    return show('briefing')
  }
  sound.unlock()
  if (a === 'sound') {
    muted = !muted
    sound.mute(muted)
    store.set('mute', +muted)
    $('[data-a="sound"]').outerHTML = soundBtn(muted)
    return
  }
  if (a === 'screen') {
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {})
    else document.documentElement.requestFullscreen().catch(() => message('Full screen is unavailable.'))
    return
  }
  if (state) {
    if (a === 'exit') leave()
    else if (a === 'cockpit') configure()
    else if (paused && a === 'controls') controls()
    else if (a === 'pause-menu') raceMenu(true)
    else if (paused && a === 'performance') {
      performanceMode = !performanceMode
      store.set('performance', +performanceMode)
      configure()
    } else if (paused && a === 'racing-line' && !hardSession()) {
      showLine = !showLine
      store.set('racing-line', +showLine)
      configure()
    } else if (a === 'mirror' || a === 'hud') {
      if (a === 'mirror') {
        extra = mirrorEnabled() ? -1 : 1
        store.set('mirror', extra)
      } else {
        minimal = !minimal
        store.set('minimal', +minimal)
      }
      if (paused && $('.cockpit-panel:not(.controls-panel)')) configure()
      else cockpit()
    } else if (paused && (a === 'input-prev' || a === 'input-next')) {
      const modes = ['auto', 'keyboard', 'controller']
      inputMode = modes[(modes.indexOf(inputMode) + (a === 'input-next' ? 1 : 2)) % 3]
      store.set('input-mode', inputMode)
      controls()
    } else if (paused && inputMode !== 'controller' && (a === 'steering-prev' || a === 'steering-next')) {
      keySteer = Math.max(-1, Math.min(1, keySteer + (a === 'steering-next' ? 1 : -1)))
      store.set('key-steer', keySteer)
      controls()
    } else if (paused && (a.startsWith('eye-') || a.startsWith('lens-') || a.startsWith('pillar-'))) {
      const right = a.endsWith('next')
      const change = (n) => ((n + (right ? 2 : 3)) % 3) - 1
      if (a.startsWith('eye-')) {
        eye = change(eye)
        store.set('eye', eye)
      } else if (a.startsWith('pillar-')) {
        pillar = change(pillar)
        store.set('pillar', pillar)
      } else {
        lens = change(lens)
        store.set('lens', lens)
      }
      configure()
    } else if (a === 'restart' && !room && state.phase !== 'qualifying' && state.phase !== 'lineup') {
      sound.stop()
      solo(practice, state.drill)
    } else if (a === 'again') send('again')
    else if (a === 'mouse-pedals' && me.start !== 'away') $('#hud').classList.add('mouse-pedals')
    else if (a === 'pause' || a === 'resume') raceMenu(!paused)
    else if (!paused && !state.done && state.phase !== 'lineup' && !me.finish && !rolling(state)) {
      if (
        (a === 'upshift' || a === 'downshift') &&
        me.manual &&
        me.start === 'away' &&
        !me.repair &&
        !me.inPits &&
        !me.wrecked &&
        !me.finish
      ) {
        shiftRequest = a === 'upshift' ? 1 : -1
        lastSent = -Infinity
      }
      if (a === 'reset' && me.start === 'away' && state.tick > 0 && (!me.inPits || me.wrecked)) {
        reset = true
        lastSent = -Infinity
      }
    }
    return
  }
  if (lesson) {
    if (a === 'tutorial-skip' || a === 'back' || a === 'tutorial-finish') {
      return endTutorial(a === 'tutorial-finish' ? 'completed' : 'skipped')
    }
    if (a.startsWith('tutorial-')) lesson.press(a.slice('tutorial-'.length))
    return
  }
  if (screen === 'help') {
    if (a === 'help-pad' || a === 'help-keys') return selectBindings(app, a === 'help-pad', layout)
    if (a === 'back' || a === 'help') {
      show(beforeHelp)
      // Restore the keyboard trigger. Pad navigation keeps its normal menu default.
      if (!app.hasAttribute('data-gamepad')) $('[data-a="help"]')?.focus({ preventScroll: true })
      return
    }
    if (room || busy) return
    if (a === 'briefing') return openSlides()
    if (a === 'tutorial') {
      lesson = firstDrive(app, manual, hints)
      return show('tutorial')
    }
    return
  }
  if (viewing()) {
    if (a === 'back') return show('garage')
    if (a === 'zoomout' || a === 'zoomin') return inspector.changeZoom(a === 'zoomin' ? 1.24 : 1 / 1.24)
    if (a === 'reframe' || a.startsWith('view-')) {
      inspector.select(a === 'reframe' ? 'Car' : a.slice(5))
      for (const option of app.querySelectorAll('nav button'))
        option.setAttribute('aria-pressed', option.dataset.a === 'view-' + inspector.shot)
      return
    }
  }
  if (a === 'back') {
    if (screen === 'home') return
    if (screen === 'leaderboard') {
      show('home')
      return $('[data-a="leaderboard"]').focus({ preventScroll: true })
    }
    if (screen === 'room' || busy) {
      leave()
      return
    }
    if (screen === 'garage') {
      nameDraft = null
      const seat = room?.players.find((p) => p.id === room.you)
      driver = seat?.driver ?? store.get('driver')
      setup = seat?.setup ?? store.get('setup')
      bias = validBias(seat?.bias ?? store.get('bias'))
      manual = seat?.manual ?? !!store.get('manual')
      return show(prev)
    }
    return show('home')
  }
  if (a === 'help') {
    beforeHelp = screen
    return show('help')
  }
  if (a === 'leaderboard') return openBoard()
  if (screen === 'leaderboard' && a.startsWith('lb-')) {
    const value = a.slice(3)
    if (value === 'all' || value === 'week') boardView.period = value
    else boardView.board = validDifficulty(value, boardView.board)
    return loadBoard()
  }
  if (a === 'save') {
    // An empty field keeps the current name. Anything else must pass the
    // same rules the server applies.
    const typed = $('#driver-name')?.value.trim()
    const name = typed ? cleanName(typed) : playerName
    if (typed && !name) {
      message('Driver names use 2–16 letters, numbers or spaces, and stay friendly.')
      return $('#driver-name').focus()
    }
    if (room && (saveFromRoom || startingRoom || !socket?.ready)) return
    nameDraft = null
    if (room) {
      // A car conflict rejects the entire choice. Wait for this exact
      // seat update before saving a new name in the browser.
      saveFromRoom = { driver, setup, bias, manual, name }
      // The server keeps analytics private and never echoes them in the seat.
      send('choose', { ...saveFromRoom, mix: driverMix(app) })
      return show('garage')
    }
    if (name) rememberName(name)
    store.set('driver', driver)
    store.set('setup', setup)
    store.set('bias', bias)
    store.set('manual', +manual)
    return show(prev)
  }
  if (a === 'inspect') return whenReady(() => show('inspect'))
  if (a === 'multi') return askName(a, () => show('multi'))
  if (a === 'pit-drill') return askName(a, () => whenReady(() => solo(true, true)))
  if (a === 'go' || a === 'practice') return askName(a, () => whenReady(() => solo(a === 'practice')))
  if (a === 'create' || a === 'join') return connect(a)
  if (a === 'copy') {
    const url = location.origin + '/?room=' + room.code
    // Gamepad presses do not always grant browser clipboard permission.
    // A blocking text prompt would strand a controller-only player.
    const fallback = app.hasAttribute('data-gamepad')
      ? () => message('Share the five-character code shown in the room.')
      : () => prompt('Copy this invite link', url)
    if (navigator.clipboard)
      navigator.clipboard
        .writeText(url)
        .then(() => message('Invite link copied'))
        .catch(fallback)
    else fallback()
    return
  }
  if (a === 'start') {
    if (!canStartRoom()) return
    startingRoom = true
    send('start')
    return show('room')
  }
  if (a === 'fill') return updateSettings({ fill: !(requestedSettings?.fill ?? room.fill) })
  if (a.startsWith('circuit-')) {
    const circuit = getCircuit(a.slice('circuit-'.length))
    if (room) return updateSettings({ circuitId: circuit.id })
    selectCircuit(circuit)
    return show(screen)
  }
  if (a === 'qualifying-off' || a === 'qualifying-one') {
    const enabled = a === 'qualifying-one'
    if (room) return updateSettings({ qualifying: enabled })
    qualifying = enabled
    return show(screen)
  }
  if (a.startsWith('difficulty-')) {
    const value = validDifficulty(a.slice('difficulty-'.length))
    if (room) return updateSettings({ difficulty: value })
    difficulty = value
    return show(screen)
  }
  if (a.startsWith('laps-')) {
    const n = Number(a.slice(-1))
    if (room) return updateSettings({ laps: n })
    laps = n
    return show(screen)
  }
  if (a.includes('-')) {
    const [item, dir] = a.split('-'),
      delta = dir === 'next' ? 1 : -1
    if (item === 'team') driver = (driver + delta * 2 + drivers.length) % drivers.length
    if (item === 'driver') driver = driver ^ 1
    if (item === 'setup') setup = (setup + delta + 3) % 3
    if (item === 'transmission') manual = dir === 'manual'
    if (item === 'bias') bias = biases[(biases.indexOf(bias) + delta + biases.length) % biases.length]
    show(viewing() ? 'inspect' : 'garage')
    const button = $('[data-a="' + a + '"]')
    const row = app.hasAttribute('data-gamepad') && button.closest('[data-pad-step]')
    ;(row || button).focus({ preventScroll: true })
    return
  }
  if (a === 'garage' && screen === 'garage') return
  if (a === 'garage' && screen !== 'inspect') nameDraft = null
  show(a)
}
app.addEventListener('click', (e) => {
  const b = e.target.closest('button[data-a]')
  // Pedal pointers are handled on down/up. Keep native keyboard and
  // assistive clicks, but never replay a touch release as a second press.
  if (b?.dataset.pedal && e.detail) return
  if (b) action(b.dataset.a)
})
window.addEventListener('keydown', (e) => {
  if (app.querySelector('dialog[open]')) return
  if (e.target.tagName === 'INPUT') {
    if (e.isComposing) return
    if (e.key === 'Enter' && e.target.id === 'code') action('join')
    if (e.key === 'Enter' && e.target.id === 'driver-name') action('save')
    if (e.key === 'Escape') action('back')
    return
  }
  if (!state) {
    // A held confirm key must not activate the next screen's focused button.
    if (e.repeat && e.key === 'Enter') return e.preventDefault()
    if (screen === 'help' || screen === 'briefing' || lesson) {
      if (e.key === 'Escape' && !e.repeat) return action('back')
      if (
        !e.metaKey &&
        !e.ctrlKey &&
        !e.altKey &&
        (guideKey(app, e, screen === 'briefing') || lesson?.key(e))
      )
        return e.preventDefault()
      if (!lesson) return
    }
    if (viewing() && inspector.key(e.code)) {
      e.preventDefault()
      return
    }
    if (!e.repeat && e.key === 'Escape') action('back')
    if (!e.repeat && e.key === 'Enter' && e.target === document.body && screen === 'home') action('single')
    if (['ArrowUp', 'ArrowDown'].includes(e.key)) {
      e.preventDefault()
      const buttons = [...document.querySelectorAll('#sheet button:enabled')]
      const idx = buttons.indexOf(document.activeElement)
      buttons[(idx + (e.key === 'ArrowUp' ? -1 : 1) + buttons.length) % buttons.length]?.focus()
    }
    return
  }
  if (e.code === 'Escape' && !e.repeat) {
    action('pause')
    return
  }
  if (paused || state.done) return
  if (e.code === 'KeyQ' && !e.repeat) action('downshift')
  if (e.code === 'KeyE' && !e.repeat) action('upshift')
  if (e.code === 'KeyC' && !e.repeat) action('mirror')
  if (e.code === 'KeyH' && !e.repeat) action('hud')
  if (e.code === 'KeyR' && !e.repeat) action('reset')
  if (
    e.code.startsWith('Arrow') ||
    ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'Space', 'ShiftLeft', 'ShiftRight', 'KeyZ', 'KeyX'].includes(e.code)
  ) {
    e.preventDefault()
    if (!e.repeat) {
      keys.add(e.code)
      lastDevice = 'keyboard'
      startEdge()
    }
  }
})
window.addEventListener('keyup', (e) => {
  lesson?.up(e.code)
  if (keys.delete(e.code)) startEdge()
})
app.addEventListener('pointerdown', (e) => {
  const pedal = lesson && e.target.closest('[data-pedal]')
  if (pedal) return lesson.pointer(e, pedal)
  const b = e.target.closest('[data-key]')
  if (!b) return
  e.preventDefault()
  b.setPointerCapture(e.pointerId)
  fingers.set(e.pointerId, { name: b.dataset.key, x: e.clientX, y: e.clientY, value: 1 })
  lastDevice = 'touch'
  if (b.dataset.key.endsWith('shift')) action(b.dataset.key)
  else startEdge()
  b.classList.add('pressed')
})
// Slide towards the centre to unwind steering, or down to feather a pedal.
app.addEventListener('pointermove', (e) => {
  const f = fingers.get(e.pointerId)
  if (!f || f.name === 'clutch' || f.name.endsWith('shift')) return
  if (me?.manual && me.start === 'away' && (f.name === 'brake' || f.name === 'gas')) {
    // A thumb can keep the pedal down and flick up for a gear. Return to
    // rest before the next shift, even if the last flick was before GO.
    if (!f.shifted && f.y - e.clientY > 32) {
      if (!rolling(state)) action(f.name === 'gas' ? 'upshift' : 'downshift')
      f.shifted = true
    } else if (f.y - e.clientY < 13) f.shifted = false
  }
  const delta = f.name === 'left' ? e.clientX - f.x : f.name === 'right' ? f.x - e.clientX : e.clientY - f.y
  f.value = Math.max(0, Math.min(1, (70 - delta) / 60))
})
for (const type of ['pointerup', 'pointercancel', 'lostpointercapture'])
  window.addEventListener(type, (e) => {
    lesson?.release(e)
    const k = fingers.get(e.pointerId)?.name
    if (k) $('[data-key="' + k + '"]')?.classList.remove('pressed')
    if (fingers.delete(e.pointerId)) {
      if (type !== 'pointerup' && me && me.start !== 'away') clear()
      else startEdge()
    }
    if (drag?.id === e.pointerId) {
      drag = null
      gaze = 0
    }
  })
canvas.onpointerdown = (e) => {
  if (viewing()) return
  if ((!state || (!paused && !state.done)) && !drag) {
    if (!scene) prepareCircuit()
    canvas.setPointerCapture(e.pointerId)
    drag = { id: e.pointerId, x: e.clientX, offset: angleOffset }
  }
}
canvas.onpointermove = (e) => {
  if (drag && drag.id === e.pointerId) {
    const change = (e.clientX - drag.x) / innerWidth
    if (state) gaze = change * 3.8
    else angleOffset = drag.offset + change * 5
  }
}
window.addEventListener('blur', () => {
  blurred = true
  clear()
})
window.addEventListener('focus', () => {
  blurred = false
})
document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    clear()
    sound.stop()
    if (state && !room && !state.done) raceMenu(true)
  }
})
// Totals for the private admin panel: what this tab shows, never who it is.
trackPresence(() => {
  if (!state || state.done || me?.finish || (paused && !room)) return null
  return room ? 'online' : 'solo'
})
const padDisconnected = 'Controller disconnected'
function lostPad() {
  lesson?.reset()
  if (pad) cancelLaunch()
  if (pad && !socket?.recovering) message(padDisconnected)
  pad = null
  navigatorUI.hide()
}
window.addEventListener('gamepaddisconnected', (event) => {
  if (gamepad.disconnect(event.gamepad.index)) lostPad()
})
function readPad(now, dt) {
  if (document.hidden || blurred) return
  const driving = state && !paused && !state.done && !socket?.recovering
  const session = state
  // A driving lesson may leave buttons in the overlay while the pedals
  // are live. Keep the stick for steering and use the D-pad for those.
  const overlay = state && $('#overlay')
  const root = !state
    ? app
    : !driving || overlay?.querySelector('button:enabled')
      ? overlay
      : app.querySelector('[data-pad-menu]:not([hidden])')
  // A launch lesson keeps Cross for the clutch, not for selecting the pedal.
  const menuId = state ? root : app.querySelector('dialog[open]') || screen
  const sample = gamepad.read(now, driving, !!root, driving ? !root : !!lesson?.pedals, menuId)
  if (layout.observe(sample?.device)) refreshLayout()
  if (!sample || sample.fresh) {
    if (pad) lostPad()
    if (!sample) return navigatorUI.hide()
    if ($('#toast').textContent === padDisconnected) clearMessage()
  }
  navigatorUI.update(sample, screen, root)
  if (sample.command === 'pause' && session && !session.done) return action('pause')
  if (viewing()) {
    if (sample.look || sample.tilt) inspector.rotate(sample.look * dt * 2.9, -sample.tilt * dt * 1.6)
    if (sample.gas || sample.brake) inspector.changeZoom(Math.exp((sample.gas - sample.brake) * dt * 1.5))
  }
  if (!driving || session !== state || paused || state.done) return sample
  const previousPad = pad
  pad = sample
  if (pad.command || pad.steer || pad.gas || pad.brake || pad.clutch) lastDevice = 'controller'
  if (['mirror', 'hud', 'reset', 'upshift', 'downshift'].includes(pad.command)) action(pad.command)
  if (
    !!previousPad?.clutch !== pad.clutch ||
    hasThrottle(previousPad) !== hasThrottle(pad) ||
    !!previousPad?.brake !== !!pad.brake
  )
    startEdge()
}
function frame(now) {
  let dt = Math.min(0.25, Math.max(0, (now - then) * 0.001))
  then = now
  const before = state
  const sample = readPad(now, dt)
  lesson?.frame(now, sample)
  // A controller can start or restart in this frame. The preceding menu
  // frame must not count against the first light or the practice clock.
  if (state !== before) dt = 0
  // Start the solo roll from the first drawn cockpit, after the switch
  // from the garage and any first-use shader compilation. Rooms use the
  // server's clock even if this tab arrives late.
  const firstRoll = state && !room && rolling(state) && lastHud === -Infinity
  if (firstRoll) dt = 0
  if (state) {
    const beat = rolling(state) ? Math.floor(state.tick * DT) : null
    if (!paused) advanceKeyboard(dt)
    const control = input()
    if (!state.done && !socket?.recovering && (!paused || room)) {
      if (!paused && !me.finish && state.phase !== 'lineup') checkPlayerDay()
      if (room) {
        if (state.phase !== 'lineup' && !me.finish && (now - lastSent >= 33 || reset)) {
          send('input', { ...control, shift: shiftRequest, reset })
          lastSent = now
          shiftRequest = 0
          reset = false
        }
        if (target) present(state, me, target, inputs, now, lastPacket, dt, control)
      } else {
        carry += dt
        while (carry >= DT && !state.done) {
          const phase = state.phase
          play(state, { you: { ...control, shift: shiftRequest, reset } })
          shiftRequest = 0
          reset = false
          carry -= DT
          if (state.phase !== phase) {
            bindDriver()
            break
          }
        }
        recordBest(state, me)
      }
      // Two teams stop on or just after the stripe. Keep the lap result
      // off the crew and countdown until they release the car.
      if (lapSeen !== me.lap && (!me.inPits || (me.pitServed && !me.pitWaiting))) {
        lapSeen = me.lap
        if (me.last) message('Lap ' + (me.lap - 1) + ' · ' + clock(me.last))
      }
      if (state.done) finish()
      if (!paused && !state.done) {
        sound.update(me, state.phase === 'qualifying' ? [me] : state.cars, control)
        if (pad) gamepad.vibrate(me, now)
      }
    }
    // While the car is on jacks, refresh both clocks on the same service
    // tick. Their independent 30 Hz timers can otherwise differ by a frame.
    if (
      me.pitService !== lastService ||
      now - lastHud >= 33 ||
      (beat !== null && beat !== Math.floor(state.tick * DT))
    ) {
      // A keyboard throttle and controller clutch can be used together.
      // Name the held clutch first, then the active accelerator.
      const usingPad =
        !!pad &&
        (me.start === 'away' ||
          pad.clutch ||
          (!control.clutch && (hasThrottle(pad) || (!keys.size && !fingers.size))))
      // Pause clears live input, but the grid and repair cues remain visible.
      const prompts = (usingPad || paused) && layout.cockpit
      telemetry(state, me, practice, prompts, usingPad && pad.blocked, control, room?.players)
      lastHud = now
      lastService = me.pitService
    }
  }
  // Waiting for the other qualifiers needs a live clock but no moving cars.
  const waiting = state?.phase === 'lineup' || (state?.phase === 'qualifying' && me.finish)
  const interval =
    (state && !state.done && !waiting && (!paused || room)) || viewing()
      ? 0
      : state || reduce
        ? 250
        : 1000 / 30
  if (scene && now - lastDraw >= interval) {
    scene.draw({
      driver: me?.driver ?? driver,
      car: me,
      cars: state?.phase === 'qualifying' ? [me] : state?.cars,
      look: Number(keys.has('KeyX')) - Number(keys.has('KeyZ')) || gaze || pad?.look || 0,
      virtualMirror:
        mirrorRect && !waiting && (me?.start === 'away' || innerWidth >= innerHeight * 0.96)
          ? mirrorRect
          : null,
      seat: eye * 0.023,
      pillar,
      fov: lens * 7,
      performanceMode,
      showLine: !hardSession() && showLine && !minimal && !paused && !waiting && !state?.done,
      // Beginner assists brake for slower corners, so the line shows that pace.
      assistPace:
        state?.difficulty === 'beginner' && me && !me.bot && !me.wrecked ? assistPace * condition(me) : null,
      dt: paused && !room ? 0 : dt,
      time: reduce ? 0 : now * 0.001,
      lights: state ? lightCount(state.tick) : 0,
      angleOffset,
      inspection: viewing() ? inspector.preview() : null,
      compactMenu: screen !== 'home',
    })
    if (firstRoll) then = performance.now()
    lastDraw = now
  }
  requestAnimationFrame(frame)
}
show(screen)
requestAnimationFrame(frame)
