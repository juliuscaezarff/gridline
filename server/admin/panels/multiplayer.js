import { Worker } from 'node:worker_threads'
import { registerPanel } from '../registry.js'

// Share a read between simultaneous refreshes. An unavailable database or
// failed reader affects this panel alone.
const pending = new Map()
function snapshot(file, now) {
  if (!pending.has(file)) {
    const result = new Promise((resolve) => {
      const reader = new Worker(new URL('../../multiplayer-reader.js', import.meta.url), {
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
  id: 'multiplayer',
  title: 'Multiplayer',
  order: 250,
  refresh: 300,
  data: ({ stats, file, now }) => (stats.enabled && file ? snapshot(file, now) : null),
})
