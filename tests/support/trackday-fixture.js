// Test-only replacements for the four sibling imports in the isolated UI runner.
// Keep real car fields and local driving. Stage packets and probe rendering and sound.
import { DT, order, race, play as advance } from '../../src/trackday/race.js'

export { DT, order, race }

const probe = (window.probe = {
  commands: [],
  poses: [],
  steps: [],
  sounds: [],
  sizes: [],
  closed: 0,
})
export function play(state, { solo }) {
  probe.steps.push({ ...solo })
  advance(state, { solo })
}
probe.grid = (you = 'me', host = you, difficulty = 'intermediate') => ({
  type: 'lobby',
  code: 'ABCDE',
  you,
  host,
  laps: 1,
  circuitId: 'sepang',
  difficulty,
  players: [
    { id: 'me', name: 'Rapid', carId: 'venue' },
    { id: 'other', name: '<b>Peer</b>', carId: 'venue' },
  ],
})
probe.packet = (frame, done = false, speeds = []) => {
  const { players, laps, difficulty, host } = probe.room
  const state = race(players, { laps, difficulty })
  state.cars[0].s = frame / 4
  for (const [i, speed] of speeds.entries()) state.cars[i].v = speed
  if (done) {
    state.cars[0].finish = 130.5
    state.cars[1].dnf = true
  }
  probe.receive({ type: 'race', ...state, tick: frame - 3, frame, host, done })
}
export function trackdayLink(initial, { receive, lost }) {
  probe.commands.push(initial)
  probe.receive = (event) => {
    if (event.type === 'lobby') probe.room = event
    receive(event)
  }
  probe.lost = lost
  return {
    ready: true,
    send(command) {
      probe.commands.push(command)
    },
    close() {
      probe.closed++
    },
  }
}
export function createRenderer(canvas) {
  if (sessionStorage.fail) throw new Error('test renderer failed')
  canvas.style.background = 'radial-gradient(ellipse at center, #52657a 10%,#142438 80%)'
  return {
    garage(choice) {
      probe.choice = { ...choice }
    },
    render(state, you, camera, dt, { showLine }) {
      const sent = you === 'solo' ? probe.steps.length : probe.commands.length
      probe.poses.push({ state: structuredClone(state), you, camera, dt, showLine, sent })
    },
    resize() {
      probe.sizes.push([canvas.clientWidth, canvas.clientHeight])
    },
    zoom(delta) {
      probe.zoom = delta
    },
    orbit(dx, dy) {
      probe.orbit = [dx, dy]
    },
    dispose() {
      probe.disposed = true
    },
  }
}
export function createAudio() {
  return Object.fromEntries(
    ['start', 'stop', 'update', 'dispose'].map((key) => [key, () => probe.sounds.push(key)]),
  )
}
