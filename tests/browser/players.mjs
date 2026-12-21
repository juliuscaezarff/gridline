// Two independent browser clients on a local build. Additional sockets fill
// the last six seats. WEEKEND=1 also drives the real-time qualifying and race.
import { namedDriver, returningDriver } from '../support/returning-driver.mjs'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { chromium } from 'playwright'
import { WebSocket } from 'ws'
import { steeringAxis } from '../../src/ui/controls.js'
import { botInput } from '../../src/sim/sim.js'
import { drivers } from '../../src/race/roster.js'

const base = new URL(process.env.URL || 'http://127.0.0.1:5173')
assert.ok(['localhost', '127.0.0.1'].includes(base.hostname), 'Use a disposable local room')
const browser = await chromium.launch({
  channel: process.env.CHANNEL || 'chrome',
  args: [
    '--enable-gpu',
    '--enable-unsafe-swiftshader',
    '--ignore-gpu-blocklist',
    '--disable-background-timer-throttling',
    '--disable-backgrounding-occluded-windows',
    '--disable-renderer-backgrounding',
  ],
})
const errors = []
const layoutIssues = []
const sockets = []
const desktop = { width: 1280, height: 720 }
const portrait = { width: 320, height: 568 }
const landscape = { width: 568, height: 320 }
const button = (p, a) => p.locator(`[data-a="${a}"]`).first()
const see = (p, selector, text) => p.locator(selector).filter({ hasText: text }).first().waitFor()
const shot = (page, name) =>
  page.screenshot({
    path: `test-results/players/${name}.jpg`,
    scale: 'css',
    quality: 90,
    mask: [page.locator('.invite b')],
    maskColor: '#253243',
  })

async function open(phone, code = '') {
  const page = await browser.newPage({
    viewport: phone ? portrait : desktop,
    deviceScaleFactor: Number(process.env.GAME_TEST_DPR || 1),
    isMobile: phone,
    hasTouch: phone,
  })
  page.setDefaultTimeout(22000)
  page.on('pageerror', (e) => errors.push(e.message))
  let state, seat, poweredRelease
  page.on('websocket', (ws) => {
    let held = false
    ws.on('framesent', ({ payload }) => {
      if (poweredRelease || state?.phase !== 'race') return
      const input = JSON.parse(payload)
      if (input.type !== 'input') return
      if (held && !input.clutch) poweredRelease = !input.red && input.gas > 0.06
      held = input.clutch && input.gas > 0.06
    })
    ws.on('framereceived', ({ payload }) => {
      const msg = JSON.parse(payload)
      if (msg.type === 'lobby') seat = msg.you
      if (msg.type === 'race') state = msg
    })
  })
  await page.addInitScript(() => {
    // Defer sending the real resume request long enough to inspect the other
    // driver's screen. Never change a received packet or the game clock.
    window.WebSocket = class extends WebSocket {
      constructor(...args) {
        super(...args)
        if (new URL(this.url).pathname === '/race') window.link = this
      }
      send(body) {
        if (window.deferResume && JSON.parse(body).type === 'resume') {
          window.release = () => {
            window.release = null
            // Taking a screenshot can outlast one handshake attempt. Let
            // the normal retry through if this transport has been retired.
            window.deferResume = false
            if (this.readyState === WebSocket.OPEN) super.send(body)
          }
        } else super.send(body)
      }
    }
  })
  // Keep both software-rendered views responsive without changing the HUD,
  // room layout, viewport, race clock or input cadence.
  await page.addInitScript(() => localStorage.setItem('rgp1-performance', '1'))
  if (code) await namedDriver(page, 'Casey')
  else await returningDriver(page, 'Riley')
  await page.goto(base.origin + (code ? '/?room=' + code : '/'))
  await page.locator('#sheet').waitFor()
  await page.evaluate(async () => {
    await document.fonts.ready
    window.notices = []
    const status = document.getElementById('toast')
    new MutationObserver(() => {
      if (status.textContent) window.notices.push(status.textContent)
    }).observe(status, { childList: true })
  })
  const press = (a) => (phone ? button(page, a).tap() : button(page, a).click())
  return {
    page,
    press,
    get state() {
      return state
    },
    get car() {
      return state.cars.find((c) => c.id === seat)
    },
    get host() {
      return state.host === seat
    },
    get poweredRelease() {
      return poweredRelease
    },
  }
}

