import test from 'node:test'
import assert from 'node:assert/strict'
import { trackPresence, BEAT } from '../../src/net/presence.js'

// A browser with only the globals the module may touch. Anything else, such
// as storage, cookies or the URL, throws.
function strict(target, name) {
  return new Proxy(target, {
    get(object, key) {
      if (typeof key === 'symbol' || key in object) return object[key]
      throw Error(`presence touched ${name}.${key}`)
    },
  })
}
function browser() {
  const sent = []
  const listeners = {}
  const page = {}
  const tab = { visible: 'visible', time: 0, tick: null }
  const document = strict(
    {
      get visibilityState() {
        return tab.visible
      },
      addEventListener: (type, fn) => (listeners[type] = fn),
    },
    'document',
  )
  const env = strict(
    {
      document,
      crypto: globalThis.crypto,
      performance: { now: () => tab.time },
      fetch(url, init) {
        sent.push({ url, ...init })
        return Promise.resolve()
      },
      setInterval(fn, ms) {
        assert.ok(ms <= 5000, 'checks often enough to notice a race start')
        tab.tick = fn
      },
      addEventListener: (type, fn) => (page[type] = fn),
    },
    'window',
  )
  return {
    env,
    sent,
    tab,
    beats: () => sent.map((r) => r.headers['X-Here']),
    advance(ms) {
      tab.time += ms
      tab.tick()
    },
    hide() {
      tab.visible = 'hidden'
      listeners.visibilitychange()
    },
    show() {
      tab.visible = 'visible'
      listeners.visibilitychange()
    },
    leave: () => page.pagehide(),
  }
}

test('a tab beats only while a race is on screen, and says when it leaves', () => {
  const b = browser()
  let shows = null
  trackPresence(() => shows, b.env)
  b.advance(60000)
  assert.deepEqual(b.sent, [], 'menus send nothing')

  shows = 'solo'
  b.advance(3000)
  assert.deepEqual(b.beats(), ['solo'], 'a race start beats at the next check')
  b.advance(BEAT - 3000)
  assert.deepEqual(b.beats(), ['solo'])
  b.advance(3000)
  assert.deepEqual(b.beats(), ['solo', 'solo'], 'then about every 30 seconds')

  b.hide()
  assert.deepEqual(b.beats().slice(2), ['gone'], 'a hidden tab says gone at once')
  b.advance(120000)
  assert.equal(b.sent.length, 3, 'and stays quiet while hidden')
  b.show()
  assert.deepEqual(b.beats().slice(3), ['solo'])

  shows = 'online'
  b.advance(3000)
  shows = null
  b.advance(3000)
  b.advance(60000)
  assert.deepEqual(b.beats().slice(4), ['online', 'gone'], 'the results screen and menus are not a race')

  shows = 'solo'
  b.advance(3000)
  b.leave()
  assert.deepEqual(b.beats().slice(6), ['solo', 'gone'], 'closing the page says gone')
})

test('a beat carries a random tab value and nothing else', () => {
  const b = browser()
  trackPresence(() => 'solo', b.env)
  b.advance(BEAT)
  b.advance(BEAT)
  const tabs = new Set(b.sent.map((r) => r.headers['X-Tab']))
  assert.equal(tabs.size, 1, 'repeat beats within the window use the same value')
  const [tab] = tabs
  assert.match(tab, /^[0-9a-f]{32}$/)
  for (const request of b.sent) {
    assert.deepEqual(request, {
      url: '/api/here',
      method: 'POST',
      headers: { 'X-Tab': tab, 'X-Here': 'solo' },
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
      mode: 'same-origin',
      cache: 'no-store',
      keepalive: true,
    })
  }
  const reload = browser()
  trackPresence(() => 'solo', reload.env)
  assert.notEqual(reload.sent[0].headers['X-Tab'], tab, 'a new page load gets a new value')
})

test('a long race rotates its value and a hidden tab forgets it', async () => {
  const b = browser()
  trackPresence(() => 'online', b.env)
  const first = b.sent[0].headers['X-Tab']
  b.advance(3 * BEAT)
  await new Promise((resolve) => setImmediate(resolve))
  assert.deepEqual(b.beats(), ['online', 'gone', 'online'])
  assert.equal(b.sent[1].headers['X-Tab'], first)
  const second = b.sent[2].headers['X-Tab']
  assert.notEqual(second, first)
  b.hide()
  b.show()
  assert.notEqual(b.sent.at(-1).headers['X-Tab'], second)
})

test('a stalled departure cannot silence the next heartbeat or restart a hidden tab', async () => {
  const b = browser()
  let settle
  const pending = new Promise((resolve) => (settle = resolve))
  const send = b.env.fetch
  b.env.fetch = (url, init) => {
    const sent = send(url, init)
    return init.headers['X-Here'] === 'gone' ? pending : sent
  }
  trackPresence(() => 'solo', b.env)
  b.advance(3 * BEAT)
  assert.deepEqual(b.beats(), ['solo', 'gone'])
  b.advance(BEAT)
  assert.deepEqual(b.beats(), ['solo', 'gone', 'solo'])
  assert.notEqual(b.sent[2].headers['X-Tab'], b.sent[0].headers['X-Tab'])
  b.advance(BEAT)
  b.hide()
  settle()
  await new Promise((resolve) => setImmediate(resolve))
  assert.deepEqual(b.beats(), ['solo', 'gone', 'solo', 'solo', 'gone'])
})

test('presence never breaks the game', () => {
  const b = browser()
  trackPresence(() => {
    throw Error('state not ready')
  }, b.env)
  b.advance(BEAT)
  assert.deepEqual(b.sent, [])
  const failing = browser()
  const env = new Proxy(failing.env, {
    get: (o, k) =>
      k === 'fetch'
        ? () => {
            throw TypeError('Failed to fetch')
          }
        : o[k],
  })
  assert.doesNotThrow(() => trackPresence(() => 'solo', env))
  assert.doesNotThrow(() => failing.advance(BEAT))
  const rejected = browser()
  const offline = new Proxy(rejected.env, {
    get: (o, k) => (k === 'fetch' ? () => Promise.reject(TypeError('offline')) : o[k]),
  })
  assert.doesNotThrow(() => trackPresence(() => 'solo', offline))
  assert.doesNotThrow(() => trackPresence(() => 'solo', {}), 'a browser without the APIs')
})
