// Run after npm run build. Real Track Day UI, link, two-seat lobby, GP
// reporter, HTTP routes, temporary SQLite volume and fresh public page.
// Only the test bundle consumes fixture timing and device samples.
import test from 'node:test'
import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import { chromium } from 'playwright'
import { build } from 'vite'
import { LENGTH } from '../../src/circuit/track.js'
import { race, play, DT } from '../../src/race/race.js'
import { entry } from '../../src/race/roster.js'
import { race as roadRace, play as roadPlay } from '../../src/trackday/race.js'
import { multiplayerServer } from '../support/multiplayer.mjs'

async function client() {
  const { output } = await build({
    configFile: false,
    logLevel: 'error',
    build: { write: false, rolldownOptions: { input: 'src/trackday/main.js' } },
    plugins: [
      {
        name: 'trackday-ranking-fixture',
        enforce: 'pre',
        resolveId(id, importer) {
          if (
            importer?.endsWith('/src/trackday/main.js') &&
            /^\.\/(race|renderer|audio|controls)\.js$/.test(id)
          )
            return resolve('tests/support/trackday-ranking.js')
        },
      },
    ],
  })
  return output.find((item) => item.isEntry).code
}

// Move one human to the line and let GP calculate the actual marker. A
// recovery and an excursion each invalidate a different lap before crossing.
function crossings(player, difficulty, laps, solo = false) {
  const state = race([{ ...entry(player.id), ...player, dnf: false }], solo ? Infinity : laps.length, {
    difficulty,
  })
  const car = state.cars[0]
  const cars = [structuredClone(car)]
  Object.assign(car, { start: 'away', lap: 1 })
  for (const lap of laps) {
    if (lap === 'dnf') {
      cars.push({ ...car, dnf: true })
      continue
    }
    if (typeof lap === 'string') {
      state.tick = Math.round((car.split + 20) / DT)
      Object.assign(car, { s: (car.lap - 1) * LENGTH + 52, d: lap === 'off' ? -14 : 0, v: 40 })
      play(state, lap === 'reset' ? { [car.id]: { reset: true } } : {})
      assert.ok(car.invalid)
      while (car.repair > 0) play(state, {})
    }
    const seconds = typeof lap === 'number' ? lap : 111
    state.tick = Math.round((car.split + seconds) / DT)
    Object.assign(car, { s: car.lap * LENGTH - 0.0001, v: 40, d: 0 })
    play(state, {})
    assert.equal(Math.round(car.last * 1000), seconds * 1000)
    assert.equal(car.validLap?.number === cars.length, typeof lap === 'number')
    cars.push(structuredClone(car))
  }
  return cars
}

const click = (page, action) => page.locator(`[data-do="${action}"]`).click()
const status = (page, text) => page.locator('.lap-ranking').filter({ hasText: text }).waitFor()
const rank = (page) => page.getByRole('button', { name: 'Rank lap' }).click()
const submit = async (page, name) => {
  await page.fill('#rank-name', name)
  await page.getByRole('button', { name: 'Save & rank' }).click()
}
const retry = (page) => page.getByRole('button', { name: 'Try again' }).click()
const lap = (board, ms, input, nickname) => ({
  board,
  ms,
  input,
  nickname,
  gearbox: 'automatic',
  invalid: false,
})