async function checkRoom(p, count, ai, owner) {
  await see(p, '#room-count b', count + (count === 1 ? ' player' : ' players') + ' connected')
  await see(p, '#room-count span', new RegExp('^' + ai + ' AI at start$'))
  await p.getByRole('button', { name: /copy invite/i }).waitFor()
  const list = p.getByRole('list', { name: 'Connected players' })
  assert.equal(await list.count(), 1)
  assert.equal(await list.getByRole('listitem').count(), count)
  assert.equal(await button(p, 'start').count(), +owner)
  assert.equal(await button(p, 'fill').isEnabled(), owner)
  assert.equal(await list.getByText(/You · /).count(), 1)
  await see(p, '.roster > div:first-child small', owner ? 'You · Host' : 'Player · Host')
  if (!owner) await see(p, '.roster small', 'You · Ready')
  await checkFit(p)
}

// Exercise the real scroll container and measure the actions after the fonts settle.
async function roomLayout(page, wide) {
  const result = await page.locator('#sheet').evaluate(async (sheet, wide) => {
    await document.fonts.ready
    sheet.scrollTop = 0
    const rect = (el) => el.getBoundingClientRect()
    const bounds = rect(sheet)
    const invite = rect(sheet.querySelector('.invite'))
    const count = rect(sheet.querySelector('#room-count'))
    const list = rect(sheet.querySelector('.roster'))
    const hint = rect(sheet.querySelector('.room-hint'))
    const options = rect(sheet.querySelector('.roomopts'))
    const actions = [...sheet.querySelectorAll('button')]
    const positions = actions.map((button) => [button.dataset.a, rect(button).x, rect(button).y])
    const failures = []
    const obstacles = [
      ...document.querySelectorAll(
        'header button, footer .driver, #toast:not(:empty), .pad-guide:not([hidden])',
      ),
    ].map(rect)
    if (wide) {
      if (count.left <= innerWidth / 2 || list.left <= innerWidth / 2 || hint.left <= innerWidth / 2)
        failures.push('status must be on the right')
      if (actions.some((button) => rect(button).right >= innerWidth / 2))
        failures.push('controls must stay on the left')
      if (hint.bottom >= rect(document.querySelector('footer .driver')).top)
        failures.push('status must clear the driver footer')
    } else if (count.top < invite.bottom || count.top > invite.bottom + 24 || hint.bottom > options.top) {
      failures.push('status must follow the invite and precede the settings')
    }
    if (count.bottom > list.top || list.bottom > hint.top) failures.push('overlapping room status')
    for (const el of sheet.querySelectorAll('button, #room-count, .roster > div, .room-hint')) {
      if (!wide) el.scrollIntoView({ block: 'nearest' })
      const r = rect(el)
      // The skewed command background extends past its button at both ends.
      const edge = el.matches('.cmd')
        ? (Math.abs(new DOMMatrix(getComputedStyle(el, '::before').transform).c) * r.height) / 2
        : 0
      if (
        r.top < Math.max(bounds.top, 0) - 1 ||
        r.bottom > Math.min(bounds.bottom, innerHeight) + 1 ||
        r.left < 0 ||
        r.right > innerWidth ||
        (el.matches('button') && (r.left - edge < bounds.left || r.right + edge > bounds.right)) ||
        el.scrollWidth > el.clientWidth + edge + 1 ||
        obstacles.some((o) => r.top < o.bottom && r.bottom > o.top && r.left < o.right && r.right > o.left)
      )
        failures.push(el.dataset.a || el.className || el.id || el.getAttribute('role'))
    }
    sheet.scrollTop = 0
    return { positions, failures }
  }, wide)
  assert.deepEqual(result.failures, [], JSON.stringify(page.viewportSize()))
  await checkFit(page)
  return result.positions
}

