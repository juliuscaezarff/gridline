// A loopback-only Vite page with the actual Track Day view. GP fixtures are
// constructed here in Node, so none of the GP driver or test data reaches the bundle.
import assert from 'node:assert/strict'
import { mkdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { chromium } from 'playwright'
import { createServer as viteServer } from 'vite'
import { LENGTH } from '../../src/circuit/track.js'
import { play, race } from '../../src/race/race.js'
import { strike } from '../../src/sim/damage.js'
import { engineSpeed } from '../../src/sim/transmission.js'

const out = process.env.OUT || join(tmpdir(), 'trackday-hud')
await mkdir(out, { recursive: true })
const html = (await readFile('trackday.html', 'utf8')).replace(/<script.*<\/script>/, '')
const vite = await viteServer({ configFile: false, server: { host: '127.0.0.1', hmr: false } })
await vite.listen(0)
const errors = []
const players = [
  'Driver',
  'Avery Montgomery',
  'Driver',
  'WWWWWWWWWWWWWWWW',
  'Sofia',
  'Adi',
  'Luca',
  'Taylor',
].map((name, i) => ({
  id: 'seat' + i,
  name,
  carId: 'venue',
  driver: i * 2,
  invalid: false,
  dnf: false,
}))
const fixture = (practice = false) => {
  const state = race(practice ? [players[0]] : players, practice ? Infinity : 3, { difficulty: 'beginner' })
  if (practice) state.laps = 0
  state.tick = 10080
  for (const [i, car] of state.cars.entries()) {
    Object.assign(car, {
      s: LENGTH + 125 - i * 630,
      lap: i ? 1 : 2,
      start: 'away',
      v: 55,
      gear: 4,
      throttle: 0.72,
    })
  }
  Object.assign(state.cars[0], {
    last: 124.75,
    best: 124.75,
    split: 126.25,
    validLap: { number: 1, time: 124.75 },
  })
  return state
}
let browser
async function open(touch) {
  const page = await browser.newPage({
    viewport: { width: 1366, height: 768 },
    isMobile: touch,
    hasTouch: touch,
  })
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('request', (req) => {
    if (/\/api\/|\/src\/main\.js/.test(req.url())) errors.push(req.url())
  })
  await page.route('**/__hud', (r) => r.fulfill({ contentType: 'text/html', body: html }))
  await page.goto('http://127.0.0.1:' + vite.httpServer.address().port + '/__hud')
  await page.evaluate(async () => {
    await import('/src/trackday/trackday.css')
    const { dashboard, instruments } = await import('/src/trackday/view.js')
    if (performance.getEntriesByName(location.origin + '/src/race/roster.js').length)
      throw Error('HUD loaded the Formula roster')
    const { order, DT } = await import('/src/trackday/race.js')
    document.body.classList.add('track')
    window.mount = () => {
      app.innerHTML = instruments(true)
      window.draw = dashboard(app, order, DT)
    }
    mount()
  })
  return page
}
async function show(page, state, rematch = false) {
  for (const c of state.cars) c.rpm = engineSpeed(c)
  await page.evaluate(
    async ({ state, rematch }) => {
      if (rematch) mount()
      window.packet = state
      window.update = () => draw(packet, 'seat0', { steer: -0.3, gas: 1, brake: 0 })
      const before = JSON.stringify(packet)
      update()
      await document.fonts.ready
      update()
      if (before !== JSON.stringify(packet)) throw Error('HUD changed race packet')
    },
    { state, rematch },
  )
}
async function capture(page, name, view = 'cabin') {
  if (process.env.SCENE) {
    await page.evaluate(async (view) => {
      const { createRenderer } = await import('/src/trackday/renderer.js')
      window.scene ??= createRenderer(world)
      if (!window.loaded) {
        scene.render(packet, 'seat0', view, 0, { showLine: true })
        const started = performance.now()
        while (!performance.getEntriesByName(location.origin + '/models/trackday/venue.glb').length) {
          if (performance.now() - started > 30000) throw Error('Model load timed out')
          await new Promise(requestAnimationFrame)
        }
        // Allow the GLB parser and scene upload to settle before the first capture.
        await new Promise(requestAnimationFrame)
        await new Promise(requestAnimationFrame)
        window.loaded = true
      }
      scene.render(packet, 'seat0', view, 0, { showLine: packet.difficulty !== 'hard' })
    }, view)
  }
  await page.screenshot({ path: join(out, name + '.png') })
}
async function checkLayout(page, width, height, sides = 0, top = 0, bottom = 0) {
  await page.setViewportSize({ width, height })
  const collisions = await page.evaluate(
    async ({ sides, top, bottom }) => {
      for (const [key, value] of Object.entries({ left: sides, right: sides, top, bottom })) {
        document.documentElement.style.setProperty('--' + key, value + 'px')
      }
      update()
      await document.fonts.ready
      update()
      const issues = []
      const nodes = [
        ...document.querySelectorAll(
          '#board,.tools button,.track-map,.signals > div,.dash,.touch button,#notice',
        ),
      ].filter((el) => el.offsetWidth)
      const label = (el) => el.id || el.dataset.do || el.dataset.hold || el.className
      for (const [i, el] of nodes.entries()) {
        const a = el.getBoundingClientRect()
        if (
          a.x < sides ||
          a.y < top ||
          a.right > innerWidth - sides + 1 ||
          a.bottom > innerHeight - bottom + 1
        )
          issues.push([label(el), 'safe area', a.toJSON()])
        if (el.scrollWidth > el.clientWidth + 1)
          issues.push([label(el), 'overflow', el.scrollWidth, el.clientWidth])
        for (const other of nodes.slice(i + 1)) {
          const b = other.getBoundingClientRect()
          if (a.x < b.right && a.right > b.x && a.y < b.bottom && a.bottom > b.y)
            issues.push([label(el), label(other)])
        }
      }
      for (const item of document.querySelectorAll('.who, .metrics, .clocks div, .position')) {
        const rect = item.getBoundingClientRect()
        if ([...item.children].some((el) => el.getBoundingClientRect().right > rect.right + 1))
          issues.push(['clipped', item.innerText])
      }
      if (document.querySelector('#map').getBoundingClientRect().width < 96) issues.push('map too small')
      return issues
    },
    { sides, top, bottom },
  )
  if (collisions.length) errors.push({ width, height, collisions })
}
const value = (page, id) => page.locator('#' + id).textContent()
try {
  browser = await chromium.launch({
    channel: process.env.CHANNEL || 'chromium',
    args: process.env.MESA
      ? [
          '--ignore-gpu-blocklist',
          '--use-gl=angle',
          '--use-angle=gl',
          '--disable-vulkan',
          '--ozone-platform=x11',
        ]
      : ['--enable-unsafe-swiftshader'],
  })
  for (const touch of [false, true]) {
    const page = await open(touch)
    const state = fixture()
    const car = state.cars[0]
    await show(page, state)
    assert.equal(await value(page, 'place'), 'P1 / 8')
    assert.equal(await value(page, 'timer'), '0:41.750')
    assert.equal(await value(page, 'time'), '2:48.000')
    assert.equal(await value(page, 'best'), '2:04.750')
    assert.equal(await value(page, 'last'), '2:04.750')
    assert.equal(await value(page, 'speed'), '198')
    assert.equal(await value(page, 'gear'), '4')
    assert.equal(await value(page, 'assist'), 'Brake + steer assist')
    assert.equal(await page.locator('#dots > g:visible').count(), 7)
    assert.equal(await page.locator('.timing-row').count(), 8)
    const sizes = touch
      ? [
          [320, 568],
          [320, 568, 0, 24, 16],
          [375, 667],
          [390, 844, 0, 44, 34],
          [430, 932, 0, 50, 34],
          [520, 330],
          [568, 320],
          [568, 320, 44, 0, 21],
          [667, 375],
          [844, 390, 44, 0, 21],
          [900, 540],
          [960, 620],
          [1024, 768],
          [1400, 620],
          [1920, 620],
          [1920, 720],
        ]
      : [
          [1366, 768],
          [1920, 1080],
          [960, 620],
          [800, 600],
          [568, 320],
          [320, 568],
        ]
    const move = await page.getAttribute('#self', 'transform')
    if (!touch) {
      const ms = await page.evaluate(() => {
        const original = packet
        packet = structuredClone(packet)
        const marker = document.querySelector('#dots > g')
        const before = marker.getAttribute('transform')
        const start = performance.now()
        for (let i = 0; i < 600; i++) {
          packet.tick++
          for (const c of packet.cars) c.s += c.v / 60
          update()
        }
        const cost = performance.now() - start
        if (marker !== document.querySelector('#dots > g') || marker.getAttribute('transform') === before)
          throw Error('Rival marker replaced or stationary')
        packet = original
        update()
        return cost
      })
      console.log('600 moving eight-driver HUD updates (ms)', ms.toFixed(1))
    }
    state.tick += 3
    Object.assign(car, { s: LENGTH + 205, v: 82, gear: 7, hdg: 0.04 })
    play(state, { seat0: { gas: 1, brake: 0, steer: 0 } })
    assert.equal(car.autoBrake, true)
    await show(page, state)
    assert.notEqual(await page.getAttribute('#self', 'transform'), move)
    assert.equal(await value(page, 'assist'), 'Auto brake')
    const brake = await page
      .locator('#brake')
      .evaluate((el) => new DOMMatrix(getComputedStyle(el).transform).a)
    assert.ok(Math.abs(brake - car.brake) < 0.00001)
    assert.ok(await page.locator('[data-hold=gas]').evaluate((el) => el.classList.contains('pressed')))
    for (const size of sizes) {
      await checkLayout(page, ...size)
      if (touch ? [320, 568, 844].includes(size[0]) && !size[3] : size[0] === 1366)
        await capture(page, 'field-' + size[0] + (size[2] ? '-safe' : ''))
    }
    strike(car, 19, -1, 1)
    car.v = 0
    car.invalid = true
    await show(page, state)
    assert.equal(await value(page, 'validity'), 'Invalid lap')
    assert.match(await value(page, 'effect'), /suspension broken/)
    for (const size of sizes) {
      await checkLayout(page, ...size)
      if (touch ? [320, 390, 568].includes(size[0]) && size[3] !== 24 : size[0] === 1366)
        await capture(page, 'wreck-' + size[0] + (size[2] ? '-safe' : ''), 'chase')
    }
    play(state, { seat0: { reset: true } })
    await show(page, state)
    assert.match(await value(page, 'repair'), /Repairs/)
    const repair = await value(page, 'repair')
    for (let i = 0; i < 60; i++) play(state, {})
    await show(page, state)
    assert.notEqual(await value(page, 'repair'), repair)
    await checkLayout(page, ...sizes[0])
    await capture(page, 'repair-' + sizes[0][0])
    await page.evaluate(() => app.insertAdjacentHTML('beforeend', '<div id="notice">Car reset</div>'))
    for (const size of sizes) await checkLayout(page, ...size)
    await page.evaluate(() => document.querySelector('#notice').remove())
    for (let i = 0; i < 1500 && car.repair; i++) play(state, {})
    await show(page, state)
    assert.match(await value(page, 'grip'), /Rejoining/)
    assert.equal(await page.locator('#faults').isVisible(), false)
    car.invalid = false
    car.lap++
    car.split = state.tick / 60
    car.last = 135
    await show(page, state)
    assert.equal(await value(page, 'last-label'), 'Last invalid')
    assert.equal(await value(page, 'validity'), 'Lap')
    assert.equal(await value(page, 'best'), '2:04.750')
    const next = fixture()
    next.cars[1].name = '<img src=x>'
    next.cars[1].s = LENGTH + 750
    next.cars[2].dnf = true
    next.cars[3].finish = 160
    next.cars.reverse()
    await show(page, next)
    assert.equal(await page.locator('#hud img').count(), 0)
    assert.match(await value(page, 'standings'), /<img src=x>/)
    assert.equal(await page.locator('.highlight .number').textContent(), '1')
    assert.equal(await value(page, 'place'), 'P3 / 8')
    assert.equal(await page.locator('#dots > g:visible').count(), 5)
    assert.match(await page.locator('#standings').textContent(), /DNF/)
    next.cars.find((c) => c.id === 'seat1').name = players[1].name
    Object.assign(
      next.cars.find((c) => c.id === 'seat3'),
      { s: 3 * LENGTH, finish: 380, lap: 3, v: 0 },
    )
    next.tick = 388 * 60
    const finisher = next.cars.at(-1)
    Object.assign(finisher, {
      finish: 385.5,
      penalty: 5,
      s: 3 * LENGTH,
      lap: 3,
      v: 0,
      gear: 1,
      validLap: { number: 3, time: 124.75 },
    })
    await show(page, next)
    assert.equal(await value(page, 'cue'), 'Finished')
    assert.equal(await value(page, 'time'), '6:30.500')
    assert.equal(await value(page, 'timer'), '2:04.750')
    assert.equal(await value(page, 'last'), '2:04.750')
    assert.equal(await value(page, 'best'), '2:04.750')
    assert.equal(await page.locator('.highlight i').textContent(), '+5 s')
    assert.equal(await page.locator('.highlight small').textContent(), '+10.500 s')
    for (const size of sizes) await checkLayout(page, ...size)
    await checkLayout(page, ...sizes[0])
    await capture(page, 'finish-' + sizes[0][0])
    finisher.validLap.number = 2
    await show(page, next)
    assert.equal(await value(page, 'last-label'), 'Last invalid')
    assert.equal(await value(page, 'validity'), 'Invalid lap')
    finisher.finish = 0
    finisher.dnf = true
    await show(page, next)
    assert.equal(await value(page, 'cue'), 'DNF')
    assert.equal(await page.locator('#self').isVisible(), false)
    const grid = fixture()
    grid.tick = -180
    grid.cars.forEach((c, i) =>
      Object.assign(c, { s: -5 - i * 7, lap: 0, last: 0, best: 0, v: 0, gear: 1, throttle: 0 }),
    )
    await page.evaluate(() => {
      const original = window.draw
      let registrations = 0
      const functions = ['requestAnimationFrame', 'setTimeout', 'setInterval', 'addEventListener']
      const saved = functions.map((key) => window[key])
      try {
        for (const key of functions) window[key] = () => registrations++
        mount()
        update()
        if (window.draw === original || registrations)
          throw Error('Dashboard registered a callback or reused the old field')
      } finally {
        functions.forEach((key, i) => (window[key] = saved[i]))
      }
    })
    await show(page, grid, true)
    assert.equal(await value(page, 'cue'), '3')
    assert.equal(await value(page, 'best'), '—')
    assert.equal(await value(page, 'timer'), '—')
    assert.equal(await page.locator('#dots > g:visible').count(), 7)
    await checkLayout(page, ...sizes[0])
    await capture(page, 'grid-' + sizes[0][0])
    grid.tick = 0
    await show(page, grid)
    assert.equal(await value(page, 'cue'), 'GO')
    const solo = fixture(true)
    solo.difficulty = 'hard'
    Object.assign(solo.cars[0], { invalid: true, off: true, autoBrake: true })
    await show(page, solo, true)
    assert.equal(await value(page, 'place'), 'Practice')
    assert.equal(await value(page, 'assist'), 'Aids off')
    assert.equal(await value(page, 'grip'), 'Off track')
    assert.equal(await page.locator('#dots > g').count(), 0)
    for (const size of sizes) await checkLayout(page, ...size)
    await checkLayout(page, ...sizes[0])
    await capture(page, 'solo-' + sizes[0][0])
    Object.assign(solo.cars[0], { inPits: true, pitService: 7.25, off: false, s: -110 })
    await show(page, solo)
    assert.match(await value(page, 'routecue'), /7.25 s/)
    for (const size of sizes) await checkLayout(page, ...size)
    await page.evaluate(() => window.scene?.dispose())
    await page.close()
  }
  assert.deepEqual(errors, [])
  console.log('Passed solo, eight drivers, rematch, GP feedback, clocks and touch layouts')
} finally {
  await browser?.close()
  await vite.close()
}
