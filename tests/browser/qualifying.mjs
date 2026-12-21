// Use the built game, real keyboard/touch controls and standard gamepad API.
// Observe inputs and interrupt the host on the new grid. A third guest
// drives a clean lap using the same steering and pedal messages.
import { namedDriver, returningDriver } from '../support/returning-driver.mjs'
import { chromium } from 'playwright'
import { WebSocket } from 'ws'
import { once } from 'node:events'
import assert from 'node:assert/strict'
import { botInput } from '../../src/sim/sim.js'

const base = process.env.URL || 'http://localhost:5173'
const browser = await chromium.launch({
  channel: process.env.CHANNEL || 'chrome',
  args: [
    '--enable-unsafe-swiftshader',
    '--ignore-gpu-blocklist',
    '--disable-background-timer-throttling',
    '--disable-backgrounding-occluded-windows',
    '--disable-renderer-backgrounding',
  ],
})
const errors = []
const inputs = new WeakMap()
const button = (page, name) => page.locator(`[data-a="${name}"]`).first()
const click = (page, name) => button(page, name).click()
const visible = (page, selector, text, timeout = 30000) =>
  page.locator(selector).filter({ hasText: text }).waitFor({ timeout })
const shot = (page, name) =>
  page.screenshot({ path: 'test-results/qualifying/' + name + '.jpg', quality: 90 })

async function pageFor(mobile = false, code = '') {
  const page = await browser.newPage({
    viewport: mobile ? { width: 390, height: 844 } : { width: 1200, height: 720 },
    isMobile: mobile,
    hasTouch: mobile,
  })
  page.setDefaultTimeout(30000)
  page.on('pageerror', (e) => errors.push(e.message))
  const sent = []
  inputs.set(page, sent)
  page.on('websocket', (socket) => {
    if (new URL(socket.url()).pathname !== '/race') return
    socket.on('framesent', ({ payload }) => {
      const m = JSON.parse(payload)
      if (m.type === 'input') sent.push(m)
    })
  })
  await page.addInitScript(() => {
    const Native = WebSocket
    window.WebSocket = class extends Native {
      constructor(...args) {
        super(...args)
        if (new URL(this.url).pathname !== '/race') return
        window.connection = this
        this.addEventListener('message', (event) => {
          const m = JSON.parse(event.data)
          if (m.type === 'lobby') window.seat = m.you
          if (m.type !== 'race') return
          if (m.phase === 'qualifying' && m.tick === 180) window.crossing = m
          if (m.phase === 'qualifying' && m.tick === 183) window.driving = m
          if (m.phase === 'lineup' && !window.lineup) window.lineup = m
          if (m.phase === 'race' && m.tick >= 60 && !window.launched) window.launched = m
          window.latest = m
        })
      }
    }
  })
  if (code) await namedDriver(page, 'Rocket')
  else await returningDriver(page)
  await page.goto(base + (code ? '/?room=' + code : ''))
  await page.locator('#sheet').waitFor()
  await page.evaluate(() => document.fonts.ready)
  return page
}

// Record what reaches the HUD, independently of Playwright round trips.
// This includes the first cockpit draw on a cold visit and the exact
// authoritative packet available when each client first sees GO.
async function observeRoll(page) {
  await page.evaluate(() => {
    const beats = (window.beats = [])
    const watch = new MutationObserver(() => {
      const el = document.querySelector('.flying-countdown b')
      if (!el || el.textContent === beats.at(-1)?.signal) return
      const { left, right, top, bottom } = el.parentElement.getBoundingClientRect()
      const overlaps = [
        '#mirror',
        '#board',
        '#routecue',
        '.race-tools',
        '#telemetry',
        '#touch button',
        '#paddles button',
        '#toast',
      ].filter((selector) =>
        [...document.querySelectorAll(selector)].some((element) => {
          const r = element.getBoundingClientRect()
          return r.width && r.height && r.left < right && left < r.right && r.top < bottom && top < r.bottom
        }),
      )
      beats.push({
        signal: el.textContent,
        at: Math.round(performance.now()),
        tick: window.latest?.phase === 'qualifying' ? window.latest.tick : undefined,
        speed: document.querySelector('#speed').textContent,
        session: document.querySelector('#board .position span').textContent,
        timer: document.querySelector('#timer').textContent,
        clear: el.checkVisibility() && bottom < innerHeight * 0.4 && !overlaps.length,
        overlaps,
      })
      if (el.textContent === 'GO') watch.disconnect()
    })
    watch.observe(document.querySelector('#app'), { childList: true, subtree: true })
  })
}

