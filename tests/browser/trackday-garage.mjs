// One local Chromium page at a time. Vite aliases only the sibling imports
// in this runner. No production code, network service or bundle uses fixtures.
import assert from 'node:assert/strict'
import { mkdirSync } from 'node:fs'
import { resolve } from 'node:path'
import { chromium } from 'playwright'
import { createServer } from 'vite'
import { steeringAxis } from '../../src/ui/controls.js'
import { advanceKeys, keyState, keyOutput } from '../../src/ui/input-profile.js'

let base
const out = 'test-results/trackday-garage'
mkdirSync(out, { recursive: true })
const vite = await createServer({
  configFile: false,
  server: { host: '127.0.0.1', port: 0, strictPort: true, hmr: false },
  plugins: [
    {
      name: 'trackday-ui-fixture',
      enforce: 'pre',
      resolveId(id, importer) {
        if (importer?.endsWith('/src/trackday/main.js') && /^\.\/(race|renderer|link|audio)\.js$/.test(id))
          return resolve('tests/support/trackday-fixture.js')
      },
      configureServer(server) {
        server.middlewares.use((req, res, next) => {
          if (req.url.split('?')[0] === '/trackday') req.url = '/trackday.html'
          next()
        })
      },
    },
  ],
})
let browser
const errors = []
const button = (page, id, value) =>
  page.locator(`[data-do="${id}"]${value ? '[data-value="' + value + '"]' : ''}`)
const fullyVisible = async (page, id) => {
  const bounds = await button(page, id).boundingBox()
  const panel = await page.locator('.panel').boundingBox()
  assert.ok(bounds.y >= panel.y && bounds.y + bounds.height <= panel.y + panel.height, id)
}
const capture = async (page, name) => {
  await page.evaluate(() => document.fonts.ready)
  await page.screenshot({ path: out + '/' + name + '.png' })
  const overflow = await page.evaluate(() =>
    [...document.querySelectorAll('.panel,.sheet,button,.tools,.timing,.touch,.model,h1')]
      .filter(
        (el) =>
          el.offsetWidth &&
          (el.scrollWidth > el.clientWidth + 2 || el.getBoundingClientRect().right > innerWidth + 1),
      )
      .map((el) => el.outerHTML.slice(0, 100)),
  )
  assert.deepEqual(overflow, [], name)
  const overlap = await page.evaluate(() => {
    const items = [
      ...document.querySelectorAll('.tools button, .timing, .dash, .touch button, .inspect button'),
    ]
      .filter((el) => el.offsetWidth)
      .map((el) => el.getBoundingClientRect())
    return items.some((a, i) =>
      items
        .slice(i + 1)
        .some((b) => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top),
    )
  })
  assert.equal(overlap, false, name)
}
async function open(phone = false, query = '') {
  const page = await browser.newPage({
    isMobile: phone,
    hasTouch: phone,
    viewport: phone ? { width: 390, height: 844 } : { width: 1400, height: 800 },
  })
  page.setDefaultTimeout(5000)
  page.on('pageerror', (error) => errors.push(String(error)))
  page.on('request', (req) => {
    if (/\/api\/|\/src\/main\.js/.test(req.url())) errors.push(req.url())
  })
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: (text) => (window.copied = text) } })
    navigator.getGamepads = () => (window.pad ? [window.pad] : [])
    localStorage.setItem('rgp1-name', 'Do not change')
    localStorage.setItem('rgp1-racing-line', '0')
    if (sessionStorage.blocked)
      Object.defineProperty(window, 'localStorage', {
        get() {
          throw new DOMException('Storage blocked', 'SecurityError')
        },
      })
  })
  await page.goto(base + query)
  await page.waitForFunction(() => window.probe?.choice)
  return page
}

