import { bumpAll as storeBatch } from './stats.js'
import { difficulties } from '../src/race/difficulty.js'

// How people play, as totals per category and half hour, never who: no
// player, IP or room code. Names are `mix.<mode>.<dimension>.<value>` and come
// only from these tables, never from client text. A value the client did not
// send is `unknown` (older game versions); anything outside a list is `other`.
// Every counted start bumps exactly one value in each of its mode's
// dimensions, so each dimension adds up to that mode's starts.
const list = (...values) => Object.freeze(values)
export const VALUES = Object.freeze({
  difficulty: list(...Object.keys(difficulties)),
  laps: list('1', '3', '5'),
  qualifying: list('on', 'off'),
  gearbox: list('manual', 'automatic'),
  input: list('keyboard', 'controller', 'touch'),
  device: list('mobile', 'tablet', 'desktop'),
})
// Room settings count once per race. Driver choices count once per human driver.
export const RACE = list('difficulty', 'laps', 'qualifying')
export const DRIVER = list('gearbox', 'input', 'device')
export const MODES = Object.freeze({
  solo: list(...RACE, ...DRIVER),
  online: list(...RACE, ...DRIVER),
  // Practice and pit drills have no laps, qualifying or opponents.
  practice: list('difficulty', ...DRIVER),
})
export const UNKNOWN = 'unknown'
export const OTHER = 'other'
// A real report is under 110 characters. Anything longer is discarded whole.
export const MAX_HEADER = 256

const allowed = new Map(Object.entries(VALUES).map(([dimension, values]) => [dimension, new Set(values)]))
// Every name the whitelist can produce, in display order.
export const metrics = list(
  ...Object.entries(MODES).flatMap(([mode, dimensions]) =>
    dimensions.flatMap((d) => [...VALUES[d], UNKNOWN, OTHER].map((v) => `mix.${mode}.${d}.${v}`)),
  ),
)
const names = new Set(metrics)

// The listed value, `unknown` when nothing was sent, `other` for anything else.
export function classify(dimension, value) {
  if (value === undefined) return UNKNOWN
  return typeof value === 'string' && allowed.get(dimension)?.has(value) ? value : OTHER
}

// The X-Mix header of a solo or practice report, such as
// `difficulty=hard&laps=3&qualifying=on&gearbox=manual&input=touch&device=mobile`.
// A missing key is `unknown`; a repeated key is `other`.
export function fromHeader(mode, header) {
  const dimensions = MODES[mode]
  const all = (value) => Object.fromEntries(dimensions.map((d) => [d, value]))
  if (header === undefined) return all(UNKNOWN)
  if (typeof header !== 'string' || header.length > MAX_HEADER) return all(OTHER)
  const params = new URLSearchParams(header)
  return Object.fromEntries(
    dimensions.map((d) => {
      const sent = params.getAll(d)
      return [d, sent.length > 1 ? OTHER : classify(d, sent[0])]
    }),
  )
}

// The input and device a client sends with create, join and choose: { input, device }.
export function fromMessage(sent) {
  if (sent === undefined) return { input: UNKNOWN, device: UNKNOWN }
  if (sent === null || typeof sent !== 'object' || Array.isArray(sent)) return { input: OTHER, device: OTHER }
  return { input: classify('input', sent.input), device: classify('device', sent.device) }
}

/**
 * Recorders that never throw: a failed count must not reach a request or the
 * race loop. The stats store commits a complete start or rolls it back.
 */
export function createMix({ bumpAll = storeBatch, log = console.error } = {}) {
  // Kept off the player object, which the lobby and race snapshots broadcast.
  // A resumed seat keeps its player object, so a reconnect keeps its mix.
  const drivers = new WeakMap()
  // Each race state is recorded at most once, whatever calls arrive.
  const recorded = new WeakSet()
  function record(counts, at) {
    if (counts.every(([name]) => names.has(name))) bumpAll(counts, at)
  }
  function safely(fn) {
    return (...args) => {
      try {
        fn(...args)
      } catch (error) {
        log('Gameplay mix unavailable', error?.message)
      }
    }
  }
  return {
    // A solo or practice start the browser reported, once the race was stored.
    reported: safely((kind, header, at) => {
      if (kind !== 'solo' && kind !== 'practice') return
      record(
        Object.entries(fromHeader(kind, header)).map(([d, v]) => [`mix.${kind}.${d}.${v}`, 1]),
        at,
      )
    }),
    // A driver's create, join or choose message. A message without a mix
    // keeps what the same driver sent before.
    remember: safely((player, message, previous) => {
      if (!player || typeof player !== 'object') return
      const kept = message?.mix === undefined && previous && drivers.get(previous)
      drivers.set(player, kept || fromMessage(message?.mix))
    }),
    // The host started a room: settings once per race, choices once per human.
    online: safely((room, players, at) => {
      const race = room?.state
      if (!race || typeof race !== 'object' || recorded.has(race)) return
      recorded.add(race)
      const counts = new Map()
      const add = (dimension, value) => {
        const name = `mix.online.${dimension}.${value}`
        counts.set(name, (counts.get(name) ?? 0) + 1)
      }
      add('difficulty', classify('difficulty', room.difficulty))
      add('laps', classify('laps', String(room.laps)))
      add('qualifying', room.qualifying === true ? 'on' : room.qualifying === false ? 'off' : OTHER)
      for (const player of players ?? []) {
        add('gearbox', player?.manual === true ? 'manual' : 'automatic')
        const mix = drivers.get(player)
        add('input', mix?.input ?? UNKNOWN)
        add('device', mix?.device ?? UNKNOWN)
      }
      record([...counts], at)
    }),
  }
}

const shared = createMix()
export const recordReportedMix = shared.reported
export const rememberDriver = shared.remember
export const recordOnlineMix = shared.online
