// Inspect the production output, including imports that are only fetched on demand.
import assert from 'node:assert/strict'
import { build } from 'vite'

const { output } = await build({ build: { write: false }, logLevel: 'error' })
const chunks = output.filter((item) => item.type === 'chunk')
const lookup = new Map(chunks.map((chunk) => [chunk.fileName, chunk]))

function graph(road) {
  const seen = new Set()
  function visit(chunk) {
    if (seen.has(chunk)) return
    seen.add(chunk)
    for (const name of [...chunk.imports, ...chunk.dynamicImports]) visit(lookup.get(name))
  }
  for (const chunk of chunks) {
    if (chunk.isEntry && (chunk.name === 'trackday') === road) visit(chunk)
  }
  const modules = [...seen].flatMap((chunk) => Object.keys(chunk.modules))
  assert.ok(modules.length)
  for (const path of modules) assert.doesNotMatch(path, /\/tests\//)
  console.log(road ? 'Track Day' : 'Public', seen.size, 'chunks,', modules.length, 'modules')
  return { modules, chunks: seen }
}

const gp = graph(false)
assert.ok(gp.modules.some((path) => path.endsWith('/src/main.js')))
for (const path of gp.modules) assert.doesNotMatch(path, /\/trackday\//)
for (const chunk of gp.chunks) assert.ok(!/track\s*day/i.test(chunk.code), chunk.fileName)

const road = graph(true)
assert.ok(road.modules.some((path) => path.endsWith('/src/trackday/race.js')))

// Shared GP dependencies include the roster's default bias and the GP race
// step's start and qualifying helpers. Only Track Day starts a game or room.
const shared = new Set([
  'audio/audio-sources',
  'net/driver-name',
  'net/leaderboard',
  'net/leaderboard-week',
  'net/name-rules',
  'race/difficulty',
  'race/qualifying',
  'race/race',
  'race/roster',
  'race/start',
  'scene/daylight',
  'scene/effects',
  'scene/optics',
  'scene/racing-line',
  'sim/contact',
  'sim/damage',
  'sim/guidance',
  'sim/pit-drive',
  'sim/sim',
  'sim/transmission',
  'ui/controls',
  'ui/input-profile',
  'ui/leaderboard-panel',
  'ui/leaderboard-view',
])
for (const path of road.modules) {
  const local = path.match(/.*\/src\/(.+)$/)?.[1]
  if (!local || /^(trackday|circuit|venue)\//.test(local)) continue
  assert.ok(shared.has(local.replace(/\.js$/, '')), local)
}
const keys = new Set([
  'rgp1-name',
  'rgp1-name-probe',
  'rgp1-leaderboard-token',
  'rgp1-board-weekly',
  'rgp1-board-pending',
  'rgp1-board-pending-',
])
const api = new Set()
for (const { code } of road.chunks) {
  for (const key of code.match(/rgp1-[\w-]*/g) || []) assert.ok(keys.has(key), key)
  for (const path of code.match(/\/api\/[\w/-]*/g) || []) api.add(path)
}
assert.deepEqual(api, new Set(['/api/leaderboard', '/api/leaderboard/laps']))