// Replay GP's keyboard profile with the exact frame deltas and driver speed
// the application saw, comparing every solo step or room input on that frame.
async function keyboardTrace(page) {
  const { frames, samples, previous } = await page.evaluate(async () => {
    const first = probe.poses.length
    const previous = probe.poses.at(-1)
    const inputs = previous.you === 'solo' ? probe.steps : probe.commands
    const press = (type) => {
      for (const code of ['KeyW', 'KeyD']) window.dispatchEvent(new KeyboardEvent(type, { code }))
    }
    press('keydown')
    for (let i = 0; i < 180 && inputs.length < previous.sent + 8; i++)
      await new Promise(requestAnimationFrame)
    press('keyup')
    return {
      previous,
      samples: inputs.slice(previous.sent),
      frames: probe.poses.slice(first),
    }
  })
  let state = keyState()
  let before = previous
  for (const frame of frames) {
    const speed = before.state.cars.find((car) => car.id === before.you).v
    state = advanceKeys(state, { gas: true, right: true }, frame.dt, speed)
    const expected = keyOutput(state)
    for (let i = before.sent; i < frame.sent; i++) {
      const { steer, gas } = samples[i - previous.sent]
      assert.deepEqual({ steer, gas }, expected)
    }
    before = frame
  }
  assert.ok(samples.length >= 8)
  assert.ok(samples.some(({ gas }) => gas >= 0.4 && gas < 1))
}

