import './trackday.css'
import { cleanName } from '../net/name-rules.js'
import { defaultDifficulty, validDifficulty } from '../race/difficulty.js'
import { cars, carById } from './roster.js'
import { trackdayLink } from './link.js'
import { DT, race, play, order } from './race.js'
import { createRenderer } from './renderer.js'
import { createAudio } from './audio.js'
import { snapshots } from './motion.js'
import { controls } from './controls.js'
import { rankings } from './rankings.js'
import * as view from './view.js'
import { defaultCircuit, getCircuit } from '../circuits/registry.js'

const canvas = document.querySelector('#world')
const app = document.querySelector('#app')
const $ = (selector) => app.querySelector(selector)
const by = (action) => $(`[data-do="${action}"]`)
const plate = (value) => cleanName(value) || 'Driver'
function roomCode(raw) {
  const code = raw?.trim()
  return /^[a-z0-9]{5}$/i.test(code) ? code.toUpperCase() : ''
}
const invite = new URLSearchParams(location.search).get('room')
let code = roomCode(invite)
let choice = { carId: cars[0].id, name: 'Driver' }
let sound = true
let difficulty = defaultDifficulty
let selectedCircuit = defaultCircuit
let racingLine = true
try {
  choice.name = plate(localStorage.getItem('trackday-name'))
  const saved = localStorage.getItem('trackday-car')
  if (carById(saved)) choice.carId = saved
  sound = localStorage.getItem('trackday-sound') !== 'off'
  difficulty = validDifficulty(localStorage.getItem('trackday-difficulty'))
  racingLine = localStorage.getItem('trackday-racing-line') !== 'off'
} catch {}
function preference(key, value) {
  try {
    localStorage.setItem('trackday-' + key, value)
  } catch {}
}
function remember() {
  try {
    if (!editing) {
      localStorage.setItem('trackday-name', choice.name)
      localStorage.setItem('trackday-car', choice.carId)
    }
    localStorage.setItem('trackday-sound', sound ? 'on' : 'off')
  } catch {}
}

const lifetime = new AbortController()
const { signal } = lifetime
let renderer, audio, input, raf, observer, toastTimer, timeout
let link, room, state, motion, updateHud, pending, editing, modal
let paused = false
let camera = 'cabin'
let headlights = false
let carry = 0
let last = 0
const driving = () => !!state && !state.done && !modal && !paused
const garage = () => !state && !pending && !modal && (!room || editing)
const you = () => room?.you ?? 'solo'
const level = () => state?.difficulty ?? room?.difficulty ?? difficulty
const showLine = () => racingLine && level() !== 'hard'
const ranks = rankings(app, { device: () => input.device(), driving, notify, signal })

function notify(message) {
  clearTimeout(toastTimer)
  let toast = $('#notice')
  if (!toast) {
    toast = document.createElement('div')
    toast.id = 'notice'
    toast.setAttribute('role', 'status')
    app.append(toast)
  }
  toast.textContent = message
  toastTimer = setTimeout(() => toast.remove(), 4000)
}

function startAudio() {
  if (!sound || paused) return
  try {
    audio ??= createAudio()
    Promise.resolve(audio.start()).catch(mute)
  } catch {
    mute()
  }
}
function mute() {
  if (!sound || signal.aborted) return
  sound = false
  audio?.stop()
  refreshSound()
  notify('Sound unavailable. Tap the speaker to retry.')
}
function refreshSound() {
  if (by('sound')) by('sound').outerHTML = view.soundTool(sound)
}

function show(html) {
  const focus = pendingFocus || document.activeElement?.dataset
  pendingFocus = null
  const scroll = $('.panel')?.scrollTop
  modal = null
  app.innerHTML = html
  ranks.paint()
  document.body.classList.toggle('track', !!state)
  if (focus?.do) {
    const target = [...app.querySelectorAll('button')].find(
      (button) => button.dataset.do === focus.do && button.dataset.value === focus.value,
    )
    target?.focus({ preventScroll: true })
  }
  if (scroll && $('.panel .grid') && focus?.do !== 'save') $('.panel').scrollTop = scroll
  renderer.resize()
}

function menu() {
  // A lobby broadcast can arrive while a guest is reading the controls.
  const help = room && modal
  const scroll = help?.scrollTop
  const lineFocused = help && document.activeElement === by('line')
  const html =
    room && !editing ? view.lobby(room) : view.garage(choice, code, editing, difficulty, selectedCircuit)
  show(view.bay(html, sound, selectedCircuit))
  if (help) {
    toggleHelp()
    if (lineFocused && !by('line').disabled) by('line').focus({ preventScroll: true })
    modal.scrollTop = scroll
  }
}

