import { spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { WebSocket } from 'ws'

// Both the reconnect test and the dashboard oracle use the actual /race
// protocol, a disposable stats volume and an OS-assigned port.
export async function multiplayerServer(
  t,
  { cleanup = (dir) => rmSync(dir, { recursive: true, force: true }) } = {},
) {
  const dir = mkdtempSync(join(tmpdir(), 'rgp-multiplayer-'))
  const env = { ...process.env, PORT: '0', PLAYER_DATA_DIR: dir, ADMIN_PASSWORD: randomUUID() }
  // The signed-in dashboard also loads Traffic. Keep it offline in tests.
  delete env.RAILWAY_LOGS_TOKEN
  const server = spawn(process.execPath, ['server.js'], { env, stdio: ['ignore', 'pipe', 'inherit'] })
  const sockets = []
  t.after(async () => {
    for (const ws of sockets) ws.terminate()
    if (server.exitCode === null && server.signalCode === null) {
      const exit = once(server, 'exit')
      server.kill()
      await exit
    }
    cleanup(dir)
  })
  const [data] = await once(server.stdout, 'data', { signal: AbortSignal.timeout(5000) })
  const addr = '127.0.0.1:' + /listening on (\d+)/.exec(data)[1]
  async function connect() {
    const ws = new WebSocket('ws://' + addr + '/race', { perMessageDeflate: false })
    sockets.push(ws)
    const queue = []
    ws.on('message', (raw) => queue.push(raw))
    await once(ws, 'open', { signal: AbortSignal.timeout(3000) })
    return {
      send: (type, fields) => ws.send(JSON.stringify({ type, ...fields })),
      async next(type, accept = () => true) {
        for (;;) {
          if (!queue.length) await once(ws, 'message', { signal: AbortSignal.timeout(3000) })
          const msg = JSON.parse(queue.shift())
          if (msg.type === type && accept(msg)) return msg
          if (msg.type === 'error') throw Error(msg.message)
        }
      },
      async close(drop = false) {
        const closed = once(ws, 'close')
        if (drop) ws.terminate()
        else ws.close(1000)
        await closed
      },
    }
  }
  return { connect, env, base: 'http://' + addr, file: join(dir, 'players.sqlite') }
}