async function desktop() {
  const page = await open()
  const click = (id, value) => button(page, id, value).click()
  await capture(page, 'garage')
  assert.equal(await button(page, 'difficulty', 'intermediate').getAttribute('aria-pressed'), 'true')
  assert.match(await page.innerText('#aids'), /wheelspin/)
  await button(page, 'difficulty', 'beginner').press('Enter')
  assert.match(await page.innerText('#aids'), /brakes for bends/)
  for (const id of ['vitara', 'xcent', 'i20', 'venue']) {
    await click('pick', id)
    await page.waitForFunction((id) => probe.choice.carId === id, id)
  }
  await page.mouse.move(700, 300)
  await page.mouse.down()
  await page.mouse.move(750, 320)
  await page.mouse.up()
  await click('plus')
  await page.waitForFunction(() => probe.orbit && probe.zoom < 0)
  await page.fill('#name', ' Rapid ')
  await click('create')
  assert.deepEqual(await page.evaluate(() => probe.commands[0]), {
    type: 'create',
    carId: 'venue',
    name: 'Rapid',
    difficulty: 'beginner',
    circuitId: 'sepang',
  })
  await page.evaluate(() => probe.receive(probe.grid('me', 'me', 'beginner')))
  await capture(page, 'lobby')
  assert.equal(await page.locator('.row bdi b').count(), 0)
  assert.match(await page.locator('.grid').innerText(), /<b>Peer<\/b>/)
  await click('copy')
  await page.waitForFunction((link) => window.copied === link, base + '?room=ABCDE')
  for (const [field, value] of [
    ['laps', 3],
    ['laps', 5],
    ['difficulty', 'hard'],
    ['laps', 1],
    ['difficulty', 'intermediate'],
    ['difficulty', 'beginner'],
    ['difficulty', 'intermediate'],
  ]) {
    const room = await page.evaluate(() => probe.room)
    await click(field, String(value))
    assert.ok(await button(page, 'start').isDisabled())
    assert.ok(await button(page, 'edit').isDisabled())
    assert.deepEqual(await page.evaluate(() => probe.commands.at(-1)), {
      type: 'settings',
      laps: room.laps,
      difficulty: room.difficulty,
      circuitId: room.circuitId,
      [field]: value,
    })
    // An unrelated lobby broadcast cannot acknowledge our pending request.
    await page.evaluate(() => probe.receive(probe.room))
    assert.ok(await button(page, 'start').isDisabled())
    assert.equal(await button(page, field, room[field]).getAttribute('aria-pressed'), 'true')
    await page.evaluate((room) => probe.receive(room), { ...room, [field]: value })
    assert.ok(await button(page, 'start').isEnabled())
    assert.equal(await button(page, field, value).getAttribute('aria-pressed'), 'true')
    assert.ok(await button(page, field, value).evaluate((b) => document.activeElement === b))
  }
  await click('difficulty', 'hard')
  await page.evaluate(() => probe.receive({ type: 'error', message: 'Settings rejected' }))
  assert.ok(await button(page, 'start').isEnabled())
  assert.equal(await button(page, 'difficulty', 'intermediate').getAttribute('aria-pressed'), 'true')
  await click('edit')
  assert.equal(await button(page, 'difficulty').count(), 0)
  await click('pick', 'xcent')
  await page.fill('#name', 'New Driver')
  await page.evaluate(() => probe.receive(probe.room))
  await click('save')
  assert.deepEqual(await page.evaluate(() => probe.commands.at(-1)), {
    type: 'choose',
    carId: 'xcent',
    name: 'New Driver',
  })
  await page.evaluate(() => {
    Object.assign(probe.room.players[0], { carId: 'xcent', name: 'New Driver' })
    probe.receive(probe.room)
  })
  await click('start')
  assert.deepEqual(await page.evaluate(() => probe.commands.at(-1)), { type: 'start' })
  await page.evaluate(() => probe.receive({ type: 'error', message: 'Wait for a friend' }))
  assert.equal(await page.innerText('#notice'), 'Wait for a friend')
  await click('start')
  await page.evaluate(() => probe.packet(0))
  await page.waitForFunction(() => document.querySelector('#cue').textContent === '1')
  // A 3 m gap over 12 ticks leaves an intermediate pose even on a
  // 100 ms display frame. The interval stays inside the snapshot buffer.
  await page.evaluate(() => probe.packet(12))
  await page.waitForFunction(() => document.querySelector('#cue').textContent === 'GO')
  await page.waitForFunction(() => probe.poses.some((p) => p.state.cars[0].s > 0 && p.state.cars[0].s < 3))
  await page.keyboard.down('w')
  await page.keyboard.down('d')
  for (const key of ['h', 'c', 'r']) await page.keyboard.press(key)
  await page.waitForFunction(
    () =>
      probe.commands.some((c) => c.reset && c.headlights && c.gas) && probe.poses.at(-1).camera === 'chase',
  )
  await page.waitForFunction(() => probe.commands.filter((c) => c.type === 'input').length >= 5)
  assert.ok(
    await page.evaluate(() => {
      const frames = probe.poses.reduce((sum, p) => sum + p.dt, 0)
      const sent = probe.commands.filter((c) => c.type === 'input')
      return Math.abs(frames * 20 - sent.length) <= 1.01 && sent.some((c) => c.steer > 0 && c.gas)
    }),
  )
  await page.evaluate(() => window.dispatchEvent(new Event('blur')))
  const commands = await page.evaluate(() => probe.commands)
  assert.equal(commands.filter((c) => c.reset).length, 1)
  assert.deepEqual(commands.at(-1), {
    type: 'input',
    steer: 0,
    gas: 0,
    brake: 0,
    reset: false,
    headlights: true,
  })
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  await page.keyboard.up('w')
  await page.keyboard.up('d')
  await page.keyboard.press('Escape')
  assert.match(await page.innerText('.sheet'), /invalidates this lap/)
  assert.equal(await page.evaluate(() => probe.commands.at(-1).brake), 1)
  await click('line')
  await page.waitForFunction(() => probe.poses.at(-1).showLine === false)
  await click('back')
  assert.equal(await page.evaluate(() => probe.commands.at(-1).brake), 0)
  await page.evaluate(() => probe.packet(120, true))
  await capture(page, 'results')
  assert.match(await page.locator('.sheet').innerText(), /2:10.500/)
  await click('again')
  assert.deepEqual(await page.evaluate(() => probe.commands.at(-1)), { type: 'again' })
  await page.evaluate(() => probe.receive(probe.room))
  assert.equal(await button(page, 'difficulty', 'intermediate').getAttribute('aria-pressed'), 'true')
  await click('start')
  await page.evaluate(() => probe.packet(0))
  await page.waitForFunction(() => probe.poses.at(-1).state.frame === 0)
  assert.equal(await page.evaluate(() => probe.poses.at(-1).showLine), false)
  assert.equal(await page.getAttribute('[data-do="lights"]', 'aria-pressed'), 'false')
  await click('menu')
  await click('leave')
  assert.equal(await button(page, 'difficulty', 'beginner').getAttribute('aria-pressed'), 'true')
  await page.fill('#code', 'bad!')
  await click('join')
  assert.match(await page.innerText('#notice'), /five-character/)
  await page.fill('#code', 'zx123')
  await page.keyboard.press('Enter')
  assert.equal(await page.evaluate(() => probe.commands.at(-1).code), 'ZX123')
  await page.evaluate(() => probe.receive({ type: 'error', message: 'No room' }))
  assert.equal(await page.innerText('#notice'), 'No room')
  await click('join')
  await page.evaluate(() => probe.lost('Offline'))
  assert.equal(await page.innerText('#notice'), 'Offline')
  await click('join')
  await click('leave')
  await page.evaluate(() => probe.receive(probe.grid()))
  assert.equal(await page.locator('.grid').count(), 0)
  assert.equal(await page.evaluate(() => localStorage.getItem('rgp1-name')), 'Do not change')
  assert.equal(await page.evaluate(() => localStorage.getItem('trackday-name')), 'New Driver')
  await page.evaluate(() => window.dispatchEvent(new Event('pagehide')))
  assert.ok(
    await page.evaluate(() => probe.disposed && probe.sounds.at(-1) === 'dispose' && probe.closed === 4),
  )
  await page.close()
  console.log('Host, settings, copy, race, interpolation, neutral input, results, errors and disposal passed')
}

