import test from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { WebSocket } from 'ws'

test('room validates its circuit and sends it in lobby and race snapshots', async (t) => {
  const env = { ...process.env, PORT: '0' }
  delete env.PLAYER_DATA_DIR
  delete env.RAILWAY_VOLUME_MOUNT_PATH
  const server = spawn(process.execPath, ['server.js'], { env, stdio: ['ignore', 'pipe', 'inherit'] })
  t.after(async () => {
    if (server.exitCode === null && server.signalCode === null) {
      const closed = once(server, 'exit')
      server.kill()
      await closed
    }
  })
  const [line] = await once(server.stdout, 'data', { signal: AbortSignal.timeout(5000) })
  const port = /listening on (\d+)/.exec(line.toString())[1]
  const socket = new WebSocket(`ws://127.0.0.1:${port}/race`)
  t.after(() => socket.terminate())
  await once(socket, 'open', { signal: AbortSignal.timeout(3000) })
  const send = async (message) => {
    const response = once(socket, 'message', { signal: AbortSignal.timeout(3000) })
    socket.send(JSON.stringify(message))
    return JSON.parse((await response)[0])
  }
  assert.equal((await send({ type: 'create', circuitId: 'unavailable' })).type, 'error')
  const lobby = await send({ type: 'create', circuitId: 'sepang' })
  assert.equal(lobby.circuitId, 'sepang')
  assert.equal((await send({ type: 'settings', circuitId: 'unavailable' })).type, 'error')
  const snapshot = await send({ type: 'start' })
  assert.equal(snapshot.type, 'race')
  assert.equal(snapshot.circuitId, lobby.circuitId)
})
