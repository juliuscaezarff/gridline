import { existsSync } from 'node:fs'

// Every admin panel registers here: the built-in files in ./panels/ load
// automatically, and server code can register a panel that closes over its own
// state (for example from server/index.js). See the README admin section.
const panels = new Map()
const valid = /^[a-z][a-z0-9-]{0,39}$/
const client = (id) => new URL(`./public/panels/${id}.js`, import.meta.url)

/**
 * @param {{ id: string, title: string, order?: number, refresh?: number,
 *   data: (ctx: object) => unknown }} panel
 *   `data` returns JSON for `server/admin/public/panels/<id>.js`. `refresh` is
 *   how often (seconds) the page reloads it; 0 waits for the Refresh button.
 */
export function registerPanel({ id, title, order = 1000, refresh = 0, data }) {
  if (!valid.test(id)) throw Error(`Admin panel id must match ${valid}: ${id}`)
  if (panels.has(id)) throw Error(`Admin panel already registered: ${id}`)
  if (typeof title !== 'string' || !title) throw Error(`Admin panel ${id} needs a title`)
  if (typeof data !== 'function') throw Error(`Admin panel ${id} needs a data function`)
  if (!Number.isFinite(order) || !(refresh >= 0)) throw Error(`Admin panel ${id} has a bad order or refresh`)
  if (!existsSync(client(id))) throw Error(`Admin panel ${id} has no ${client(id).pathname}`)
  panels.set(id, Object.freeze({ id, title, order, refresh, data }))
}

export function panel(id) {
  return panels.get(id)
}

export function listPanels() {
  return [...panels.values()].sort((a, b) => a.order - b.order || a.id.localeCompare(b.id))
}