async function phone() {
  const page = await open(true, '?room=ABCDE')
  const tap = (id, value) => button(page, id, value).tap()
  await tap('pick', 'venue')
  await capture(page, 'phone')
  await fullyVisible(page, 'practice')
  assert.match(await page.innerText('.guidance'), /rank publicly/)
  assert.equal(await page.inputValue('#code'), 'ABCDE')
  await tap('join')
  assert.deepEqual(await page.evaluate(() => probe.commands[0]), {
    type: 'join',
    name: 'Driver',
    carId: 'venue',
    code: 'ABCDE',
  })
  await page.evaluate(() => probe.receive(probe.grid('other', 'me', 'beginner')))
  await capture(page, 'guest')
  assert.equal(await button(page, 'start').count(), 0)
  assert.equal(await button(page, 'difficulty').count(), 0)
  assert.equal(await button(page, 'laps').count(), 0)
  assert.match(await page.innerText('.waiting'), /1 lap · Beginner/)
  assert.match(await page.innerText('.row.me'), /You/)
  await tap('help')
  await button(page, 'line').focus()
  await page.evaluate(() => probe.receive({ ...probe.room, difficulty: 'intermediate' }))
  assert.match(await page.innerText('.sheet'), /intermediate/i)
  assert.ok(await button(page, 'line').evaluate((b) => document.activeElement === b))
  await page.evaluate(() => probe.receive({ ...probe.room, difficulty: 'hard' }))
  assert.ok(await button(page, 'line').isDisabled())
  await tap('back')
  await tap('edit')
  await page.evaluate(() => probe.receive({ ...probe.room, laps: 5, difficulty: 'hard' }))
  await tap('back')
  assert.match(await page.innerText('.waiting'), /5 laps · Hard/)
  await page.evaluate(() => probe.packet(75, false, [0, 80]))
  await page.waitForFunction(() => probe.poses.length)
  assert.equal(await page.innerText('#place'), 'P2 / 2')
  await keyboardTrace(page)
  assert.equal(await page.evaluate(() => probe.poses.at(-1).showLine), false)
  await tap('menu')
  assert.ok(await button(page, 'line').isDisabled())
  assert.equal(await page.evaluate(() => probe.commands.at(-1).brake), 0)
  await tap('back')
  await page.evaluate(() => probe.packet(90, true))
  assert.equal(await button(page, 'again').count(), 0)
  await page.evaluate(() => probe.receive(probe.room))
  assert.match(await page.innerText('.waiting'), /5 laps · Hard/)
  await page.evaluate(() => probe.receive({ ...probe.room, host: 'other' }))
  assert.ok(await button(page, 'start').isEnabled())
  assert.equal(await button(page, 'difficulty', 'hard').getAttribute('aria-pressed'), 'true')
  await tap('leave')
  assert.equal(await button(page, 'difficulty', 'intermediate').getAttribute('aria-pressed'), 'true')
  await tap('difficulty', 'beginner')
  await page.fill('#name', '?')
  await tap('practice')
  await page.waitForFunction(() => probe.steps.length > 2)
  assert.equal(await page.evaluate(() => probe.poses.at(-1).state.cars[0].name), 'Driver')
  assert.equal(await page.evaluate(() => probe.poses.at(-1).you), 'solo')
  assert.equal(await page.evaluate(() => probe.poses.at(-1).camera), 'cabin')
  assert.equal(await page.evaluate(() => probe.poses.at(-1).state.difficulty), 'beginner')
  assert.equal(await page.evaluate(() => probe.poses.at(-1).showLine), true)

  const cdp = await page.context().newCDPSession(page)
  const touch = (type, touchPoints) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints })
  const point = async (id, key) => {
    const { x, y, width, height } = await page.locator(`[data-hold=${key}]`).boundingBox()
    return { id, x: x + width / 2, y: y + height / 2 }
  }
  const left = await point(1, 'left'),
    gas = await point(2, 'gas')
  await touch('touchStart', [left])
  await touch('touchStart', [left, gas])
  await page.waitForFunction(() => probe.steps.at(-1).steer === -1 && probe.steps.at(-1).gas === 1)
  await capture(page, 'pedals')
  await touch('touchMove', [
    { ...left, x: left.x + 40 },
    { ...gas, y: gas.y + 40 },
  ])
  await page.waitForFunction(
    () => Math.abs(probe.steps.at(-1).gas - 0.5) < 0.001 && Math.abs(probe.steps.at(-1).steer + 0.5) < 0.001,
  )
  await touch('touchCancel', [])
  await page.waitForFunction(() => probe.steps.at(-1).steer === 0 && !probe.steps.at(-1).gas)
  assert.ok(
    await page.evaluate(() => {
      const elapsed = probe.poses.filter((p) => p.you === 'solo').reduce((sum, p) => sum + p.dt, 0)
      return Math.abs(elapsed * 60 - probe.steps.length) <= 1.01
    }),
  )
  await tap('camera')
  await tap('lights')
  await tap('reset')
  await tap('sound')
  await page.waitForFunction(
    () => probe.poses.at(-1).camera === 'chase' && probe.steps.some((step) => step.reset && step.headlights),
  )
  assert.equal(await page.evaluate(() => probe.sounds.at(-1)), 'stop')
  await page.setViewportSize({ width: 844, height: 390 })
  await page.waitForFunction(() => probe.sizes.at(-1)[0] === 844)
  await capture(page, 'landscape-drive')
  await tap('menu')
  await capture(page, 'pause')
  const ticks = await page.evaluate(() => probe.steps.length)
  await tap('leave')
  assert.equal(await page.evaluate(() => probe.steps.length), ticks)
  await capture(page, 'landscape')
  await fullyVisible(page, 'join')
  await page.setViewportSize({ width: 320, height: 568 })
  await capture(page, 'small')
  await fullyVisible(page, 'join')
  await tap('help')
  await capture(page, 'small-help')
  await tap('back')
  await tap('difficulty', 'hard')
  await button(page, 'practice').scrollIntoViewIfNeeded()
  await fullyVisible(page, 'practice')
  await capture(page, 'small-actions')
  await tap('practice')
  await capture(page, 'small-drive')
  await page.setViewportSize({ width: 568, height: 320 })
  await capture(page, 'compact-drive')
  await page.close()
  console.log(
    'Invite, guest, practice, two native touches, analog pedal, touch cancel, rotation and pause passed',
  )
}