test('Track Day ranks only local clean laps on the normal public GP boards', async (t) => {
  const { base } = await multiplayerServer(t)
  const bundle = await client()
  const browser = await chromium.launch({ channel: process.env.CHANNEL || 'chromium' })
  t.after(() => browser.close())
  const errors = []
  const posts = []
  async function driver({ invite = '', known = false, phone = false } = {}) {
    const page = await browser.newPage({
      viewport: phone ? { width: 390, height: 844 } : { width: 1280, height: 800 },
    })
    page.setDefaultTimeout(5000)
    page.on('pageerror', (e) => errors.push(e.message))
    page.on('request', (req) => {
      const url = new URL(req.url())
      if (url.origin !== base) errors.push('External request')
      if (!url.pathname.startsWith('/api/')) return
      if (req.url() !== base + '/api/leaderboard/laps') return errors.push(url.pathname)
      if (req.headers().referer) errors.push('Lap referrer')
      posts.push({ body: req.postDataJSON(), token: req.headers()['x-leaderboard-token'] })
    })
    await page.route('**/assets/trackday-*.js', (route) =>
      route.fulfill({ contentType: 'text/javascript', body: bundle }),
    )
    await page.addInitScript((known) => {
      if (known) {
        localStorage.setItem('rgp1-name', "O'Neil")
        localStorage.setItem('rgp1-leaderboard-token', 'a'.repeat(32))
      }
      window.draws = []
      const frame = window.requestAnimationFrame
      let time = 0
      window.requestAnimationFrame = (f) => frame(() => f((time += 90)))
      window.WebSocket = class extends WebSocket {
        constructor(url) {
          super(url)
          this.addEventListener('message', ({ data }) => {
            const message = JSON.parse(data)
            if (message.type === 'lobby') window.lobby = message
          })
          window.replay = (messages) => {
            for (const message of messages)
              this.dispatchEvent(new MessageEvent('message', { data: JSON.stringify(message) }))
          }
        }
      }
    }, known)
    await page.goto(base + '/trackday' + invite)
    await page.locator('.lap-ranking').waitFor()
    return page
  }

  const solo = await driver({ invite: '?room=ABCDE', phone: true })
  await solo.fill('#name', 'Secret Plate')
  await status(solo, /public GP driver name/)
  await rank(solo)
  await solo.evaluate(() => localStorage.setItem('rgp1-name', 'Other Tab'))
  await submit(solo, 'New Name')
  await solo
    .getByRole('alert')
    .filter({ hasText: /another tab/ })
    .waitFor()
  assert.equal(await solo.evaluate(() => localStorage.getItem('rgp1-name')), 'Other Tab')
  await solo.evaluate(() => localStorage.removeItem('rgp1-name'))
  await solo.getByRole('button', { name: 'Cancel' }).click()
  const practice = async (laps) => {
    const steps = crossings({ id: 'solo', name: 'Secret Plate', carId: 'venue' }, 'beginner', laps, true).map(
      (car, tick) => ({ phase: 'practice', difficulty: 'beginner', laps: 0, tick, cars: [car], done: false }),
    )
    await solo.evaluate((steps) => {
      window.steps = steps
      window.draws = []
      window.device = 'controller'
    }, steps)
    await click(solo, 'practice')
    await solo.waitForFunction(() => window.steps.length === 0)
    await click(solo, 'menu')
  }
  await practice(['off', 'reset'])
  await status(solo, /Last lap invalid/)
  await click(solo, 'leave')
  assert.doesNotMatch(await solo.innerText('.lap-ranking'), /invalid/i)
  await practice([124.5, 126])
  assert.equal(await solo.evaluate(() => new Set(window.draws).size), 1)
  await status(solo, /2:04.500.*Beginner/)
  await rank(solo)
  assert.equal(await solo.inputValue('#rank-name'), '')
  await submit(solo, '!')
  await solo.getByRole('alert').filter({ hasText: /2–16/ }).waitFor()
  await solo.getByRole('button', { name: 'Cancel' }).click()
  assert.equal(await solo.evaluate(() => localStorage.getItem('rgp1-name')), null)
  assert.deepEqual(posts, [])
  await solo.route('**/api/leaderboard/laps', (route) => route.abort(), { times: 1 })
  await rank(solo)
  await solo.fill('#rank-name', '  Ｓolo   Ace ')
  await solo.press('#rank-name', 'Enter')
  await status(solo, /Leaderboard unavailable/)
  await click(solo, 'leave')
  await solo.reload()
  await status(solo, /waiting to be ranked/)
  assert.equal(await solo.inputValue('#name'), 'Secret Plate')
  assert.equal(posts.length, 1)
  await retry(solo)
  await status(solo, /New personal best.*2:04.500/)
  const soloLap = lap('beginner', 124500, 'controller', 'Solo Ace')
  assert.deepEqual(
    posts.map((p) => p.body),
    [soloLap, soloLap],
  )
  assert.equal(posts[0].token, posts[1].token)
  const opened = solo.context().waitForEvent('page')
  await solo.locator('.lap-ranking a').click()
  const board = await opened
  await board.waitForLoadState()
  assert.equal(board.url(), base + '/leaderboard?board=beginner')
  assert.equal(await board.evaluate(() => document.referrer), '')
  assert.match(await board.innerText('#board'), /Solo Ace/)
  await solo.context().close()

  const host = await driver({ known: true })
  await status(host, /rank publicly as O'Neil/)
  await host.fill('#name', 'Private Host')
  await click(host, 'create')
  const code = await host.textContent('.copy strong')
  const guest = await driver({ invite: '?room=' + code })
  await guest.fill('#name', 'Private Guest')
  await click(guest, 'join')
  await host.locator('.grid .row').nth(1).waitFor()
  const { players } = await host.evaluate(() => window.lobby)
  assert.deepEqual(
    players.map((p) => p.name),
    ['Private Host', 'Private Guest'],
  )

  async function raceBoth(difficulty, first, second) {
    const drivers = [host, guest]
    const seats = [first, second].map((laps, n) => crossings(players[n], difficulty, laps))
    const packets = seats[0].map((_, i) => ({
      type: 'race',
      phase: 'race',
      frame: 3 * i,
      tick: 3 * i,
      host: players[0].id,
      difficulty,
      laps: first.length,
      done: i === first.length,
      cars: seats.map((s) => s[i]).reverse(),
    }))
    const stale = structuredClone(packets[0])
    for (const car of stale.cars) car.validLap = { number: 12, time: 106 }
    packets.splice(2, 0, stale)
    packets.push(packets.at(-1), { ...packets.at(-1), host: players[1].id })
    for (const [n, page] of drivers.entries()) {
      await page.evaluate(
        ({ packets, device }) => {
          window.device = device
          window.replay([window.lobby, ...packets])
        },
        { packets, device: n ? 'touch' : 'keyboard' },
      )
    }
  }

  await raceBoth('intermediate', [114, 118, 'reset'], ['reset', 'off', 115])
  await status(host, /New personal best.*1:54.000/)
  await status(host, /Last lap invalid/)
  await status(guest, /1:55.000.*Intermediate/)
  assert.equal(posts.length, 3)
  await rank(guest)
  await submit(guest, 'Guest Star')
  await status(guest, /New personal best.*1:55.000/)
  assert.equal(posts[2].token, 'a'.repeat(32))
  assert.equal(new Set(posts.map((p) => p.token)).size, 3)
  assert.deepEqual(
    posts.slice(2).map((p) => p.body),
    [lap('intermediate', 114000, 'keyboard', "O'Neil"), lap('intermediate', 115000, 'touch', 'Guest Star')],
  )

  await raceBoth('intermediate', ['off'], ['dnf'])
  for (const page of [host, guest]) await status(page, /No valid lap.*track limits.*Recover/)
  await raceBoth('intermediate', [117], [104.5])
  await status(host, /best this week is still.*1:54.000/)
  await status(guest, /can’t be ranked/)
  assert.equal(posts.length, 5)
  await host.route('**/api/leaderboard/laps', (route) => route.abort(), { times: 1 })
  await raceBoth('hard', [112], ['reset'])
  await status(host, /Leaderboard unavailable/)
  await raceBoth('hard', ['reset'], ['off'])
  await status(host, /No valid lap.*track limits.*Recover/)
  await status(host, /1:52.000.*waiting to be ranked/)
  assert.equal(posts.length, 6)
  await raceBoth('hard', [113], ['off'])
  await status(host, /1:52.000.*waiting to be ranked/)
  await host.evaluate(() => localStorage.removeItem('rgp1-board-pending-hard'))
  await retry(host)
  await status(host, /No pending lap for Hard/)
  assert.equal(posts.length, 6)
  await raceBoth('hard', [113], [108.5])
  await status(host, /New personal best.*1:53.000/)
  await status(guest, /New personal best.*1:48.500/)
  assert.equal(posts.length, 8)
  for (const post of posts.slice(6)) {
    const mine = post.body.nickname === "O'Neil"
    assert.equal(post.token, posts[mine ? 2 : 3].token)
  }

  // A clean second lap arrives on the very packet that retires the
  // driver. The crossing precedes the 180 s cutoff by part of one tick.
  const final = roadRace(players, { difficulty: 'beginner', laps: 3 })
  const [winner, trailing] = final.cars
  final.tick = 645 * 60
  winner.finish = 465.008
  Object.assign(trailing, { lap: 2, split: 495, s: 2 * LENGTH - 0.05, v: 20 })
  roadPlay(final)
  assert.ok(final.done && trailing.dnf && !trailing.finish)
  assert.equal(trailing.validLap.number, 2)
  const ms = Math.round(trailing.validLap.time * 1000)
  assert.ok(ms > 150000 && ms < 150008)
  const packet = { ...final, type: 'race', frame: final.tick + 180, host: winner.id }
  await guest.evaluate((packet) => {
    window.replay([window.lobby, packet, { ...packet, host: window.lobby.you }])
  }, packet)
  await status(guest, /New personal best.*2:30/)
  assert.equal(posts.length, 9)
  assert.deepEqual(posts.at(-1).body, lap('beginner', ms, 'touch', 'Guest Star'))

  const fresh = await browser.newPage()
  for (const [key, expected] of Object.entries({
    beginner: [
      ['Solo Ace', 124500, 'controller'],
      ['Guest Star', ms, 'touch'],
    ],
    intermediate: [
      ["O'Neil", 114000, 'keyboard'],
      ['Guest Star', 115000, 'touch'],
    ],
    hard: [
      ['Guest Star', 108500, 'touch'],
      ["O'Neil", 113000, 'keyboard'],
    ],
  })) {
    for (const period of ['all', 'week']) {
      const query = '?board=' + key + '&period=' + period
      const result = await (await fresh.request.get(base + '/api/leaderboard' + query)).json()
      assert.equal(result.you, null)
      assert.deepEqual(
        result.entries.map((e) => [e.nickname, e.ms, e.input]),
        expected,
      )
      assert.ok(result.entries.every((e) => e.gearbox === 'automatic'))
      await fresh.goto(base + '/leaderboard' + query)
      assert.deepEqual(
        await fresh.locator('#board .lb-name span').allTextContents(),
        expected.map((e) => e[0]),
      )
      assert.doesNotMatch(await fresh.innerText('#board'), /Private|Secret|Track Day|ABCDE/)
    }
  }
  assert.deepEqual(errors, [])
})