function pick(carId) {
  if (!garage() || !carById(carId)) return
  choice.carId = carId
  const focus = document.activeElement.dataset.do === 'pick'
  $('#selection').innerHTML = view.selection(carId)
  if (focus) $('#selection [aria-pressed=true]').focus({ preventScroll: true })
  if (!editing) remember()
}

// Like GP, brake while the online menu is open except on Hard. A lost
// window always releases all controls, including a queued recovery.
function idle() {
  const brake = modal && room && !paused && level() !== 'hard' ? 1 : 0
  return { steer: 0, gas: 0, brake }
}

function release() {
  input.release()
  carry = 0
  if (link?.ready && state && !state.done) link.send({ type: 'input', ...idle(), headlights, reset: false })
}

function toggleHelp() {
  if (modal) {
    modal.remove()
    modal = null
    for (const child of app.children) child.inert = false
    release()
    if (state) startAudio()
    else by('help')?.focus()
    return
  }
  if (state) audio?.stop()
  for (const child of app.children) child.inert = true
  app.insertAdjacentHTML('beforeend', view.help(!!state, !room, level(), showLine()))
  modal = app.lastElementChild
  release()
  modal.querySelector('[data-do="back"]').focus({ preventScroll: true })
  ranks.paint()
}

function disconnect() {
  clearTimeout(timeout)
  const old = link
  link = room = pending = null
  old?.close()
}

function leave(reason) {
  release()
  if (editing) choice = seat(room)
  disconnect()
  audio?.stop()
  state = motion = updateHud = null
  editing = false
  menu()
  if (reason) notify(reason)
}

function waitFor(command) {
  pending = command
  clearTimeout(timeout)
  timeout = setTimeout(() => leave('No response from the room. Try again.'), 12000)
}

function connect(type) {
  if (link || pending) return
  if (type === 'join' && !roomCode(code)) {
    $('#code').focus()
    notify('Enter a five-character room code using letters and numbers.')
    return
  }
  startAudio()
  remember()
  waitFor({ type })
  show(
    view.bay(
      `<h2>${type === 'create' ? 'Creating room…' : 'Joining room…'}</h2><button data-do="leave">Cancel</button>`,
      sound,
      selectedCircuit,
    ),
  )
  try {
    const socket = trackdayLink(
      { type, ...choice, ...(type === 'join' ? { code } : { difficulty, circuitId: selectedCircuit.id }) },
      {
        receive: (message) => {
          if (socket === link) receive(message)
        },
        lost: (reason) => {
          if (socket === link) leave(reason || 'Connection lost. Join again.')
        },
      },
    )
    link = socket
  } catch {
    leave('Could not connect. Try again.')
  }
}

let pendingFocus
function request(command) {
  if (!link?.ready || pending) return
  waitFor(command)
  pendingFocus = document.activeElement?.dataset
  for (const id of ['start', 'laps', 'difficulty', 'circuitId', 'save', 'again', 'edit']) {
    app.querySelectorAll(`[data-do="${id}"]`).forEach((el) => {
      el.disabled = true
    })
  }
  link.send(command)
}

function seat(message) {
  const mine = message.players.find((player) => player.id === message.you)
  if (mine) return { name: mine.name, carId: mine.carId }
}

function grid(message) {
  try {
    selectedCircuit = getCircuit(message.circuitId ?? defaultCircuit.id)
  } catch {
    return leave('This circuit is unavailable in this version of the game.')
  }
  const mine = seat(message)
  if (!mine) return leave('Your seat is unavailable. Join again.')
  room = message
  code = message.code
  if (state) {
    release()
    state = motion = updateHud = null
    audio?.stop()
  }
  // Another driver can change seats while this player edits or waits for an acknowledgement.
  if (pending?.type === 'start' && message.host === message.you) return
  if (pending?.type === 'choose' && (pending.name !== mine.name || pending.carId !== mine.carId)) return
  if (
    pending?.type === 'settings' &&
    message.host === message.you &&
    (pending.laps !== message.laps ||
      pending.difficulty !== message.difficulty ||
      (pending.circuitId !== undefined && pending.circuitId !== message.circuitId))
  )
    return
  if (editing && !pending) return
  clearTimeout(timeout)
  pending = null
  editing = false
  choice = mine
  remember()
  menu()
}

function start(next) {
  try {
    selectedCircuit = getCircuit(next.circuitId ?? defaultCircuit.id)
  } catch {
    return leave('This circuit is unavailable in this version of the game.')
  }
  release()
  if (editing) choice = seat(room)
  state = next
  ranks.begin(state, you())
  motion = room ? snapshots(DT) : null
  headlights = false
  camera = 'cabin'
  editing = false
  show(view.instruments(sound, getCircuit(next.circuitId ?? defaultCircuit.id)))
  updateHud = view.dashboard(app, order, DT)
  reflectTools()
  startAudio()
}