async function preferences() {
  const page = await open()
  const click = (id, value) => button(page, id, value).click()
  const reload = async () => {
    await page.reload()
    await page.waitForFunction(() => window.probe?.choice)
  }
  async function practice(difficulty, line) {
    await click('practice')
    await page.waitForFunction(() => probe.steps.length > 0)
    const pose = await page.evaluate(() => probe.poses.at(-1))
    assert.equal(pose.state.laps, 0)
    assert.equal(pose.state.difficulty, difficulty)
    assert.equal(pose.showLine, line)
    if (difficulty === 'intermediate') await keyboardTrace(page)
    await click('menu')
    assert.equal(await button(page, 'line').getAttribute('aria-pressed'), String(line))
    assert.equal(await button(page, 'line').isDisabled(), difficulty === 'hard')
  }

  await practice('intermediate', true)
  await capture(page, 'practice-menu')
  await click('line')
  await click('back')
  await page.waitForFunction(() => !probe.poses.at(-1).showLine)
  await click('menu')
  await click('leave')
  await click('difficulty', 'beginner')
  await reload()
  await practice('beginner', false)
  await click('line')
  await click('leave')
  await click('difficulty', 'hard')
  await reload()
  await practice('hard', false)
  await click('leave')
  await click('difficulty', 'intermediate')
  await reload()
  await practice('intermediate', true)
  assert.equal(await page.evaluate(() => localStorage.getItem('rgp1-racing-line')), '0')
  await page.evaluate(() => localStorage.setItem('trackday-difficulty', 'invalid'))
  await reload()
  assert.equal(await button(page, 'difficulty', 'intermediate').getAttribute('aria-pressed'), 'true')
  await page.evaluate(() => {
    sessionStorage.blocked = '1'
  })
  await reload()
  await click('difficulty', 'beginner')
  await click('help')
  await click('line')
  await click('back')
  await practice('beginner', false)
  await page.close()
  console.log('All solo difficulties, saved line, Hard override, invalid and blocked storage passed')
}