async function desktopPositions(page) {
  const positions = []
  for (const [width, height] of [
    [960, 640],
    [1152, 720],
    [1440, 900],
    [1920, 1080],
    [1280, 720],
  ]) {
    await page.setViewportSize({ width, height })
    positions.push(await roomLayout(page, true))
  }
  return positions
}

// A guest has no active race settings between Copy invite and Garage. Use
// the real D-pad path to check that the names in between are still readable.
async function readRosterWithPad(page) {
  await button(page, 'copy').focus()
  await pad(page)
  const result = await page.evaluate(async () => {
    await document.fonts.ready
    const device = navigator.getGamepads()[1]
    const frame = () => new Promise(requestAnimationFrame)
    const tap = async (index) => {
      for (const pressed of [true, false]) {
        device.buttons[index] = { pressed, value: +pressed }
        await frame()
      }
      await frame()
    }
    const sheet = document.getElementById('sheet')
    const visible = new Set()
    const controls = []
    await frame()
    await tap(14) // Wake navigation without leaving the single invite button.
    for (let i = 0; i < 8; i++) {
      const bounds = sheet.getBoundingClientRect()
      for (const item of sheet.querySelectorAll('[role="listitem"]')) {
        const r = item.getBoundingClientRect()
        if (
          r.top >= bounds.top &&
          r.bottom <= bounds.bottom &&
          item.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2))
        )
          visible.add(item)
      }
      const action = document.activeElement.dataset.a
      if (action) controls.push(action)
      if (action === 'garage') break
      await tap(13)
    }
    device.connected = false
    await frame()
    return { seen: visible.size, controls }
  })
  assert.deepEqual(result, { seen: 8, controls: ['copy', 'garage'] })
}

async function checkFit(p) {
  const issues = await p.evaluate(() => {
    const issues = []
    const items =
      '#sheet, .roster > div, .roomopts, .classification > div, .timing-row, .other-players, #board, #qualifying-result section'
    for (const el of document.querySelectorAll(items)) {
      if (!el.clientWidth) continue
      const r = el.getBoundingClientRect()
      if (
        el.scrollWidth > el.clientWidth + 1 ||
        r.left < -1 ||
        r.right > innerWidth + 1 ||
        (el.matches('#qualifying-result section') && (r.top < 0 || r.bottom > innerHeight))
      )
        issues.push([el.className || el.id, el.clientWidth, el.scrollWidth, r.top, r.bottom])
    }
    const rect = (el) => el?.getBoundingClientRect()
    const board = rect(document.querySelector('#board'))
    for (const el of document.querySelectorAll(
      '.race-tools, #mirror, #touch button, #routecue, #signal .lamps, #toast:not(:empty)',
    )) {
      const r = rect(el)
      if (
        board?.width &&
        r.width &&
        getComputedStyle(el).visibility !== 'hidden' &&
        r.left < board.right &&
        r.top < board.bottom &&
        r.right > board.left &&
        r.bottom > board.top
      )
        issues.push([
          'board overlap',
          el.id || el.className || el.dataset.key,
          board.right,
          board.bottom,
          r.left,
          r.top,
        ])
    }
    if (/returnKey|[0-9a-f]{8}-[0-9a-f-]{27}/i.test(document.querySelector('#app').innerHTML))
      issues.push('exposed id')
    return issues
  })
  if (issues.length) layoutIssues.push({ size: p.viewportSize(), issues })
}

async function startRoom() {
  const owner = await open(false)
  await owner.press('multi')
  await owner.press('create')
  const code = await owner.page.locator('.invite b').textContent()
  await checkRoom(owner.page, 1, 7, true)
  return { owner, code }
}

async function freeze(driver) {
  await driver.page.evaluate(() => {
    window.deferResume = true
    window.hold = true
    window.drive?.({})
    window.link.close(4001)
  })
  await driver.page.waitForFunction(() => !!window.release)
  return async () => {
    await driver.page.evaluate(() => window.release())
    await see(driver.page, '#toast', 'Reconnected')
    // The replacement transport must receive a snapshot and the rebound
    // gamepad must sample neutral before supplying steering or throttle.
    await driver.page.evaluate(async () => {
      await new Promise(requestAnimationFrame)
      window.hold = false
    })
  }
}