async function checkRoll(page, label) {
  const beats = await page.evaluate(() => window.beats)
  console.log(label, beats)
  assert.deepEqual(
    beats.map((beat) => beat.signal),
    ['3', '2', '1', 'GO'],
  )
  for (const beat of beats) {
    assert.ok(beat.clear, JSON.stringify(beat))
    assert.equal(beat.session, '3:00')
    if (beat.signal === 'GO') {
      if (beat.tick !== undefined) assert.ok(beat.tick >= 180)
      assert.match(beat.timer, /^0:00\.\d{3}$/)
    } else {
      assert.equal(beat.speed, '216')
      assert.equal(beat.timer, '0:00.000')
      if (beat.tick !== undefined) assert.ok(beat.tick < 180)
    }
  }
}

async function startManual(page) {
  await click(page, 'garage')
  await click(page, 'transmission-manual')
  await click(page, 'save')
  await click(page, 'single')
  await click(page, 'qualifying-one')
  await observeRoll(page)
  await click(page, 'go')
  await visible(page, '.flying-countdown b', /^3$/)
}

async function coldStart(page) {
  await startManual(page)
  await page.keyboard.down('w')
  await page.keyboard.press('e')
  await page.keyboard.press('r')
  for (const beat of ['3', '2', '1', 'GO']) {
    await page.waitForFunction((b) => document.querySelector('.flying-countdown b')?.textContent === b, beat)
    await shot(page, 'rolling-' + beat)
  }
  await checkRoll(page, 'Cold manual start')
  const elapsed = await page.evaluate(() => window.beats[3].at - window.beats[0].at)
  assert.ok(elapsed > 2850 && elapsed < 4000, `Visible solo roll took ${elapsed} ms`)
  await visible(page, '#gearbox', 'MAN')
  assert.equal(await page.locator('#gear').textContent(), '4')
  await page.waitForFunction(() => Number(document.querySelector('#speed').textContent) > 220)
  await page.keyboard.press('e')
  await visible(page, '#gear', '5')
  await page.keyboard.up('w')
  assert.doesNotMatch(await page.locator('#hud').textContent(), /Approach|Timing in|Invalid|Jump start/i)
  await page.close()
}

async function manualTouch(page) {
  await startManual(page)
  const cdp = await page.context().newCDPSession(page)
  const box = await page.locator('[data-key="gas"]').boundingBox()
  assert.ok(box)
  const touch = (type, up = 0) =>
    cdp.send('Input.dispatchTouchEvent', {
      type,
      touchPoints: type === 'touchEnd' ? [] : [{ x: box.x + box.width / 2, y: box.y + box.height / 2 - up }],
    })
  await page.locator('#paddles[inert]').waitFor()
  assert.ok(await button(page, 'reset').isDisabled())
  await touch('touchStart')
  await touch('touchMove', 50)
  await visible(page, '.flying-countdown b', /^GO$/)
  // Continuing the same upward motion must not deliver an old
  // upshift at the handover. A fresh flick should work immediately.
  await touch('touchMove', 70)
  await visible(page, '#board', /2:59/)
  await visible(page, '#gearbox', 'MAN')
  await page.waitForFunction(() => Number(document.querySelector('#speed').textContent) > 220)
  assert.equal(await page.locator('#gear').textContent(), '4')
  assert.ok(await button(page, 'reset').isEnabled())
  await page.locator('#paddles:not([inert])').waitFor()
  await shot(page, 'held-flick')
  await touch('touchMove', 0)
  await touch('touchMove', 50)
  await visible(page, '#gear', '5')
  await shot(page, 'fresh-flick')
  await touch('touchEnd')
  await checkRoll(page, 'Manual touch')
  await page.close()
}