async function gamepad() {
  const page = await open(false, '?room=%20abcde%20&room=OTHER')
  assert.equal(await page.inputValue('#code'), 'ABCDE')
  const frames = () =>
    page.evaluate(
      () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))),
    )
  await page.evaluate(() => {
    window.pad = {
      index: 0,
      id: 'Wireless Controller',
      connected: true,
      mapping: 'standard',
      axes: [0, 0, 0, 0],
      buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })),
    }
  })
  await frames()
  async function press(n) {
    for (const pressed of [true, false]) {
      await page.evaluate(
        ([n, pressed]) => {
          pad.buttons[n] = { pressed, value: Number(pressed) }
        },
        [n, pressed],
      )
      await frames()
    }
  }
  await press(5)
  assert.equal(await page.evaluate(() => probe.choice.carId), 'vitara')
  await press(13)
  assert.equal(await page.evaluate(() => document.activeElement.dataset.do), 'pick')
  for (let i = 0; i < 4; i++) await press(13)
  await press(0)
  await page.locator('dialog').waitFor()
  await press(14)
  await press(14)
  await press(0)
  await press(15)
  await press(15)
  await press(0)
  await press(0)
  await press(14)
  await press(0)
  assert.equal(await page.inputValue('#name'), 'AA')
  await press(13)
  assert.equal(await page.evaluate(() => document.activeElement.dataset.do), 'practice')
  await button(page, 'difficulty', 'intermediate').focus()
  await press(14)
  await press(0)
  assert.equal(await button(page, 'difficulty', 'beginner').getAttribute('aria-pressed'), 'true')
  await button(page, 'practice').focus()
  // An RT still held from garage zoom must be released before it can drive.
  await page.evaluate(() => {
    pad.buttons[7] = { pressed: true, value: 1 }
  })
  await frames()
  await press(0)
  await page.waitForFunction(() => probe.steps.length > 3)
  assert.ok(await page.evaluate(() => probe.steps.every((step) => step.gas === 0)))
  await page.evaluate(() => {
    pad.buttons[7] = { pressed: false, value: 0 }
  })
  await frames()
  await page.evaluate(() => {
    pad.axes[0] = -0.7
    pad.buttons[7].value = 0.75
  })
  await page.waitForFunction(() => probe.steps.at(-1)?.gas > 0)
  const analog = await page.evaluate(() => probe.steps.at(-1))
  assert.equal(analog.steer, steeringAxis(-0.7))
  assert.equal(analog.gas, (0.75 - 0.035) / 0.965)
  for (const y of [-0.65, 0, 0.65, 0]) {
    await page.evaluate((value) => (pad.axes[1] = value), y)
    await frames()
    assert.equal(await page.getAttribute('[data-do="lights"]', 'aria-pressed'), 'false')
    assert.match(await page.getAttribute('[data-do="sound"]', 'aria-label'), /sound off/)
  }
  await press(2)
  await press(3)
  await press(12)
  await press(13)
  assert.match(await page.getAttribute('[data-do="sound"]', 'aria-label'), /sound on/)
  await page.waitForFunction(
    () =>
      probe.steps.some((s) => s.reset) &&
      probe.poses.at(-1).camera === 'chase' &&
      probe.steps.at(-1).headlights,
  )
  await page.evaluate(() => {
    pad.axes[0] = 0
    pad.buttons[7].value = 0
  })
  await press(9)
  await page.locator('.sheet').waitFor()
  await press(12)
  await press(0)
  assert.equal(await button(page, 'line').getAttribute('aria-pressed'), 'false')
  await press(9)
  await page.evaluate(() => localStorage.removeItem('rgp1-name'))
  await press(9)
  assert.equal(await page.evaluate(() => document.activeElement.dataset.do), 'back')
  await press(12)
  await press(0)
  await page.locator('#rank-name').waitFor()
  await press(0)
  assert.equal(await page.textContent('dialog .label'), 'Public GP driver name')
  await press(0)
  await press(0)
  await press(14)
  await press(0)
  assert.equal(await page.inputValue('#rank-name'), 'AA')
  assert.equal(await page.evaluate(() => document.activeElement.type), 'submit')
  await press(0)
  await page.locator('.lap-ranking bdi').waitFor()
  assert.equal(await page.evaluate(() => localStorage.getItem('rgp1-name')), 'AA')
  await press(13)
  await press(13)
  await press(0)
  await page.locator('.panel').waitFor()
  // Repeat on the room grid. Hold RT through the transition, then release
  // and press again before GO. Neither selection nor launch needs a clutch.
  await press(9)
  await page.evaluate(() => {
    probe.receive(probe.grid('other', 'me'))
    pad.buttons[7] = { pressed: true, value: 1 }
  })
  await frames()
  await page.evaluate(() => probe.packet(0))
  await page.waitForFunction(() => probe.commands.filter((c) => c.type === 'input').length >= 2)
  assert.equal(await page.evaluate(() => probe.commands.at(-1).gas), 0)
  await page.evaluate(() => {
    pad.buttons[7] = { pressed: false, value: 0 }
  })
  await frames()
  await page.evaluate(() => {
    pad.buttons[7] = { pressed: true, value: 1 }
  })
  await page.waitForFunction(() => probe.commands.at(-1).gas === 1)
  await page.evaluate(() => probe.packet(3))
  await page.waitForFunction(() => probe.poses.at(-1).state.tick === 0)
  assert.equal(await page.evaluate(() => probe.commands.at(-1).gas), 1)
  await page.evaluate(() => {
    sessionStorage.fail = '1'
  })
  await page.goto(base + '?room=bad')
  await page.locator('.sheet').waitFor()
  await page.evaluate(() => {
    delete sessionStorage.fail
  })
  await page.getByText('Retry', { exact: true }).click()
  await page.locator('.panel').waitFor()
  assert.match(await page.innerText('#notice'), /Invalid invite/)
  await page.close()
  console.log('Controller navigation, keypad, analog driving, tools, retry and invalid invite passed')
}

try {
  await vite.listen()
  base = 'http://127.0.0.1:' + vite.httpServer.address().port + '/trackday'
  browser = await chromium.launch({ channel: process.env.CHANNEL })
  await desktop()
  await phone()
  await preferences()
  await gamepad()
  assert.deepEqual(errors, [])
} finally {
  await browser?.close()
  await vite.close()
}