async function fillSeats(code) {
  for (let i = 0; i < 6; i++) {
    const ws = new WebSocket('ws://' + base.host + '/race')
    sockets.push(ws)
    await once(ws, 'open')
    ws.send(JSON.stringify({ type: 'join', code, driver: 17 + (i % 5) }))
    const [raw] = await once(ws, 'message')
    assert.equal(JSON.parse(raw).type, 'lobby')
  }
}

async function quick() {
  const { owner, code } = await startRoom()
  const host = owner.page
  await shot(host, 'alone')
  const positions = await desktopPositions(host)
  await owner.press('fill')
  await checkRoom(host, 1, 0, true)
  await see(host, '.room-hint', 'second player')
  await owner.press('fill')
  const visitor = await open(true, code)
  const guest = visitor.page
  await visitor.press('join')
  await see(host, '#toast', 'Casey joined')
  await checkRoom(host, 2, 6, true)
  await checkRoom(guest, 2, 6, false)
  await Promise.all([shot(host, 'host-joined'), shot(guest, 'guest-joined')])
  assert.deepEqual(await desktopPositions(host), positions)
  await owner.press('qualifying-one')
  await see(guest, '.room-hint', 'start qualifying')
  await owner.press('qualifying-off')
  await owner.press('fill')
  await checkRoom(host, 2, 0, true)
  await checkRoom(guest, 2, 0, false)
  await visitor.press('garage')
  await visitor.press('team-next')
  await visitor.press('save')
  await see(host, '.roster > div', /ANT\s+Casey/)
  await shot(host, 'human-only')
  await guest.setViewportSize(landscape)
  await checkRoom(guest, 2, 0, false)
  await shot(guest, 'guest-landscape')
  assert.deepEqual(await host.evaluate(() => window.notices), ['Casey joined'])
  await owner.press('fill')
  await fillSeats(code)
  await checkRoom(host, 8, 0, true)
  assert.deepEqual(await desktopPositions(host), positions)
  await shot(host, 'host-full')
  // At 1280 × 720 the Hard description gains a line when AI return.
  await owner.press('difficulty-hard')
  await host.locator('[data-a="difficulty-hard"][aria-pressed="true"]').waitFor()
  await owner.press('qualifying-one')
  await host.locator('.qualifying-rules').waitFor()
  // Settings appear immediately. Server confirmation replaces the sheet
  // and enables Start. Measure the confirmed controls in both layouts.
  await host.locator('[data-a="start"]:enabled').waitFor()
  const hard = await roomLayout(host, true)
  await guest.locator('.qualifying-rules').waitFor()
  await readRosterWithPad(guest)
  for (const ws of sockets.splice(0)) ws.close(1000)
  await checkRoom(host, 2, 6, true)
  assert.deepEqual(await roomLayout(host, true), hard)
  await owner.press('qualifying-off')
  await host.locator('.qualifying-rules').waitFor({ state: 'detached' })
  await owner.press('difficulty-intermediate')
  await host.locator('[data-a="difficulty-intermediate"][aria-pressed="true"]').waitFor()
  await host.locator('[data-a="start"]:enabled').waitFor()
  assert.deepEqual(await desktopPositions(host), positions)
  await owner.press('fill')
  await checkRoom(guest, 2, 0, false)
  await owner.press('back')
  await see(guest, '#toast', /Riley left.*now host/)
  await checkRoom(guest, 1, 0, true)
  await shot(guest, 'new-host')
  await host.goto(base.origin + '/?room=' + code)
  await owner.press('join')
  await checkRoom(guest, 2, 0, true)
  await checkRoom(host, 2, 0, false)
  console.log(
    'Two local clients, lone host, AI on/off, selection, no duplicate notices and host transfer passed',
  )
  await visitor.press('fill')
  await guest.setViewportSize(portrait)
  await fillSeats(code)
  await checkRoom(guest, 8, 0, true)
  await checkRoom(host, 8, 0, false)
  await roomLayout(host, true)
  for (const [width, height] of [
    [959, 640],
    [600, 620],
    [480, 499],
    [480, 500],
    [480, 501],
    [576, 600],
    [768, 1024],
    [740, 360],
    [568, 320],
    [390, 844],
    [320, 568],
  ]) {
    await guest.setViewportSize({ width, height })
    await roomLayout(guest, false)
  }
  console.log('Stable desktop controls at 1, 2, 8 and 2 seats and scrollable compact rooms passed')
  // Difficulty also changes human driving, so the host keeps the choice without AI.
  assert.equal(await guest.locator('.difficulty button').count(), 3)
  await Promise.all([shot(host, 'full-room'), shot(guest, 'phone-full-room')])
  // Jump on the first red snapshot, independent of how long the two
  // renderers need to paint the grid. Still require both views to show +5.
  const jumper = sockets[0]
  const jump = (raw) => {
    const state = JSON.parse(raw)
    if (state.type !== 'race') return
    jumper.off('message', jump)
    assert.ok(state.tick < 0)
    for (const clutch of [true, false])
      jumper.send(JSON.stringify({ type: 'input', gas: 1, clutch, red: true }))
  }
  jumper.on('message', jump)
  await visitor.press('start')
  await host.locator('#tags .player:nth-of-type(7)').waitFor({ state: 'attached' })
  await guest.locator('#board .other-players').waitFor()
  for (const p of [host, guest]) {
    await see(p, '.timing-row', /BOR\s+Player\s*\+5 s/).catch(async (error) => {
      console.error('Board after jump', await p.locator('#board').textContent())
      console.error(
        'Roster tags and penalties',
        owner.state.cars.map((c) => [drivers[c.driver].tag, c.penalty]),
      )
      throw error
    })
    assert.equal(await p.locator('.timing-row').count(), 4)
    assert.equal(await p.locator('.other-players div').count(), 4)
    await checkFit(p)
  }
  await Promise.all([shot(host, 'full-grid'), shot(guest, 'phone-grid')])
  const resume = await freeze(visitor)
  await see(host, '.timing-row', /ANT\s+AI sub/)
  await see(host, '.timing-row .who', 'Casey')
  await see(host, '#tags text', 'ANT AI')
  assert.equal(owner.host, true)
  await shot(host, 'takeover')
  await resume()
  await see(host, '.timing-row', /ANT\s+Player/)
  assert.equal(owner.host, false)
  await host.getByRole('img', { name: 'Casey · Player' }).waitFor()
  await host.keyboard.press('h')
  await host.locator('#board').waitFor({ state: 'hidden' })
  assert.equal(await host.locator('.track-map').isVisible(), false)
  await host.keyboard.press('h')
  await host.locator('#board').waitFor()
  await guest.setViewportSize(landscape)
  await shot(guest, 'full-landscape')
  await checkFit(guest)
  await shot(host, 'restored')
  console.log(
    'Full human grid, extra positions, map, substitute and returning host, minimal HUD and rotation passed',
  )
  await Promise.all([guest.close(), host.close()])
  sockets.forEach((ws) => ws.close(1000))
}

