import { cleanName } from './name-rules.js'
export { NAME_MIN, NAME_MAX, blocked, cleanName, escapeHtml } from './name-rules.js'

// One driver name per browser, shared by the client, the server and the
// leaderboard. Nothing here touches storage or the DOM on import, so the
// server can load it. The server never trusts a name it receives: it runs
// cleanName() again and drops anything that fails. displayName() lives in
// src/race/roster.js, next to the roster names it falls back to.

export const NAME_KEY = 'rgp1-name'

const adjectives = [
  'Turbo',
  'Rapid',
  'Sly',
  'Brave',
  'Lucky',
  'Swift',
  'Daring',
  'Cosmic',
  'Sunny',
  'Mighty',
  'Nimble',
  'Fizzy',
  'Zippy',
  'Jolly',
  'Neon',
  'Late',
  'Apex',
  'Blazing',
  'Dizzy',
  'Plucky',
]
const nouns = [
  'Badger',
  'Otter',
  'Falcon',
  'Comet',
  'Gecko',
  'Panda',
  'Lynx',
  'Rocket',
  'Tiger',
  'Fox',
  'Hornet',
  'Koala',
  'Puffin',
  'Bison',
  'Raven',
  'Braker',
  'Llama',
  'Moose',
  'Walrus',
  'Wombat',
]
export const suggestions = adjectives.flatMap((a) => nouns.map((n) => a + ' ' + n))
export function suggestName(random = Math.random, previous) {
  const i = Math.floor(random() * suggestions.length) % suggestions.length
  return suggestions[i] === previous ? suggestions[(i + 1) % suggestions.length] : suggestions[i]
}

// The localStorage getter can itself throw. Keep one stable handle for
// this tab even if access is temporarily blocked during a save.
const local = {
  getItem: (key) => globalThis.localStorage.getItem(key),
  setItem: (key, value) => globalThis.localStorage.setItem(key, value),
  removeItem: (key) => globalThis.localStorage.removeItem(key),
}
// A failed rename can leave the old name readable. Don't advertise it on
// a lap or retry. A different value on disk can be a save from another tab.
const failedWrites = new WeakMap()
function readName(storage) {
  try {
    return cleanName(storage?.getItem(NAME_KEY))
  } catch {
    return undefined // could not read the previous value
  }
}
export function loadName(storage = local) {
  const name = readName(storage)
  if (!name) return null
  const failed = failedWrites.get(storage)
  if (failed && name !== failed.intended && (failed.previous === undefined || name === failed.previous))
    return null
  failedWrites.delete(storage)
  return name
}
// Saves a valid name and returns it, or returns null when nothing was saved.
export function saveName(name, storage = local) {
  const clean = cleanName(name)
  if (!clean || !storage || typeof storage !== 'object') return null
  const previous = readName(storage)
  try {
    storage.setItem(NAME_KEY, clean)
  } catch {}
  if (readName(storage) === clean) {
    failedWrites.delete(storage)
    return clean
  }
  failedWrites.set(storage, { previous, intended: clean })
  return null
}
export function storageWorks(storage = local) {
  try {
    storage.setItem(NAME_KEY + '-probe', '1')
    storage.removeItem(NAME_KEY + '-probe')
    return true
  } catch {
    return false
  }
}
