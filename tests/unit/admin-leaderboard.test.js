import test from 'node:test'
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { ownerOf } from '../../server/leaderboard.js'
import { openStore } from '../../server/leaderboard-store.js'
import { lapTime } from '../../src/ui/leaderboard-view.js'
import { fixture, listing, password, secret, seed, visibility } from '../support/admin-leaderboard.mjs'
import { removeTempAfterTests } from '../support/temp-cleanup.js'

async function harness(t, options) {
  const local = fixture({ cleanup: removeTempAfterTests })
  t.after(() => local.close())
  let base = await local.start(options)
  let cookie
  const get = async (path, init = {}) => {
    const response = await fetch(base + path, {
      redirect: 'manual',
      ...init,
      headers: { ...(cookie && { cookie }), ...init.headers },
    })
    if (options?.enabled !== false) {
      assert.equal(response.headers.get('cache-control'), 'no-store')
      assert.equal(response.headers.get('x-robots-tag'), 'noindex')
    }
    return response
  }
  return {
    ...local,
    get,
    async restart() {
      base = await local.start(options)
    },
    async login() {
      const response = await get('/admin/login', { method: 'POST', body: new URLSearchParams({ password }) })
      assert.equal(response.status, 303)
      cookie = response.headers.get('set-cookie').split(';')[0]
    },
    async list() {
      const response = await get(listing)
      assert.equal(response.status, 200)
      return (await response.json()).data.entries
    },
    async post(value, headers = {}) {
      const response = await get(visibility, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...headers },
        body: typeof value === 'string' ? value : JSON.stringify(value),
      })
      const text = await response.text()
      if (response.status === 204) assert.equal(text, '')
      else if (options?.enabled !== false) assert.deepEqual(Object.keys(JSON.parse(text)), ['error'])
      return response.status
    },
  }
}

test('moderation needs a live session and disappears when admin is disabled', async (t) => {
  for (const enabled of [false, true]) {
    const h = await harness(t, { enabled })
    const rows = seed(h.file)
    const id = rows[0].id
    const denied = async () => {
      for (const path of [listing, '/admin/static/panels/leaderboard.js']) {
        const response = await h.get(path)
        assert.equal(response.status, enabled ? 401 : 404)
        assert.doesNotMatch(await response.text(), /Mira Vale|Night Shift|entries/)
      }
      assert.equal(await h.post({ id, hidden: true }), enabled ? 401 : 404)
    }
    await denied()
    if (!enabled) continue
    await h.login()
    assert.equal((await h.get('/admin/logout', { method: 'POST' })).status, 303)
    await denied()
    await h.login()
    assert.equal((await h.list()).find((e) => e.id === id).hidden, false)
  }
})

test('only an explicit single-entry JSON change can reach the leaderboard store', async (t) => {
  const h = await harness(t)
  const rows = seed(h.file)
  await h.login()
  const before = await h.list()
  assert.deepEqual(
    before,
    rows.map(({ ms, ...row }) => ({ ...row, lap: lapTime(ms) })),
  )
  const id = rows[0].id
  const change = { id, hidden: true }
  for (const method of ['GET', 'HEAD', 'PUT', 'DELETE']) {
    const response = await h.get(visibility, { method })
    assert.equal(response.status, 405)
    assert.equal(response.headers.get('allow'), 'POST')
  }
  assert.equal((await h.get(listing, { method: 'POST' })).status, 405)
  for (const site of ['same-site', 'cross-site'])
    assert.equal(await h.post(change, { 'Sec-Fetch-Site': site }), 403)
  assert.equal(await h.post(change, { Origin: 'https://other.invalid' }), 403)
  assert.equal(await h.post(change, { 'Content-Type': 'text/plain' }), 415)
  assert.equal(await h.post(' '.repeat(1024) + JSON.stringify(change)), 413)
  for (const value of [
    '{',
    null,
    [],
    [change],
    {},
    { id },
    { id, hidden: 'true' },
    { id, hidden: 1 },
    { ...change, board: 'hard' },
    ...[null, 12345678, [id], id + 'a', id + '\n', id.slice(1), '00000000', 'abcdefg/', '<script>'].map(
      (id) => ({ id, hidden: true }),
    ),
  ])
    assert.equal(await h.post(value), 400)
  const unknown = rows.some((row) => row.id === 'zzzzzzzz') ? 'yyyyyyyy' : 'zzzzzzzz'
  assert.equal(await h.post({ ...change, id: unknown }), 404)
  assert.deepEqual(await h.list(), before)
  const shell = await (await h.get('/admin')).text()
  for (const text of [shell, h.logs()]) {
    for (const value of [password, secret, ownerOf(secret).toString('hex'), id, 'Mira Vale', 'Night Shift'])
      assert.ok(!text.includes(value))
  }
})

test('repeating either action is safe, persists across restart and changes only the chosen handle', async (t) => {
  const h = await harness(t)
  seed(h.file)
  await h.login()
  const entries = await h.list()
  const target = entries.find((e) => e.nickname === 'Mira Vale' && e.board === 'intermediate')
  for (const hidden of [true, false]) {
    for (let i = 0; i < 2; i++) {
      assert.equal(await h.post({ id: target.id, hidden }), 204)
      target.hidden = hidden
      assert.deepEqual(await h.list(), entries)
    }
    await h.restart()
    assert.deepEqual(await h.list(), entries)
  }
})

test('a custom admin database cannot read or moderate the process-wide leaderboard', async (t) => {
  const other = fixture()
  t.after(() => other.close())
  seed(other.file)
  const h = await harness(t, { adminFile: other.file })
  const rows = seed(h.file)
  await h.login()
  assert.equal(await h.list(), null)
  assert.equal(await h.post({ id: rows[0].id, hidden: true }), 503)
  const store = openStore(h.file, { readOnly: true })
  t.after(() => store.close())
  assert.deepEqual(store.list(), rows)
})

test('unavailable storage is distinct from an empty list and a locked write is retryable', async (t) => {
  const offline = await harness(t, { storage: false })
  await offline.login()
  assert.equal(await offline.list(), null)
  assert.equal(await offline.post({ id: 'abcdefgh', hidden: false }), 503)
  const h = await harness(t)
  await h.login()
  assert.deepEqual(await h.list(), [])
  const [{ id }] = seed(h.file)
  const db = new DatabaseSync(h.file)
  t.after(() => db.close())
  db.exec('BEGIN IMMEDIATE')
  assert.equal(await h.post({ id, hidden: true }), 503)
  db.exec('ROLLBACK')
  assert.equal((await h.list())[0].hidden, false)
  assert.equal(await h.post({ id, hidden: true }), 204)
  assert.equal((await h.list())[0].hidden, true)
})
