// Loaded only by the traffic browser test's child process. Keep the real
// server's destination fixed. This preload redirects only fake credentials.
import { isMainThread } from 'node:worker_threads'
import { token } from './railway-traffic.js'
if (!isMainThread && process.env.RAILWAY_LOGS_TOKEN === token) {
  if (process.env.TRAFFIC_TEST_NOW) Date.now = () => Number(process.env.TRAFFIC_TEST_NOW)
  const send = globalThis.fetch
  globalThis.fetch = (url, init) => {
    if (url !== 'https://backboard.railway.com/graphql/v2') throw Error('Unexpected destination')
    return send('http://127.0.0.1:' + Number(process.env.FAKE_RAILWAY_PORT) + '/graphql/v2', init)
  }
}