function receive(message) {
  if (message.type === 'error') {
    if (!room) return leave(message.message)
    if (pending) {
      clearTimeout(timeout)
      pending = null
      if (state?.done) show(view.results(state, you(), order))
      else menu()
    }
    notify(message.message)
  } else if (message.type === 'lobby') grid(message)
  else if (message.type === 'race' && room) {
    if (state?.done && message.host === state.host) return
    if (!state) {
      clearTimeout(timeout)
      pending = null
      start(message)
    }
    state = message
    ranks.record(state)
    if (state.done) {
      release()
      audio?.stop()
      show(view.results(state, you(), order))
    } else motion.push(message)
  }
}

async function copy() {
  const link = location.origin + '/trackday?room=' + room.code
  try {
    await navigator.clipboard.writeText(link)
    notify('Invite link copied')
  } catch {
    if (room) notify('Share room code ' + room.code)
  }
}

function reflectTools() {
  by('camera').setAttribute('aria-pressed', camera === 'chase')
  by('lights').setAttribute('aria-pressed', headlights)
}

// A controller can fill text fields without an operating-system keyboard.
function keypad(field) {
  const dialog = document.createElement('dialog')
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789'
  dialog.innerHTML = `<div class="label"></div><output></output>
    <div class="keys">${[...chars].map((c) => `<button data-do="char" data-value="${c}">${c}</button>`).join('')}
    <button data-do="erase">Delete</button><button data-do="clear">Clear</button>
    <button data-do="done" class="primary">Done</button></div>`
  app.append(dialog)
  dialog.querySelector('.label').textContent = field.getAttribute('aria-label') || 'Plate name'
  dialog.querySelector('output').textContent = field.value
  dialog.onclose = () => dialog.remove()
  dialog.showModal()
  dialog.field = field
}
function typeKey(dialog, id, value) {
  const output = dialog.querySelector('output')
  const field = dialog.field
  if (id === 'back') dialog.close()
  if (id === 'erase') output.textContent = output.textContent.slice(0, -1)
  if (id === 'clear') output.textContent = ''
  if (id === 'char' && output.textContent.length < field.maxLength) output.textContent += value
  if (id === 'done') {
    field.value = output.textContent
    field.dispatchEvent(new Event('input', { bubbles: true }))
    dialog.close()
    field.blur()
    if (field.id === 'rank-name') return field.form.querySelector('[type=submit]').focus()
    by(field.id === 'code' ? 'join' : editing ? 'save' : 'create').focus()
  }
}

function action(id, value) {
  const dialog = $('dialog[open]')
  if (dialog) return typeKey(dialog, id, value)
  if (id === 'keypad' && document.activeElement.id === 'rank-name') return keypad(document.activeElement)
  if (id === 'leave') return leave()
  if (id === 'menu' && !modal && (!state || state.done)) {
    const primary = $('.command.primary')
    if (primary) primary.click()
    return
  }
  if (id === 'back' || id === 'menu') {
    if (modal || (state && !state.done)) return toggleHelp()
    if (editing && !pending) {
      editing = false
      grid(room)
    } else if (room || pending) leave()
    else document.activeElement.blur()
    return
  }
  if (modal) {
    if (id === 'line' && level() !== 'hard') {
      racingLine = !racingLine
      preference('racing-line', racingLine ? 'on' : 'off')
      by('line').setAttribute('aria-pressed', racingLine)
      by('line').querySelector('b').textContent = racingLine ? 'On' : 'Off'
    }
    return
  }
  if (id === 'help') return toggleHelp()
  if (id === 'sound') {
    sound = !sound
    if (sound) startAudio()
    else audio?.stop()
    refreshSound()
    remember()
    return
  }
  if (state && !state.done) {
    if (id === 'reset') input.reset()
    if (id === 'camera') camera = camera === 'cabin' ? 'chase' : 'cabin'
    if (id === 'lights') headlights = !headlights
    reflectTools()
    return
  }
  if (id === 'plus' || id === 'minus') renderer.zoom(id === 'plus' ? -0.5 : 0.5)
  if (id === 'copy') return copy()
  if (pending) return
  if (id === 'pick') pick(value)
  if (id === 'next' || id === 'prev') {
    const index = cars.indexOf(carById(choice.carId))
    pick(cars[(index + (id === 'next' ? 1 : -1) + cars.length) % cars.length].id)
  }
  if (id === 'keypad') keypad(document.activeElement)
  if (id === 'difficulty' && !room) {
    difficulty = validDifficulty(value)
    preference('difficulty', difficulty)
    for (const button of app.querySelectorAll('[data-do="difficulty"]'))
      button.setAttribute('aria-pressed', button.dataset.value === difficulty)
    $('#aids').textContent = view.aids[difficulty]
    return
  }
  if (id === 'circuitId' && !room) {
    selectedCircuit = getCircuit(value)
    menu()
    return
  }
  if (id === 'practice') {
    remember()
    start(race([{ id: 'solo', ...choice }], { laps: 0, difficulty, circuitId: selectedCircuit.id }))
  }
  if (id === 'create' || id === 'join') connect(id)
  if (id === 'edit') {
    editing = true
    menu()
  }
  if (id === 'save') {
    const mine = seat(room)
    if (mine.carId === choice.carId && mine.name === choice.name) return action('back')
    request({ type: 'choose', ...choice })
  }
  if (id === 'start' || id === 'again') {
    startAudio()
    request({ type: id })
  }
  if (
    (id === 'laps' || id === 'difficulty' || id === 'circuitId') &&
    room.you === room.host &&
    String(room[id]) !== value
  )
    request({
      type: 'settings',
      laps: room.laps,
      difficulty: room.difficulty,
      circuitId: room.circuitId,
      [id]: id === 'laps' ? Number(value) : value,
    })
}

