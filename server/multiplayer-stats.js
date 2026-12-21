import { bump, bumpAll } from './stats.js'

export const metrics = Object.freeze([
  'multi.created',
  'multi.started',
  'multi.abandoned',
  'multi.rematch',
  'multi.finished',
  'multi.wait.under1',
  'multi.wait.1-5',
  'multi.wait.5-15',
  'multi.wait.15plus',
  'multi.join.invite',
  'multi.join.code',
  'multi.join.unknown',
  'multi.fail.missing',
  'multi.fail.full',
  'multi.fail.started',
  'multi.fail.other',
  'multi.humans.1',
  'multi.humans.2',
  'multi.humans.3-4',
  'multi.humans.5plus',
  'multi.ai',
  'multi.human-only',
  'multi.drop',
  'multi.resume',
  'multi.expired',
])
const allowed = new Set(metrics)

function lobbyBucket(minutes) {
  if (minutes < 1) return 'multi.wait.under1'
  if (minutes < 5) return 'multi.wait.1-5'
  if (minutes < 15) return 'multi.wait.5-15'
  return 'multi.wait.15plus'
}

function humanBucket(n) {
  if (n === 1) return 'multi.humans.1'
  if (n === 2) return 'multi.humans.2'
  return n < 5 ? 'multi.humans.3-4' : 'multi.humans.5plus'
}

export function createMultiplayerStats(store = { bump, bumpAll }, now = Date.now) {
  // A room is here only until its first start or abandonment. No room
  // identifiers, player data or individual timestamps go to the store.
  const waiting = new WeakMap()
  function count(metric, at) {
    try {
      if (allowed.has(metric)) store.bump(metric, 1, at)
    } catch {}
  }
  return {
    created(room) {
      const at = now()
      waiting.set(room, at)
      count('multi.created', at)
    },
    closed(room) {
      if (waiting.delete(room)) count('multi.abandoned')
    },
    started(room, at = now()) {
      // Share the race counter's timestamp even at a half-hour boundary.
      const created = waiting.get(room)
      // Only a successful "again" can take this room back to the lobby.
      const keys = waiting.delete(room)
        ? ['multi.started', lobbyBucket((at - created) / 60000)]
        : ['multi.rematch']
      keys.push(humanBucket(room.sockets.length), room.state.aiField ? 'multi.ai' : 'multi.human-only')
      // Readers should see the start and its whole grid together.
      try {
        if (keys.every((key) => allowed.has(key)))
          store.bumpAll(
            keys.map((key) => [key, 1]),
            at,
          )
      } catch {}
    },
    joined(via) {
      count(
        via === 'invite' ? 'multi.join.invite' : via === 'code' ? 'multi.join.code' : 'multi.join.unknown',
      )
    },
    rejected(reason) {
      count(
        reason === 'missing' || reason === 'full' || reason === 'started'
          ? 'multi.fail.' + reason
          : 'multi.fail.other',
      )
    },
    disconnected(state, car) {
      if (!state.done && state.phase !== 'lineup' && !car.finish && !car.bot) count('multi.drop')
    },
    resumed: () => count('multi.resume'),
    expired: () => count('multi.expired'),
    finished: (at) => count('multi.finished', at),
  }
}