async function holdTrigger(page) {
  // Leave a trigger pressed through the grid reveal. It must be released
  // before the next press can count, without a false start from the hot lap.
  await page.evaluate(() => {
    const buttons = Array.from({ length: 17 }, () => ({ pressed: false, value: 0 }))
    buttons[7] = { pressed: true, value: 1 }
    const pad = { id: 'DualSense', connected: true, mapping: 'standard', axes: [0, 0, 0, 0], buttons }
    Object.defineProperty(navigator, 'getGamepads', { value: () => [pad] })
  })
  return () =>
    page.evaluate(() => {
      navigator.getGamepads()[0].buttons[7] = { pressed: false, value: 0 }
    })
}

async function solo(page) {
  await click(page, 'garage')
  await click(page, 'transmission-manual')
  await click(page, 'save')
  await click(page, 'single')
  const choice = (mode) => button(page, 'qualifying-' + mode).getAttribute('aria-pressed')
  assert.equal(await choice('off'), 'true')
  await click(page, 'difficulty-hard')
  await click(page, 'qualifying-one')
  assert.equal(await choice('one'), 'true')
  await shot(page, 'solo-choice')
  await click(page, 'qualifying-off')
  await click(page, 'go')
  await page.locator('.lamps').waitFor()
  await visible(page, '#board', /P4/)
  await page.keyboard.press('Escape')
  await click(page, 'exit')
  await click(page, 'single')
  await click(page, 'qualifying-one')
  for (const mode of ['practice', 'pit-drill']) {
    await click(page, 'difficulty-hard')
    await click(page, mode)
    await visible(page, '#board', /Practice/)
    await visible(page, '#gearbox', 'MAN')
    if (mode === 'pit-drill') await visible(page, '#routecue', /65 m/)
    await page.keyboard.press('Escape')
    await button(page, 'restart').waitFor()
    await click(page, 'exit')
    await click(page, 'single')
    assert.equal(await choice('one'), 'true')
  }
  await click(page, 'difficulty-hard')
  await click(page, 'go')
  await visible(page, '#signal', /Take over at GO/)
  await page.keyboard.down('w')
  await visible(page, '#board', /Auto drive/)
  assert.equal(await page.locator('#speed').textContent(), '216')
  assert.equal(await page.locator('#dots circle').count(), 1)
  await shot(page, 'solo-countdown')
  await visible(page, '.flying-countdown b', /^2$/)
  await page.keyboard.press('Escape')
  assert.equal(await page.getByRole('button', { name: /skip|restart/i }).count(), 0)
  await button(page, 'exit').waitFor()
  await page.waitForTimeout(1100)
  assert.equal(await page.locator('.flying-countdown b').textContent(), '2')
  await click(page, 'resume')
  await page.keyboard.up('w')
  await page.keyboard.down('w')
  await visible(page, '#signal', /Timer started/)
  await visible(page, '#board', /Flying lap/)
  await visible(page, '#gearbox', 'MAN')
  await visible(page, '#timer', /^0:0\d\.\d{3}$/)
  await shot(page, 'solo-crossing')
  await page.keyboard.up('w')
  await page.keyboard.press('r')
  await page.keyboard.down('s')
  await visible(page, '#board', /Invalid/)
  await visible(page, '#qualifying-result', /Waiting for drivers/, 60000)
  await page.keyboard.up('s')
  await visible(page, '#qualifying-result h1', /Invalid/)
  assert.equal(await page.evaluate(() => localStorage.getItem('rgp1-sepang-best')), null)
  const release = await holdTrigger(page)
  await visible(page, '#qualifying-result h1', /P8 · Invalid/, 210000)
  assert.equal(await page.locator('#qualifying-result .classification > div').count(), 8)
  assert.equal(
    await page
      .locator('#qualifying-result .classification > div span')
      .filter({ hasText: /^1:\d\d\.\d{3}$/ })
      .count(),
    7,
  )
  await shot(page, 'solo-lineup')
  await visible(page, '#signal', /Release Cross and R2/)
  await page.getByLabel('5 red lights').waitFor()
  await visible(page, '#board', /P8/)
  await visible(page, '#gearbox', 'MAN')
  assert.equal(await page.locator('#speed').textContent(), '0')
  assert.equal(await page.locator('.penalty').count(), 0)
  await release()
  await visible(page, '#signal b', 'GO')
  await page.keyboard.down('w')
  await page.keyboard.press('Shift')
  await page.waitForFunction(() => Number(document.querySelector('#speed').textContent) > 15)
  await page.keyboard.up('w')
  await visible(page, '#board', /P8/)
  assert.equal(await page.locator('.penalty').count(), 0)
  assert.equal(await page.locator('#faults').textContent(), '')
  await shot(page, 'solo-launch')
  await page.keyboard.press('Escape')
  // Restart becomes available after the grid. This starts a complete
  // weekend with the same settings and a new, clean attempt.
  await observeRoll(page)
  await click(page, 'restart')
  await visible(page, '.flying-countdown b', /^GO$/)
  await visible(page, '#gearbox', 'MAN')
  await checkRoll(page, 'Restart after P8 launch')
  assert.doesNotMatch(await page.locator('#hud').textContent(), /Invalid|Jump start/i)
  await page.keyboard.press('Escape')
  assert.equal(await button(page, 'restart').count(), 0)
  await click(page, 'exit')
  console.log(
    'Solo off, practice and pit drill unchanged. Invalid lap dropped P4 to P8 behind seven times, held R2 caused no jump.',
  )
}