async function headToHead() {
  const { owner, code } = await startRoom()
  const visitor = await open(true, code)
  const { page: host } = owner,
    { page: guest } = visitor
  await owner.press('fill')
  await owner.press('garage')
  await owner.press('team-next')
  await visitor.press('join')
  await see(host, '#toast', 'Casey joined')
  await see(host, '.garage .stepper', 'Mercedes')
  await owner.press('back')
  await checkRoom(host, 2, 0, true)
  await see(host, '.roster > div', /LEC\s+Riley/)
  await checkRoom(guest, 2, 0, false)
  await guest.setViewportSize(landscape)
  const cdp = await guest.context().newCDPSession(guest)
  const touch = (type, touchPoints) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints })
  await owner.press('start')
  await host.locator('.lamps').waitFor()
  await guest.locator('.lamps').waitFor()
  const point = async (key, id) => {
    const { x, y, width, height } = await guest.locator(`[data-key="${key}"]`).boundingBox()
    return { x: x + width / 2, y: y + height / 2, id }
  }
  const clutch = await point('clutch', 1),
    gas = await point('gas', 2)
  await host.keyboard.down('Shift')
  await host.keyboard.down('w')
  await touch('touchStart', [clutch])
  await touch('touchStart', [clutch, gas])
  for (const p of [host, guest]) {
    await see(p, '#signal', /Hold .*Release at lights-out/)
    assert.equal(await p.locator('.timing-row').count(), 2)
    assert.equal(await p.locator('#dots circle').count(), 2)
    await see(p, '.highlight .identity', 'You')
    await see(p, '.timing-row:not(.highlight) .identity', 'Player')
    await checkFit(p)
  }
  await Promise.all([shot(guest, 'touch-start'), shot(host, 'keyboard-start')])
  await Promise.all([
    see(host, '#signal b', 'GO').then(() => host.keyboard.up('Shift')),
    see(guest, '#signal b', 'GO').then(async () => {
      // CDP lifts all contacts in touchStart order. Keep the throttle
      // down after releasing the clutch by touching it again immediately.
      await touch('touchEnd', [])
      await touch('touchStart', [gas])
    }),
  ])
  for (const driver of [owner, visitor]) {
    await driver.page.waitForFunction(() => Number(document.getElementById('speed').textContent) > 20)
    assert.equal(driver.poweredRelease, true)
    assert.equal(driver.car.penalty, 0)
    assert.equal(driver.car.bot, false)
    assert.equal(driver.state.cars.length, 2)
  }
  await host.keyboard.up('w')
  await touch('touchEnd', [])
  await shot(guest, 'touch-running')
  await checkFit(guest)
  const resume = await freeze(visitor)
  await see(host, '.timing-row', /HAM\s+AI sub/)
  await host.getByRole('img', { name: 'Casey · AI sub' }).waitFor()
  const substitute = owner.state.cars.find((c) => c.id === visitor.car.id)
  assert.ok(owner.state.tick > 0 && substitute.bot && substitute.v > 0)
  await shot(host, 'moving-sub')
  await resume()
  await see(host, '.timing-row', /HAM\s+Player/)
  await host.getByRole('img', { name: 'Casey · Player' }).waitFor()
  assert.equal(visitor.car.bot, false)
  await checkFit(guest)
  await shot(host, 'moving-restored')
  await Promise.all([host.close(), guest.close()])
  console.log(
    'Human-only race, keyboard and touch clutch launches under power, moving substitute and return passed',
  )
}