function frame(now) {
  let dt = last ? Math.min(Math.max(0, (now - last) * 0.001), 0.1) : 0
  last = now
  try {
    const before = state
    input.poll(now, dt)
    if (state !== before) dt = 0
    if (!state) renderer.garage(choice, dt)
    else if (!state.done) {
      const me = state.cars.find((car) => car.id === you())
      const current = driving() ? input.read(dt, me.v, state.tick >= 0 && me.start === 'away') : idle()
      const step = room ? 1 / 20 : DT
      if (driving() || (room && modal && !paused)) {
        carry += dt
        while (carry >= step) {
          carry -= step
          const control = { ...current, headlights, reset: input.takeReset() }
          if (room) {
            if (link.ready) link.send({ type: 'input', ...control })
            carry %= step
          } else {
            play(state, { solo: control })
            ranks.record(state)
          }
        }
      }
      const pose = motion ? motion.sample(dt) : state
      renderer.render(pose, you(), camera, dt, { showLine: showLine() })
      updateHud(state, you(), current)
      if (sound && driving()) audio?.update(pose, you(), dt)
    }
    raf = requestAnimationFrame(frame)
  } catch (error) {
    fail(error)
  }
}

function dispose() {
  if (signal.aborted) return
  lifetime.abort()
  cancelAnimationFrame(raf)
  observer?.disconnect()
  clearTimeout(toastTimer)
  disconnect()
  audio?.dispose()
  renderer?.dispose()
}

function fail(error) {
  console.error(error)
  dispose()
  app.innerHTML =
    '<div class="overlay"><div class="sheet"><h2>Garage unavailable</h2><p>Check that graphics acceleration is enabled.</p><button class="command primary">Retry</button></div></div>'
  $('button').onclick = () => location.reload()
}

try {
  renderer = createRenderer(canvas)
  input = controls(canvas, {
    signal,
    driving,
    garage: () => !state && !modal && !$('dialog[open]'),
    action,
    orbit: (x, y) => renderer.orbit(x, y),
    zoom: (delta) => renderer.zoom(delta),
    suspend() {
      paused = true
      release()
      audio?.stop()
    },
    resume() {
      paused = false
      last = 0
      if (driving()) startAudio()
    },
  })
  app.addEventListener(
    'click',
    (event) => {
      const button = event.target.closest('button[data-do]')
      if (button && !button.disabled) action(button.dataset.do, button.dataset.value)
    },
    { signal },
  )
  app.addEventListener(
    'input',
    ({ target }) => {
      if (target.id === 'name') choice.name = plate(target.value)
      if (target.id === 'code') code = roomCode(target.value) || target.value
    },
    { signal },
  )
  app.addEventListener(
    'focusout',
    ({ target }) => {
      if (target.id === 'name') {
        if (!cleanName(target.value) && target.value)
          notify('Use 2–16 letters or numbers. Using Driver for now.')
        target.value = choice.name
        if (!editing) remember()
      }
    },
    { signal },
  )
  window.addEventListener('resize', () => renderer.resize(), { signal })
  observer = new ResizeObserver(() => renderer.resize())
  observer.observe(canvas)
  window.addEventListener('pagehide', dispose, { signal })
  window.addEventListener('pageshow', (event) => {
    if (event.persisted) location.reload()
  })
  canvas.addEventListener('webglcontextlost', () => fail(new Error('Graphics connection lost')), { signal })
  menu()
  if (invite !== null && !code) notify('Invalid invite. Enter the five-character room code.')
  raf = requestAnimationFrame(frame)
} catch (error) {
  fail(error)
}