async function pilot(code) {
  const url = new URL('/race', base)
  url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:'
  const ws = new WebSocket(url, { perMessageDeflate: false })
  await once(ws, 'open')
  ws.send(JSON.stringify({ type: 'join', code, driver: 7, setup: 1 }))
  const [packet] = await once(ws, 'message')
  const { you } = JSON.parse(packet)
  ws.on('message', (data) => {
    const m = JSON.parse(data)
    if (m.type !== 'race' || m.phase === 'lineup') return
    if (m.tick < 0) {
      if (m.phase === 'race') ws.send(JSON.stringify({ type: 'input', phase: m.phase, clutch: true }))
      return
    }
    const c = m.cars.find((x) => x.id === you)
    if (c.finish) return
    const input = botInput(c, [], 0.05)
    const safe = botInput({ ...c, v: c.v * 1.08 }, [], 0.08)
    input.gas = Math.min(input.gas, safe.gas)
    input.brake = Math.max(input.brake, safe.brake)
    ws.send(JSON.stringify({ type: 'input', phase: m.phase, ...input }))
  })
  return { ws, you }
}

async function room(host) {
  await click(host, 'multi')
  await click(host, 'create')
  const code = await host.locator('.invite b').textContent()
  await click(host, 'fill')
  await visible(host, '.roomopts', /AI field · Off/)
  const guest = await pageFor(true, code)
  await button(guest, 'join').tap()
  await visible(guest, '.qualifying-choice', /Off/)
  await click(host, 'qualifying-one')
  await visible(guest, '.qualifying-choice', /One flying lap/)
  assert.equal(await guest.locator('[data-a^="qualifying-"], [data-a="start"]').count(), 0)
  await shot(guest, 'guest-choice')
  const third = await pilot(code)
  try {
    await host.locator('.roster div:nth-child(3)').waitFor()
    await shot(host, 'host-choice')
    const pages = [host, guest]
    await Promise.all(pages.map(observeRoll))
    await click(host, 'start')
    await Promise.all(pages.map((p) => visible(p, '#board', /Qualifying/)))
    await shot(guest, 'guest-countdown')
    const cdp = await guest.context().newCDPSession(guest)
    const pedal = async (box) => {
      assert.ok(box)
      await cdp.send('Input.dispatchTouchEvent', {
        type: 'touchStart',
        touchPoints: [{ x: box.x + box.width / 2, y: box.y + box.height / 2 }],
      })
    }
    const lift = () => cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
    await pedal(await guest.locator('[data-key="brake"]').boundingBox())
    await host.waitForFunction(() => window.latest.tick >= 66)
    await host.evaluate(() => window.connection.close(4001))
    await visible(host, '#toast', /^Reconnected$/)
    assert.ok(await host.evaluate(() => window.latest.host === window.seat && window.latest.tick >= 66))
    await host.keyboard.down('w')
    await host.keyboard.press('r')
    await Promise.all(pages.map((p) => visible(p, '.flying-countdown b', /^GO$/)))
    await Promise.all(pages.map((p) => p.waitForFunction(() => window.driving)))
    await Promise.all(pages.map((p, i) => checkRoll(p, i ? 'Touch guest' : 'Keyboard host')))
    const [start, other] = await Promise.all(
      pages.map((p) => p.evaluate(() => [window.crossing, window.driving])),
    )
    assert.deepEqual(start, other)
    assert.ok(start[0].cars.every((c) => c.s === 0 && c.split === 3 && c.v === 60 && c.lap === 1 && !c.wear))
    assert.ok(start[1].cars[0].throttle > 0 && !start[1].cars[0].invalid)
    assert.ok(start[1].cars[1].brake > 0 && !start[1].cars[1].invalid)
    await host.keyboard.up('w')
    await host.keyboard.press('r')
    await host.keyboard.down('s')
    await visible(host, '#board', /Invalid/)
    await lift()
    await guest.setViewportSize({ width: 844, height: 390 })
    await pedal(await guest.locator('[data-key="brake"]').boundingBox())
    await guest.waitForFunction(() => document.querySelector('#speed').textContent === '0')
    await shot(guest, 'guest-landscape')
    await lift()
    await button(guest, 'pause').tap()
    assert.equal(await guest.getByRole('button', { name: /skip|restart/i }).count(), 0)
    const qualityWidth = await guest.locator('#world').evaluate((canvas) => canvas.width)
    await button(guest, 'cockpit').tap()
    await button(guest, 'performance').tap()
    await guest.waitForFunction((width) => document.querySelector('#world').width < width, qualityWidth)
    await button(guest, 'resume').tap()
    await visible(guest, '#qualifying-result h1', /No time/, 60000)
    await host.keyboard.up('s')
    const release = await holdTrigger(host)
    await Promise.all(pages.map((p) => visible(p, '#qualifying-result', /Starting grid/, 180000)))
    const [a, b] = await Promise.all(pages.map((p) => p.evaluate(() => window.lineup)))
    assert.deepEqual(a, b)
    const [owner, visitor] = await Promise.all(pages.map((p) => p.evaluate(() => window.seat)))
    assert.equal(a.host, owner)
    assert.deepEqual(
      a.cars.map((c) => [c.id, c.i, c.s, c.d]),
      [
        [third.you, 0, -5, -2.65],
        [owner, 1, -12, 2.65],
        [visitor, 2, -19, -2.65],
      ],
    )
    assert.ok(a.cars[0].qualifying.time > 90)
    await visible(host, '#qualifying-result h1', /P2 · Invalid/)
    await visible(guest, '#qualifying-result h1', /P3 · No time/)
    await Promise.all([shot(host, 'host-lineup'), shot(guest, 'guest-lineup')])
    console.log(
      'Both rendered clients before lights',
      a.cars.map((c) => [c.driver, c.i, c.s, c.d, c.qualifying]),
    )
    await host.evaluate(() => window.connection.close(4001))
    await visible(host, '#toast', /Reconnected/)
    const resumed = await host.evaluate(() => window.latest)
    assert.equal(resumed.phase, 'lineup')
    assert.equal(resumed.host, owner)
    assert.equal(resumed.cars[1].id, owner)
    assert.equal(resumed.cars[1].bot, false)
    // Each driver reacts to their own visible GO on the next animation
    // frame. Resolve touch geometry during the reds, before timing counts.
    await Promise.all([visible(host, '#board', /P2/), visible(guest, '#board', /P3/)])
    await visible(host, '#signal', /Release Cross and R2/)
    await host.getByLabel('2 red lights').waitFor()
    assert.equal(await host.locator('#speed').textContent(), '0')
    await release()
    await visible(host, '#signal', /Hold Cross/)
    await host.keyboard.down('Shift')
    await visible(host, '#signal', /Hold Shift.*Add W/)
    await guest.locator('[data-key="clutch"]').tap()
    await visible(guest, '#signal', /Clutch ready/)
    const gas = await guest.locator('[data-key="gas"]').boundingBox()
    const launch = async (page, accelerate) => {
      await page.getByLabel('5 red lights').waitFor()
      await page.waitForFunction(() => {
        const go = document.querySelector('#signal b')
        return go?.checkVisibility() && go.textContent === 'GO'
      })
      await accelerate()
    }
    await Promise.all([
      launch(host, async () => {
        await host.keyboard.down('w')
        await host.keyboard.up('Shift')
      }),
      launch(guest, () => pedal(gas)),
    ])
    await Promise.all(pages.map((p) => p.waitForFunction(() => window.launched)))
    const [one, two] = await Promise.all(pages.map((p) => p.evaluate(() => window.launched)))
    assert.deepEqual(one, two)
    console.log(
      'Both rendered clients after lights-out at tick',
      one.tick,
      one.cars.map((c) => [c.driver, c.i, c.s, c.d, c.v, c.penalty, c.reaction]),
    )
    assert.ok(one.cars.every((c) => c.v > 0 && c.s > a.cars[c.i].s && !c.penalty && c.id === a.cars[c.i].id))
    assert.equal(one.host, owner)
    assert.ok((await guest.locator('#world').evaluate((canvas) => canvas.width)) < qualityWidth)
    for (const page of pages) {
      const sent = inputs.get(page)
      assert.deepEqual([...new Set(sent.map((m) => m.phase))], ['qualifying', 'race'])
      assert.ok(sent.every((m, i) => m.inputId > (sent[i - 1]?.inputId ?? 0)))
      const gridInputs = sent.filter((m) => m.phase === 'race')
      const press = gridInputs.findIndex((m) => m.clutch)
      assert.ok(press > 0 && gridInputs.slice(0, press).every((m) => !m.gas && !m.reset && !m.shift))
      assert.ok(gridInputs.slice(press).some((m) => !m.clutch && m.gas > 0))
    }
    console.log('Host resumed P2. Held R2, phase tags, increasing input IDs and fresh launches passed.')
    await Promise.all([shot(host, 'host-launch'), shot(guest, 'guest-launch')])
    await host.keyboard.up('w')
    await lift()
    await click(host, 'pause')
    await click(host, 'exit')
    await button(guest, 'pause').tap()
    await button(guest, 'exit').tap()
    await guest.setViewportSize({ width: 390, height: 844 })
    await button(guest, 'single').tap()
    assert.equal(await button(guest, 'qualifying-off').getAttribute('aria-pressed'), 'true')
    await button(guest, 'qualifying-one').tap()
    await visible(guest, '[data-a="go"]', /Start qualifying/)
    await shot(guest, 'touch-choice')
    for (const [width, height, level] of [
      [320, 568, 'beginner'],
      [568, 320, 'hard'],
    ]) {
      await guest.setViewportSize({ width, height })
      await button(guest, 'difficulty-' + level).tap()
      await guest.locator(`[data-a="difficulty-${level}"][aria-pressed="true"]`).waitFor()
      await button(guest, 'qualifying-off').tap()
      await visible(guest, '[data-a="go"]', /Race 7 opponents/)
      await button(guest, 'qualifying-one').tap()
      await visible(guest, '[data-a="go"]', /Start qualifying/)
      await button(guest, 'go').scrollIntoViewIfNeeded()
      assert.ok(await guest.locator('#sheet').evaluate((el) => el.scrollWidth <= el.clientWidth))
      await shot(guest, 'touch-' + width)
      await observeRoll(guest)
      await button(guest, 'go').tap()
      await visible(guest, '#board', /Qualifying/)
      await visible(guest, '.flying-countdown b', /^3$/)
      await shot(guest, 'touch-roll-' + width)
      await visible(guest, '.flying-countdown b', /^GO$/)
      await shot(guest, 'touch-go-' + width)
      await checkRoll(guest, 'Touch ' + width)
      await button(guest, 'pause').tap()
      assert.equal(await guest.getByRole('button', { name: /skip|restart/i }).count(), 0)
      await button(guest, 'exit').tap()
      await button(guest, 'single').tap()
    }
    await button(guest, 'qualifying-off').tap()
    await visible(guest, '[data-a="go"]', /Race 7 opponents/)
  } finally {
    third.ws.close()
    await guest.close()
  }
}

try {
  if (!process.env.ROOM_ONLY) {
    await coldStart(await pageFor())
    await manualTouch(await pageFor(true))
  }
  if (!process.env.ROOM_ONLY && !process.env.ROLL_ONLY) {
    const desktop = await pageFor()
    await solo(desktop)
    await desktop.close()
  }
  if (!process.env.SOLO_ONLY && !process.env.ROLL_ONLY) await room(await pageFor())
  assert.deepEqual(errors, [])
} catch (error) {
  for (const context of browser.contexts()) {
    for (const page of context.pages()) {
      console.error(
        await page
          .locator('#app')
          .innerText()
          .catch(() => ''),
        errors,
      )
      await shot(page, 'failure').catch(() => {})
    }
  }
  throw error
} finally {
  await browser.close()
}
