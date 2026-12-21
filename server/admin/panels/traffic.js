import { Worker } from 'node:worker_threads'
import { registerPanel } from '../registry.js'
import { createTraffic, TOKEN_VARIABLE } from '../traffic/index.js'
import { messages } from '../traffic/railway.js'

let worker
let sequence = 0
const pending = new Map()
const setup = createTraffic()
const unavailable = {
  status: 'error',
  lastGood: null,
  error: { code: 'unavailable', message: messages.unavailable },
}

function start() {
  if (worker || !process.env[TOKEN_VARIABLE]) return
  try {
    const current = new Worker(new URL('../traffic/worker.js', import.meta.url))
    current.on('message', ({ id, data }) => pending.get(id)?.(data))
    const stop = () => {
      if (current !== worker) return
      worker = null
      for (const finish of pending.values()) finish(unavailable)
    }
    current.on('error', stop)
    current.on('exit', stop)
    current.unref()
    worker = current
  } catch {
    worker = null
  }
}

function data({ timeZone }) {
  if (!process.env[TOKEN_VARIABLE]) return setup.snapshot({ timeZone })
  start()
  if (!worker) return unavailable
  return new Promise((resolve) => {
    const id = ++sequence
    const timeout = setTimeout(() => pending.get(id)?.(unavailable), 40000)
    pending.set(id, (result) => {
      clearTimeout(timeout)
      pending.delete(id)
      resolve(result)
    })
    worker.postMessage({ id, timeZone })
  })
}

registerPanel({ id: 'traffic', title: 'Traffic and health', order: 400, refresh: 300, data })
// Resume the slow history catch-up after a redeploy, even before the next visit.
start()
