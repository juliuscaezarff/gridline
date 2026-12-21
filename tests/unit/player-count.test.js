import test from 'node:test'
import assert from 'node:assert/strict'
import { spawn, execFileSync } from 'node:child_process'
import { once } from 'node:events'
import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { randomUUID } from 'node:crypto'

test('private count survives restarts and counts each browser once', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'rgp-'))
  const env = { ...process.env, PORT: '0', PLAYER_DATA_DIR: dir }
  const count = () => Number(execFileSync(process.execPath, ['server/player-count.js'], { env }))
  let child
  async function stop() {
    if (!child || child.exitCode !== null || child.signalCode !== null) return
    const done = once(child, 'exit')
    child.kill()
    await done
  }
  t.after(async () => {
    await stop()
    rmSync(dir, { recursive: true, force: true })
  })
  async function start() {
    child = spawn(process.execPath, ['server.js'], { env })
    const [data] = await once(child.stdout, 'data', { signal: AbortSignal.timeout(5000) })
    return 'http://127.0.0.1:' + /listening on (\d+)/.exec(data)[1]
  }
  let base = await start()
  const id = randomUUID()
  const send = (key = id, site = 'same-origin') =>
    fetch(base + '/api/played', { method: 'POST', headers: { 'X-Player-Id': key, 'Sec-Fetch-Site': site } })
  assert.equal((await fetch(base + '/api/played')).status, 405)
  assert.equal((await send('bad')).status, 400)
  assert.equal((await send(id, 'cross-site')).status, 403)
  assert.equal(count(), 0)
  for (const response of await Promise.all([send(), send(), send(randomUUID())])) {
    assert.equal(response.status, 204)
    assert.equal(await response.text(), '')
  }
  await stop()
  base = await start()
  await send()
  assert.equal(count(), 2)
  await stop()
  env.PLAYER_DATA_DIR = join(dir, 'missing')
  base = await start()
  assert.equal((await send()).status, 503)
  assert.equal(await (await fetch(base + '/health')).text(), 'ok')
})
