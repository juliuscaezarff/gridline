import test from 'node:test'
import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import { once } from 'node:events'
import { existsSync, mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { WebSocket } from 'ws'

function harness(t) {
  const dir = mkdtempSync(join(tmpdir(), 'rgp-races-'))
  const env = { ...process.env, PORT: '0', PLAYER_DATA_DIR: dir }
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
  return {
    env,
    stop,
    async start() {
      child = spawn(process.execPath, ['server.js'], { env, stdio: ['ignore', 'pipe', 'inherit'] })
      const [data] = await once(child.stdout, 'data', { signal: AbortSignal.timeout(5000) })
      return '127.0.0.1:' + /listening on (\d+)/.exec(data)[1]
    },
    report(...args) {
      const run = spawnSync(process.execPath, ['server/race-count.js', ...args], { env, encoding: 'utf8' })
      return { ok: run.status === 0, out: run.stdout, err: run.stderr }
    },
  }
}

const races = (out) => Number(/^Races: (\d+)$/m.exec(out)?.[1])

function raced(addr, kind, { method = 'POST', site = 'same-origin' } = {}) {
  const headers = { 'Sec-Fetch-Site': site }
  if (kind !== undefined) headers['X-Race'] = kind
  return fetch('http://' + addr + '/api/raced', { method, headers })
}

async function driver(t, addr) {
  const ws = new WebSocket('ws://' + addr + '/race')
  const queue = []
  ws.on('message', (raw) => queue.push(JSON.parse(raw)))
  t.after(() => ws.terminate())
  await once(ws, 'open', { signal: AbortSignal.timeout(1500) })
  return {
    send: (type, fields = {}) => ws.send(JSON.stringify({ type, ...fields })),
    async next(type) {
      for (;;) {
        if (!queue.length) await once(ws, 'message', { signal: AbortSignal.timeout(1500) })
        const msg = queue.shift()
        if (msg.type === type) return msg
      }
    },
  }
}

test('browser reports count solo, practice and finishes apart and survive restarts', async (t) => {
  const h = harness(t)
  let addr = await h.start()
  assert.equal((await raced(addr, 'solo', { method: 'GET' })).status, 405)
  assert.equal((await raced(addr, 'solo', { site: 'cross-site' })).status, 403)
  for (const bad of [undefined, '', 'online', 'online-finish', 'solo, solo', 'SOLO', 'race'])
    assert.equal((await raced(addr, bad)).status, 400, String(bad))
  const since = (out) => / since (\S+ \S+) UTC/.exec(out)[1]
  const first = h.report().out
  assert.equal(races(first), 0)
  for (const kind of ['solo', 'solo', 'practice', 'solo-finish']) {
    const response = await raced(addr, kind)
    assert.equal(response.status, 204)
    assert.equal(await response.text(), '')
  }
  await new Promise((resolve) => setTimeout(resolve, 1100))
  await h.stop()
  addr = await h.start()
  await raced(addr, 'solo')
  const { out } = h.report()
  assert.equal(races(out), 3, out)
  assert.equal(since(out), since(first), 'counting keeps its first start time')
  assert.match(out, /^ {2}3 since \S+ \S+ UTC \(counted: 3 solo, 0 multiplayer\)$/m)
  assert.match(out, /^Finished since then: 1 \(1 solo, 0 multiplayer\)$/m)
  assert.match(out, /^Practice sessions since then: 1$/m)
})

test('an online race counts once on the server, however many drive it', { timeout: 10000 }, async (t) => {
  const h = harness(t)
  const addr = await h.start()
  const host = await driver(t, addr)
  const guest = await driver(t, addr)
  host.send('create', {})
  const { code } = await host.next('lobby')
  guest.send('join', { code })
  await guest.next('lobby')
  host.send('start')
  await host.next('race')
  await guest.next('race')
  const { out } = h.report()
  assert.equal(races(out), 1, out)
  assert.match(out, /\(counted: 0 solo, 1 multiplayer\)/)
  assert.match(out, /^Finished since then: 0 \(0 solo, 0 multiplayer\)$/m)
})

test('earlier driving reports are stored once and end when race counting starts', async (t) => {
  const h = harness(t)
  assert.equal(h.report('--baseline', '5').ok, false)
  assert.equal(existsSync(join(h.env.PLAYER_DATA_DIR, 'players.sqlite')), false)
  const before = Math.floor(Date.now() / 1000) * 1000
  const addr = await h.start()
  const after = Date.now()
  for (const bad of ['-1', '1.5', 'many', '', '10000000', '99999999999999999999999'])
    assert.equal(h.report('--baseline', bad).ok, false, bad)
  await raced(addr, 'solo')
  const stored = h.report('--baseline', '120')
  assert.ok(stored.ok, stored.err)
  assert.equal(races(stored.out), 1)
  const refused = h.report('--baseline', '7')
  assert.equal(refused.ok, false)
  assert.match(refused.err, /already recorded: 120/)
  const { out } = h.report()
  assert.equal(out, stored.out)
  assert.equal(races(out), 1)
  const [, cutoff] =
    /^Driving reports before (\S+ \S+) UTC: 120 \(HTTP logs, POST \/api\/played 204\)$/m.exec(out)
  const since = /^ {2}1 since (\S+ \S+) UTC/m.exec(out)[1]
  assert.equal(cutoff, since)
  const at = Date.parse(cutoff.replace(' ', 'T') + 'Z')
  assert.ok(at >= before && at <= after, cutoff)
})

test('zero recorded starts stay zero with missing, zero or positive earlier reports', async (t) => {
  for (const baseline of ['0', '35']) {
    const h = harness(t)
    const addr = await h.start()
    await raced(addr, 'practice')
    const missing = h.report().out
    assert.equal(races(missing), 0)
    assert.match(missing, /^Earlier race starts, finishes and practice counts are unknown\.$/m)
    assert.doesNotMatch(missing, /Driving reports before/)
    const stored = h.report('--baseline', baseline)
    assert.ok(stored.ok, stored.err)
    assert.equal(races(stored.out), 0)
    assert.match(stored.out, /^Practice sessions since then: 1$/m)
    assert.match(stored.out, new RegExp(`^Driving reports before .* UTC: ${baseline} `, 'm'))
    assert.equal(h.report('--baseline', '1').ok, false)
    await h.stop()
    assert.equal(h.report().out, stored.out)
  }
})

test('a missing data directory never stops a race', { timeout: 10000 }, async (t) => {
  const h = harness(t)
  h.env.PLAYER_DATA_DIR = join(h.env.PLAYER_DATA_DIR, 'missing')
  const addr = await h.start()
  const report = h.report()
  assert.equal(report.ok, false)
  assert.equal(report.out, '')
  assert.match(report.err, /unavailable/)
  assert.equal((await raced(addr, 'solo')).status, 503)
  const host = await driver(t, addr)
  host.send('create', {})
  await host.next('lobby')
  host.send('start')
  assert.ok((await host.next('race')).cars.length > 1)
  assert.equal(await (await fetch('http://' + addr + '/health')).text(), 'ok')
})
