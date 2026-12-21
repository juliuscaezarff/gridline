// Run a real-time lap with two WebSocket drivers, then check every breakdown
// through the signed-in dashboard. No clock overrides or direct stats writes.
import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { chromium } from 'playwright'
import { botInput } from '../../src/sim/sim.js'
import { multiplayerServer } from '../support/multiplayer.mjs'

const shots = 'test-results/multiplayer'
const expected = {
  created: 2,
  started: 1,
  abandoned: 1,
  rematch: 1,
  finished: 1,
  'join.invite': 1,
  'join.code': 0,
  'join.unknown': 0,
  'fail.missing': 1,
  'fail.full': 0,
  'fail.started': 1,
  'fail.other': 0,
  'wait.under1': 1,
  'wait.1-5': 0,
  'wait.5-15': 0,
  'wait.15plus': 0,
  'humans.1': 0,
  'humans.2': 2,
  'humans.3-4': 0,
  'humans.5plus': 0,
  ai: 1,
  'human-only': 1,
  drop: 1,
  resume: 1,
  expired: 0,
}

function drive(socket, car, state) {
  if (car.finish) return
  if (car.start !== 'away') return socket.send('input', { clutch: state.tick < 0, gas: 1 })
  const traffic = state.cars.filter((c) => c !== car && !c.finish)
  const input = botInput(car, traffic, 0.05)
  const safe = botInput({ ...car, v: car.v * (car.i ? 1.18 : 1.1) }, traffic, 0.08)
  socket.send('input', {
    steer: input.steer,
    gas: Math.min(input.gas, safe.gas),
    brake: Math.max(input.brake, safe.brake),
  })
}

async function scenario(connect) {
  const idle = await connect()
  idle.send('create')
  await idle.next('lobby')
  await idle.close()

  const visitor = await connect()
  visitor.send('join', { code: '00000' })
  assert.match((await visitor.next('error')).message, /not found/)
  const host = await connect()
  host.send('create', { name: 'Pilot Red' })
  const { code } = await host.next('lobby')
  let guest = await connect()
  guest.send('join', { code, via: 'invite', reconnect: true, name: 'Pilot Blue' })
  const { returnKey, you, players } = await guest.next('lobby')
  assert.deepEqual(
    players.map((p) => p.name),
    ['Pilot Red', 'Pilot Blue'],
  )
  host.send('settings', { fill: false, difficulty: 'hard' })
  host.send('start')
  let state = await host.next('race')
  assert.equal(state.cars.length, 2)
  visitor.send('join', { code })
  assert.match((await visitor.next('error')).message, /has started/)

  let resumed = false
  while (!state.done) {
    if (!resumed && state.cars[1].v > 10) {
      await guest.close(true)
      await host.next('race', (s) => s.cars[1].bot)
      guest = await connect()
      guest.send('resume', { code, returnKey })
      state = await host.next('race', (s) => !s.cars[1].bot)
      assert.equal(state.cars[1].id, you)
      resumed = true
    }
    drive(host, state.cars[0], state)
    drive(guest, state.cars[1], state)
    state = await host.next('race')
  }
  assert.ok(resumed && state.cars.every((c) => c.finish))
  console.log('Both drivers finished after a moving drop and resume')
  host.send('again')
  await host.next('lobby')
  host.send('settings', { fill: true })
  host.send('start')
  assert.equal((await host.next('race')).cars.filter((c) => c.bot).length, 6)
  return [code, returnKey, you, 'Pilot Red', 'Pilot Blue']
}

