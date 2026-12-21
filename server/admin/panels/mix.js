import { Worker } from 'node:worker_threads'
import { registerPanel } from '../registry.js'
import { MODES, RACE, VALUES } from '../../gameplay-mix.js'

// Concurrent dashboard refreshes can share a single snapshot. Historical
// aggregation never runs on the thread that advances the race simulation.
const pending = new Map()
function snapshot(file, now) {
  if (!pending.has(file)) {
    const result = new Promise((resolve) => {
      const reader = new Worker(new URL('../../gameplay-mix-reader.js', import.meta.url), {
        workerData: { file, now },
      })
      reader.once('message', resolve)
      reader.once('error', () => resolve(null))
      reader.once('exit', () => resolve(null))
    })
    pending.set(
      file,
      result.catch(() => null).finally(() => pending.delete(file)),
    )
  }
  return pending.get(file)
}

registerPanel({
  id: 'mix',
  title: 'Gameplay mix',
  order: 300,
  refresh: 300,
  data: async ({ stats, file, now }) => ({
    now,
    ...(stats.enabled && file ? await snapshot(file, now) : null),
    modes: MODES,
    values: VALUES,
    race: RACE,
  }),
})