// Use the same standard gamepad interface as the controller checks. Compute
// steering from public snapshots, then let the browser send every input.
async function pad(page) {
  await page.evaluate(() => {
    const buttons = Array.from({ length: 17 }, () => ({ pressed: false, value: 0 }))
    const device = {
      index: 1,
      id: 'Standard',
      mapping: 'standard',
      connected: true,
      axes: [0, 0, 0, 0],
      buttons,
    }
    Object.defineProperty(navigator, 'getGamepads', { value: () => [null, device] })
    window.drive = ({ steer = 0, gas = 0, brake = 0, clutch = false, reset = false }) => {
      device.axes[0] = steer
      for (const [key, value] of [
        [0, +clutch],
        [6, brake],
        [7, gas],
        [2, +reset],
      ]) {
        buttons[key] = { value, pressed: value > 0.5 }
      }
    }
  })
}
async function follow(driver, margin) {
  const {
    page,
    state: { phase },
  } = driver
  const until = Date.now() + 210000
  const pedal = (n) => (n ? 0.035 + n * 0.965 : 0)
  let stopped = 0,
    invalid = false,
    previous = Date.now(),
    gap = 0
  while (driver.state.phase === phase && !driver.car.finish && !driver.state.done) {
    assert.ok(Date.now() < until, phase + ' driver timed out')
    const car = driver.car
    const now = Date.now()
    gap = Math.max(gap, now - previous)
    previous = now
    if (phase === 'qualifying' && car.invalid && !invalid) {
      console.log('Invalid qualifying lap', { s: car.s, d: car.d, speed: car.v, hits: car.hits, gap })
      invalid = true
    }
    const traffic = phase === 'qualifying' ? [] : driver.state.cars.filter((c) => c !== car && !c.finish)
    const input = botInput(car, traffic, 0.05)
    const safe = botInput({ ...car, v: car.v * margin }, traffic, 0.08)
    let lo = -1,
      hi = 1
    for (let n = 0; n < 16; n++) {
      const mid = (lo + hi) / 2
      if (steeringAxis(mid) < input.steer) lo = mid
      else hi = mid
    }
    stopped = car.start === 'away' && car.v < 2 && !car.repair ? stopped + 1 : 0
    await page.evaluate(
      async (values) => {
        window.drive(window.hold ? {} : values)
        await new Promise(requestAnimationFrame)
      },
      {
        steer: hi,
        gas: pedal(Math.min(input.gas, safe.gas)),
        brake: pedal(Math.max(input.brake, safe.brake)),
        reset: stopped === 40,
      },
    )
  }
  console.log(drivers[driver.car.driver].tag, phase, 'longest control interval in ms', gap)
  await page.evaluate(() => window.drive({}))
}
async function sheet(driver, name) {
  const { page: p, state, car } = driver
  const rows = p.locator('.classification > div')
  assert.equal(await rows.count(), 8)
  for (const current of state.cars) {
    const row = rows.filter({ hasText: current.name || drivers[current.driver].name })
    const label = await row.locator('.identity').textContent()
    assert.equal(label, current.id === car.id ? 'You' : current.bot ? 'AI' : 'Player')
    if (state.phase === 'lineup') assert.equal(await row.locator('b').textContent(), String(current.i + 1))
  }
  await shot(p, name)
  await checkFit(p)
}
async function weekend() {
  const { owner, code } = await startRoom()
  const visitor = await open(true, code)
  const { page: host } = owner,
    { page: guest } = visitor
  await owner.press('difficulty-beginner')
  await owner.press('qualifying-one')
  await visitor.press('join')
  await checkRoom(host, 2, 6, true)
  await checkRoom(guest, 2, 6, false)
  await Promise.all([pad(host), pad(guest)])
  await owner.press('start')
  await Promise.all([host, guest].map((p) => see(p, '#board', 'Qualifying')))
  const flying = follow(visitor, 1.1)
  await host.keyboard.down('s')
  for (const p of [host, guest]) {
    assert.equal(await p.locator('#dots circle').count(), 1)
    assert.equal(await p.locator('#tags text').count(), 0)
  }
  await shot(guest, 'isolated')
  await host.locator('#qualifying-result h1').filter({ hasText: 'No time' }).waitFor({ timeout: 45000 })
  await host.keyboard.up('s')
  await sheet(owner, 'qualifying')
  // Interrupt on the long back straight. Disconnecting just when the host
  // stops can take away the visitor's steering partway through a bend.
  const limit = Date.now() + 140000
  while (visitor.state.phase === 'qualifying' && !visitor.car.finish && visitor.car.s < 4150) {
    assert.ok(Date.now() < limit, 'Driver did not reach the back straight')
    await guest.waitForTimeout(50)
  }
  assert.ok(visitor.car.s >= 4150 && visitor.car.s < 4600)
  console.log('Interrupting guest on the straight at', visitor.car.s, 'm')
  const resume = await freeze(visitor)
  await see(host, '.classification > div', /Casey\s+Player · Offline\s*Stopped/)
  await shot(host, 'offline')
  await resume()
  await see(host, '.classification > div', /Casey\s+Player\s*On track/)
  console.log('Isolated qualifying, driver offline and driving again on the same seat passed')
  await flying
  await Promise.all(
    [host, guest].map((p) =>
      p.locator('#qualifying-result').filter({ hasText: 'Starting grid' }).waitFor({ timeout: 180000 }),
    ),
  )
  console.log(
    'Grid from the server',
    owner.state.cars.map(({ driver, qualifying }) => [drivers[driver].tag, qualifying]),
  )
  assert.equal(owner.car.i, 7)
  assert.ok(visitor.car.i < owner.car.i && visitor.car.qualifying.time)
  assert.ok(owner.host && !visitor.host)
  await Promise.all([sheet(owner, 'grid'), sheet(visitor, 'grid-phone')])
  await guest.setViewportSize(landscape)
  await sheet(visitor, 'grid-landscape')
  console.log(
    'Same reordered grid in both browsers. Host P8, guest P' + (visitor.car.i + 1),
    'flying lap',
    visitor.car.qualifying.time,
  )
  await Promise.all([host, guest].map((p) => p.locator('.lamps').waitFor()))
  const launch = async (driver) => {
    const p = driver.page
    await p.evaluate(() => window.drive({ clutch: true, gas: 1 }))
    await see(p, '#signal', /Hold .*Release at lights-out/)
    await see(p, '#signal b', 'GO')
    await p.evaluate(() => window.drive({ gas: 1 }))
    await follow(driver, driver === owner ? 1.19 : 1.1)
  }
  const racing = Promise.all([launch(owner), launch(visitor)])
  await see(host, '.other-players', /HAM Player/)
  await see(guest, '.other-players', /LEC Player/)
  await see(host, '#tags text', 'HAM')
  await shot(host, 'outside-four')
  await shot(guest, 'outside-four-landscape')
  await guest.setViewportSize(portrait)
  await host.waitForFunction(() => Number(document.querySelector('#speed').textContent) > 60)
  await shot(guest, 'outside-four-phone')
  await checkFit(guest)
  await shot(host, 'on-track')
  await checkFit(host)
  await host.waitForFunction(
    () => Number(document.querySelector('#timer')?.textContent.split(':')[1]) >= 45,
    null,
    {
      timeout: 75000,
    },
  )
  await shot(host, 'mid-race')
  await host.getByRole('img', { name: 'Finished' }).first().waitFor({ timeout: 190000 })
  await shot(host, 'flag')
  await racing
  await Promise.all([host, guest].map((p) => p.locator('.results').waitFor({ timeout: 85000 })))
  await Promise.all([sheet(owner, 'results'), sheet(visitor, 'results-phone')])
  assert.deepEqual(owner.state.cars, visitor.state.cars)
  for (const driver of [owner, visitor]) {
    const { finish, penalty, reaction, driver: index } = driver.car
    assert.equal(driver.poweredRelease, true)
    assert.ok(finish > 90 && penalty === 0 && reaction !== null)
    console.log(drivers[index].name, { finish, penalty, reaction })
  }
  await guest.setViewportSize(landscape)
  await sheet(visitor, 'results-landscape')
  if (process.env.EXIT_AT_RESULTS === '1') {
    await visitor.press('exit')
    await host.waitForFunction(() => document.querySelector('.results') !== null)
    // The server rebroadcasts when the guest leaves the results screen.
    const until = Date.now() + 5000
    while (!owner.state.cars.find((c) => c.driver === visitor.car.driver).bot && Date.now() < until)
      await host.waitForTimeout(30)
    const departed = owner.state.cars.find((c) => c.driver === visitor.car.driver)
    assert.ok(departed.bot && departed.resultBot === false)
    await see(host, '.results .classification > div', /Casey\s+Player/)
    await shot(host, 'departed-finisher')
    await owner.press('again')
    await checkRoom(host, 1, 7, true)
    console.log('Departed finisher still classified as Player. Lobby projected seven opponents.')
    return
  }
  await owner.press('again')
  await checkRoom(host, 2, 6, true)
  await checkRoom(guest, 2, 6, false)
  assert.equal(await host.locator('#toast').textContent(), '')
  await shot(host, 'rematch')
  await visitor.press('back')
  await see(host, '#toast', 'Casey left')
  await checkRoom(host, 1, 7, true)
  console.log('Matching classification, zero penalties, same host, rematch and departure passed')
}

try {
  if (process.env.WEEKEND === '1') await weekend()
  else {
    await quick()
    await headToHead()
  }
  assert.deepEqual(errors, [])
  assert.deepEqual(layoutIssues, [])
} finally {
  sockets.forEach((ws) => ws.terminate())
  await browser.close()
}