test(
  'Multiplayer counts actual rooms, joins, recovery, classification and rematch',
  { timeout: 300000 },
  async (t) => {
    // Keep this five-minute scenario on one local date. Kolkata crosses
    // midnight at 18:30 UTC, so use UTC for runs starting in that hour.
    const timezoneId = new Date().getUTCHours() === 18 ? 'UTC' : 'Asia/Kolkata'
    const { connect, env, base } = await multiplayerServer(t)
    assert.equal(env.RAILWAY_LOGS_TOKEN, undefined)
    const secrets = await scenario(connect)
    const report = execFileSync('npm', ['run', '--silent', 'race-count'], { env, encoding: 'utf8' })
    assert.match(report, /counted: 0 solo, 2 multiplayer/)
    assert.match(report, /Finished since then: 1 \(0 solo, 1 multiplayer\)/)
    const path = '/admin/api/panels/multiplayer'
    assert.equal((await fetch(base + path)).status, 401)
    const browser = await chromium.launch({ channel: process.env.CHANNEL || 'chrome' })
    t.after(() => browser.close())
    for (const width of [390, 1280]) {
      const phone = width === 390
      const page = await browser.newPage({
        viewport: { width, height: 900 },
        isMobile: phone,
        hasTouch: phone,
        timezoneId,
        locale: 'en-GB',
      })
      page.setDefaultTimeout(10000)
      await page.goto(base + '/admin')
      await page.fill('#password', env.ADMIN_PASSWORD)
      await page.click('button[type=submit]')
      const panel = page.locator('#panel-multiplayer[data-state=ready]')
      await panel.waitFor()
      const { data } = await (await page.request.get(base + path)).json()
      for (const secret of secrets) assert.ok(!JSON.stringify(data).includes(secret))
      assert.deepEqual(
        data.totals,
        Object.fromEntries(
          Object.entries(expected)
            .filter(([, n]) => n)
            .map(([k, n]) => ['multi.' + k, n]),
        ),
      )
      assert.match(await panel.locator('.note').innerText(), /Tracking since/)
      assert.match(
        await panel.locator('.note').innerText(),
        /All-time totals start then. Earlier days are untracked/,
      )
      const start = new Date(data.since + (timezoneId === 'UTC' ? 0 : 330 * 60000))
      assert.equal(
        (await panel.locator('.note').innerText()).includes('The first day is partial.'),
        start.getTime() % 86400000 !== 0,
      )
      assert.equal(
        await panel.locator('[data-stat="online-today"] dt').textContent(),
        'Multiplayer races today',
      )
      assert.deepEqual(await panel.locator('.tile .value').allTextContents(), ['2', '2', '33.3%', '50%'])
      for (const [range, scheme] of [
        [7, 'light'],
        [30, 'dark'],
      ]) {
        await page.emulateMedia({ colorScheme: scheme })
        await panel.getByRole('button', { name: range + ' days' }).click()
        const seen = {}
        for (const group of ['Rooms', 'Joins', 'Grid', 'Reliability']) {
          await panel.getByRole('button', { name: group, exact: true }).click()
          await panel.locator('.chart-card:last-child .hit').last().waitFor()
          const charts = await panel.locator('.chart-card').evaluateAll((cards) =>
            cards.map((card) => ({
              rows: Array.from(card.querySelectorAll('[data-metric]'), (r) => [
                r.dataset.metric,
                ...Array.from(r.querySelectorAll('td'), (d) => Number(d.textContent)),
              ]),
              bars: Array.from(card.querySelectorAll('.hit'), (hit) => hit.dataset.total),
              today: Array.from(card.querySelectorAll('.table-view tbody tr:first-child td'), (d) =>
                Number(d.textContent),
              ),
            })),
          )
          for (const { rows, bars, today } of charts) {
            const values = rows.map(([metric, count, total]) => {
              assert.equal(count, expected[metric], metric)
              assert.equal(total, expected[metric], metric)
              return (seen[metric] = total)
            })
            const sum = values.reduce((n, x) => n + x, 0)
            assert.deepEqual(bars, [...Array(range - 1).fill('untracked'), String(sum)])
            assert.deepEqual(today, values.length === 1 ? values : [...values, sum])
          }
          assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
          await page.evaluate(() => window.scrollTo(0, 0))
          const clip = await panel.boundingBox()
          await page.screenshot({ path: `${shots}/${width}-${scheme}-${group}.png`, fullPage: true, clip })
        }
        assert.deepEqual(seen, expected)
      }
      await page.close()
    }
    console.log('Both themes and ranges match all 25 counters at 390 and 1280 px. Screenshots in ' + shots)
  },
)

test('the game sends invite for the linked room and code for an edited field, preserving the driver name', async (t) => {
  const { connect, base } = await multiplayerServer(t)
  const host = await connect()
  host.send('create')
  const { code } = await host.next('lobby')
  const browser = await chromium.launch({
    channel: process.env.CHANNEL || 'chrome',
    args: ['--enable-unsafe-swiftshader'],
  })
  t.after(() => browser.close())
  const page = await browser.newPage({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
    reducedMotion: 'reduce',
  })
  const joins = []
  page.on('websocket', (ws) =>
    ws.on('framesent', ({ payload }) => {
      const packet = JSON.parse(payload)
      if (packet.type === 'join') joins.push([packet.via, packet.name])
    }),
  )
  await page.goto(base + '/?room=' + code.toLowerCase())
  // Wait for the first 3D frame before tapping on software-rendered Chromium.
  await page.locator('#cover').waitFor({ state: 'detached', timeout: 90000 })
  await page.tap('[data-a="join"]')
  await page.fill('#name-input', 'Pilot Blue')
  await page.click('.name-prompt [value="save"]')
  await page.locator('.roster').waitFor()
  await page.goto(base + '/?room=00000')
  await page.locator('#cover').waitFor({ state: 'detached', timeout: 90000 })
  await page.fill('#code', code)
  await page.tap('[data-a="join"]')
  await page.locator('.roster').waitFor()
  assert.deepEqual(joins, [
    ['invite', 'Pilot Blue'],
    ['code', 'Pilot Blue'],
  ])
})
