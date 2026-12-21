// Parsing log pages, hashing addresses, sorting durations and writing history
// all run off the race loop. Only aggregate snapshots go back to the server.
import { parentPort } from 'node:worker_threads'
import { dataFile } from '../../stats.js'
import { createTraffic, TOKEN_VARIABLE } from './index.js'
import { openHistory } from './history.js'

const service = createTraffic({
  projectOnly: true,
  token: process.env[TOKEN_VARIABLE],
  history: openHistory(dataFile),
})
service.startTimer()
parentPort.on('message', async ({ id, timeZone }) => {
  const data = await service.snapshot({ timeZone })
  parentPort.postMessage({ id, data })
})
