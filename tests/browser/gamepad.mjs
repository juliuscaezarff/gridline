// Only emulate the browser Gamepad API. All navigation goes through real
// animation frames and button handlers, with no access to the game state.
import { namedDriver } from '../support/returning-driver.mjs'
import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { steeringAxis } from '../../src/ui/controls.js'
import { stickTurn } from '../support/beginner-driver.js'
import { TURNS, sample } from '../../src/circuit/track.js'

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
async function capture(page, name) {
  await page.screenshot({ path: 'test-results/controller/' + name + '.jpg', quality: 90 })
}
async function open(
  phone = false,
  id = 'DualSense Wireless Controller (STANDARD GAMEPAD Vendor: 054c Product: 0ce6)',
  clutch = 'Cross',
) {
  const page = await browser.newPage({
    viewport: phone ? { width: 390, height: 844 } : { width: 1180, height: 680 },
    isMobile: phone,
    hasTouch: phone,
  })
  page.on('pageerror', (e) => errors.push(e.message))
  page.setDefaultTimeout(24000)
  await page.addInitScript((id) => {
    const pad = {
      id,
      index: 1,
      mapping: 'standard',
      connected: true,
      axes: [0, 0, 0, 0],
      buttons: Array.from({ length: 18 }, () => ({ pressed: false, value: 0 })),
    }
    const buttons = {
      cross: 0,
      circle: 1,
      square: 2,
      triangle: 3,
      L1: 4,
      R1: 5,
      L2: 6,
      R2: 7,
      options: 9,
      up: 12,
      down: 13,
      left: 14,
      right: 15,
    }
    const axes = { x: 0, y: 1, glance: 2, tilt: 3 }
    let denied = false
    Object.defineProperty(navigator, 'getGamepads', {
      value() {
        if (denied) throw new DOMException('Gamepad API disabled', 'SecurityError')
        return [null, pad.connected ? pad : null, null, null]
      },
    })
    window.controllerInput = (values) => {
      for (const [key, value] of Object.entries(values)) {
        if (key === 'id') pad.id = value
        else if (key === 'connected') pad.connected = value
        else if (key === 'denied') denied = value
        else if (key in axes) pad.axes[axes[key]] = value
        else if (key in buttons) pad.buttons[buttons[key]] = { value, pressed: value > 0.5 }
        else throw Error('Unknown button ' + key)
      }
    }
  }, id)
  const set = (values, frames = 2) =>
    page.evaluate(
      async ([values, frames]) => {
        window.controllerInput(values)
        for (let i = 0; i < frames; i++) await new Promise(requestAnimationFrame)
      },
      [values, frames],
    )
  // Release inside the same browser task. A slow Playwright round trip
  // between press and release can otherwise look like a deliberate hold.
  const tap = (...names) =>
    page.evaluate(async (names) => {
      for (const name of names) {
        const key = name.replace(/^-/, '')
        window.controllerInput({ [key]: name.startsWith('-') ? -1 : 1 })
        await new Promise(requestAnimationFrame)
        window.controllerInput({ [key]: 0 })
        await new Promise(requestAnimationFrame)
        await new Promise(requestAnimationFrame)
      }
    }, names)
  const moveTo = async (name, direction = 'down') => {
    for (let i = 0; i < 20; i++) {
      if (
        await page.evaluate((target) => {
          const { a, padStep } = document.activeElement.dataset
          return (a || padStep) === target
        }, name)
      )
        break
      await tap(direction)
    }
    await focused(name)
  }
  const focused = async (name) => {
    const current = await page.evaluate(() => {
      const el = document.activeElement
      const target = el.closest('[data-pad-choice]') || el
      const r = el.getBoundingClientRect()
      const top = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)
      return {
        action: el.dataset.a || el.dataset.padStep || el.dataset.letter || el.id || el.textContent.trim(),
        visible: el.contains(top),
        outline: getComputedStyle(target, el.matches('.cmd,.mode') ? '::before' : null).outlineColor,
      }
    })
    assert.equal(current.action, name)
    assert.ok(current.visible, name + ' must be in view and unobstructed')
    assert.equal(current.outline, 'rgb(254, 199, 92)')
  }
  const visible = (selector, text) => page.locator(selector).filter({ hasText: text }).waitFor()
  const speed = (min, max = Infinity) =>
    page.waitForFunction(
      ([min, max]) => {
        const v = Number(document.querySelector('#speed')?.textContent)
        return v >= min && v <= max
      },
      [min, max],
    )
  await namedDriver(page, phone ? 'Rocket' : 'Apex Pilot')
  await page.goto(base)
  await page.locator('.briefing').waitFor()
  await page.evaluate(() => document.fonts.ready)
  await page.locator('.pad-guide').waitFor()
  await focused('briefing-next')
  await visible('.pad-guide', /Skip/)
  assert.equal(await page.locator('[data-hint="clutch"]').first().textContent(), clutch)
  if (phone) {
    await tap('circle')
    await focused('single')
  }
  return { page, tap, set, focused, moveTo, visible, speed }
}

async function garage({ page, tap, set, focused, moveTo, visible }) {
  const loading = Promise.withResolvers()
  await page.route('**/sky.jpg', async (route) => {
    await loading.promise
    await route.continue()
  })
  await capture(page, 'home')
  await tap('y')
  await focused('multi')
  await set({ y: 0.09 })
  await tap('down')
  await set({ cross: 1 }, 6)
  await focused('team')
  await set({ cross: 0 })
  await tap('up')
  await focused('inspect')
  await tap('cross', 'options')
  await focused('Cancel')
  await tap('circle')
  await focused('inspect')
  await tap('cross')
  loading.resolve()
  await page.locator('[data-a="view-Car"]:focus').waitFor()
  await focused('view-Car')
  await tap('right', 'cross')
  await page.locator('[data-a="view-Nose"][aria-pressed="true"]').waitFor()
  await set({ glance: 0.7, tilt: 0.25, R2: 0.45 }, 5)
  await set({ glance: 0, tilt: 0, R2: 0 })
  await capture(page, 'inspect')
  assert.match(await page.locator('#world').getAttribute('aria-label'), /right stick.*L2 and R2/)
  await tap('options')
  await focused('view-Nose')
  await tap('circle')
  for (const [key, label] of [
    ['team', /Mercedes/],
    ['driver', /Kimi Antonelli/],
    ['setup', /High downforce/],
    ['bias', /58.0% front/],
  ]) {
    await focused(key)
    await tap('right')
    await visible('#sheet', label)
    await focused(key)
    await tap('down')
  }
  await focused('transmission-auto')
  await tap('right')
  await focused('transmission-manual')
  await page.locator('[data-a="transmission-manual"][aria-pressed="true"]').waitFor()
  await capture(page, 'garage')
  await moveTo('save')
  await tap('cross')
  await visible('.home footer', /Kimi Antonelli/)
  await focused('single')
  console.log('Stick, D-pad, car inspection, team, seat, setup, brake balance and manual gearbox passed')
}

async function manual({ page, tap, set, focused, moveTo, visible, speed }) {
  await set({ cross: 1 }, 6)
  await focused('laps-1')
  await set({ cross: 0 })
  await tap('right')
  await page.locator('[data-a="laps-3"].active').waitFor()
  await tap('down')
  await focused('difficulty-intermediate')
  await moveTo('go')
  await set({ R2: 1, cross: 1 }, 5)
  await visible('#signal', /Release Cross and R2/)
  await visible('#gearbox', 'MAN')
  await visible('#gear', 'N')
  await set({ cross: 0, R2: 0 })
  await set({ cross: 1, R2: 0.7 })
  await visible('#signal', /Release at lights-out/i)
  await set({ connected: false })
  await visible('#gear', 'N')
  await visible('#toast', 'Controller disconnected')
  await set({ connected: true, options: 1, R1: 1 }, 4)
  await visible('#signal', /Release Cross and R2/)
  assert.notEqual(await page.locator('#toast').textContent(), 'Controller disconnected')
  assert.equal(await page.locator('#overlay button,.penalty').count(), 0)
  await set({ options: 0, R1: 0, cross: 0, R2: 0 })
  await set({ cross: 1, R2: 0.72 })
  await page.getByLabel('5 red lights').waitFor()
  await capture(page, 'five-lights')
  await visible('#signal b', 'GO')
  await speed(0, 0)
  await set({ cross: 0, R2: 1 })
  await visible('#signal', /Reaction/)
  await speed(35)
  await set({ R1: 1 })
  await visible('#gear', /^2$/)
  await speed(80)
  assert.equal(await page.locator('#gear').textContent(), '2')
  assert.equal(await page.locator('.penalty,#board .highlight strong').count(), 0)
  await set({ R1: 0, R2: 0, L2: 0.8 })
  await capture(page, 'manual')
  // Wait for the safe downshift window even if the browser was slow to
  // capture the second-gear run and we reached the over-rev protection.
  await speed(0, 85)
  await set({ L1: 1 })
  await visible('#gear', /^1$/)
  await speed(0, 0)
  await set({ L2: 0, L1: 0, glance: -1 }, 7)
  await capture(page, 'glance')
  await set({ glance: 0 })
  await tap('triangle', 'up')
  await page.locator('#mirror').waitFor()
  await page.locator('#board').waitFor({ state: 'hidden' })
  await tap('up')
  await page.locator('#board').waitFor()
  await set({ options: 1 }, 6)
  await focused('resume')
  await set({ options: 0 })
  await tap('down', 'cross')
  await focused('eye-prev')
  await tap('right', 'cross', 'down', 'cross', 'down', 'cross')
  await visible('.cockpit-panel', /Solid/)
  await visible('.cockpit-panel', /High/)
  await visible('.cockpit-panel', /Wide/)
  await focused('pillar-next')
  await capture(page, 'settings')
  await tap('down', 'cross')
  await focused('mirror')
  await page.locator('#mirror').waitFor({ state: 'hidden' })
  await moveTo('performance')
  for (const [pressed, width] of [
    [true, 885],
    [false, 1180],
  ]) {
    await tap('cross')
    await focused('performance')
    await page.locator(`[data-a="performance"][aria-pressed="${pressed}"]`).waitFor()
    await page.waitForFunction((w) => document.querySelector('#world').width === w, width)
    await page.locator('#mirror').waitFor({ state: 'hidden' })
  }
  console.log('Controller toggled Performance twice with retained focus and mirror preference')
  await tap('down')
  await focused('racing-line')
  for (const enabled of [false, true]) {
    await tap('cross')
    await focused('racing-line')
    await page.locator(`[data-a="racing-line"][aria-pressed="${enabled}"]`).waitFor()
  }
  await tap('circle')
  await focused('resume')
  await tap('options')
  await page.locator('#overlay:empty').waitFor({ state: 'attached' })
  await set({ R2: 1 })
  await speed(10)
  await set({ R2: 0 })
  await tap('options')
  await moveTo('exit')
  await tap('cross')
  await focused('single')
  console.log(
    'Held Cross, trigger guard, unplugged clutch, reconnect, lights, manual shifts, braking, HUD, pause, settings, resume and exit passed',
  )
}

async function gearbox({ page, tap, focused, moveTo }, manual) {
  await moveTo('garage')
  await tap('cross')
  await focused('team')
  const wanted = manual ? 'transmission-manual' : 'transmission-auto'
  const selected = await page.locator('.transmission [aria-pressed="true"]').getAttribute('data-a')
  await moveTo(selected)
  if (selected !== wanted) await tap('right')
  await focused(wanted)
  await page.locator(`[data-a="${wanted}"][aria-pressed="true"]`).waitFor()
  await tap('options')
  await focused('single')
}

async function automatic(driver) {
  const { page, tap, set, visible, focused, moveTo, speed } = driver
  await gearbox(driver, false)
  await tap('cross')
  await moveTo('practice')
  await tap('cross')
  await visible('#gearbox', 'AUTO')
  // Free practice isolates a held trigger on resume without a grid lock.
  await tap('options')
  await focused('resume')
  await set({ R2: 1, options: 1 }, 7)
  await page.locator('#overlay:empty').waitFor({ state: 'attached' })
  assert.equal(await page.locator('#speed').textContent(), '0')
  assert.equal(await page.locator('#driving').evaluate((el) => el.style.transform), 'scaleX(0)')
  await set({ R2: 0, options: 0 })
  await page.evaluate(() => window.dispatchEvent(new Event('blur')))
  await set({ R2: 1, options: 1, square: 1 }, 6)
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  await set({}, 5)
  assert.equal(await page.locator('#speed').textContent(), '0')
  assert.equal(await page.locator('#overlay button,#signal span').count(), 0)
  await set({ R2: 0, options: 0, square: 0 })
  // At rest the throttle meter is exactly zero. Once moving it is smoothed
  // by the drivetrain, so check the exact unsmoothed input on the wire too.
  await set({ denied: true, R2: 1 }, 5)
  assert.equal(await page.locator('#driving').evaluate((el) => el.style.transform), 'scaleX(0)')
  await set({ denied: false }, 5)
  assert.equal(await page.locator('#driving').evaluate((el) => el.style.transform), 'scaleX(0)')
  await set({ R2: 0 })
  await set({ R2: 1 })
  await speed(150)
  assert.ok(Number(await page.locator('#gear').textContent()) >= 2)
  const before = Number(await page.locator('#speed').textContent())
  await set({ denied: true })
  await speed(0, before - 3)
  await set({ denied: false })
  await speed(0, before - 6)
  await set({ R2: 0, square: 1 })
  await visible('#signal', /Repairs/i)
  await visible('#grip', 'Rejoining')
  await set({ square: 0 })
  await speed(0, 0)
  await tap('options', 'circle', 'options')
  await moveTo('exit')
  await tap('cross')
  await focused('single')
  console.log('Focus loss, denied access, automatic driving and Square recovery passed')
}

async function help({ page, tap, focused }) {
  await tap('up')
  await focused('help')
  await tap('cross')
  await focused('help-pad')
  await page.getByText(/D-pad or left stick/).waitFor()
  await capture(page, 'controls')
  await tap('left')
  await focused('help-keys')
  await page.locator('#pad-tab[aria-selected="true"]').waitFor()
  await tap('cross')
  await page.locator('#keys-tab[aria-selected="true"]').waitFor()
  await page.getByText(/Tap a steering key/).waitFor()
  await tap('x')
  await focused('help-pad')
  await tap('cross')
  await page.locator('#pad-tab[aria-selected="true"]').waitFor()
  await tap('down')
  await focused('layout-auto')
  await tap('down')
  await focused('sheet')
  await tap('down')
  assert.ok(await page.locator('#sheet').evaluate((el) => el.scrollTop > 0))
  await tap('circle')
  await focused('single')
}

async function hardSettings(driver) {
  const { page, tap, set, focused, moveTo, visible, speed } = driver
  await tap('cross')
  await moveTo('difficulty-intermediate')
  await tap('right')
  await focused('difficulty-hard')
  await moveTo('practice')
  await tap('cross')
  await visible('#gearbox', 'AUTO')
  await tap('R1')
  await visible('#gear', /^1$/)
  await set({ R2: 1 })
  await speed(156)
  await visible('#gear', /^3$/)
  await set({ R2: 0, L2: 1 })
  await speed(0, 90)
  await visible('#gear', /^1$/)
  await set({ L2: 0 })
  await tap('options', 'down', 'cross')
  await visible('#line-hint', /Unavailable on Hard/)
  await focused('eye-prev')
  await tap('up')
  await focused('resume')
  await tap('up')
  await focused('performance')
  await tap('down', 'cross', 'options')
  await moveTo('exit')
  await tap('cross')
  await focused('single')
  // Select Manual in the Garage, then start a fresh setup on Hard.
  await gearbox(driver, true)
  await tap('cross')
  await page.locator('[data-a="difficulty-intermediate"][aria-pressed="true"]').waitFor()
  await moveTo('difficulty-intermediate')
  await tap('right')
  await focused('difficulty-hard')
  await tap('options')
  await visible('#gearbox', 'MAN')
  // L1 must not arm a start.
  await set({ L1: 1, R2: 0.72 })
  await visible('#signal', /Keep gas down.*Hold Cross/)
  await visible('#gear', 'N')
  await set({ L1: 0, cross: 1 })
  await visible('#signal', /Hold Cross.*Release at lights-out/i)
  await visible('#signal b', 'GO')
  await set({ cross: 0, R2: 1 })
  await speed(35)
  await tap('R1')
  await visible('#gear', /^2$/)
  await speed(60)
  await set({ R2: 0 })
  await tap('L1')
  await visible('#gear', /^1$/)
  assert.equal(await page.locator('.penalty,#board .highlight strong').count(), 0)
  // The Cross press that selects Restart cannot count as the new clutch tap.
  await tap('options')
  await moveTo('restart')
  await tap('cross')
  await visible('#signal', /Hold Cross.*R2/)
  await tap('cross')
  await visible('#signal', /Clutch ready.*Press R2 at GO/)
  await page.getByLabel('2 red lights').waitFor()
  await speed(0, 0)
  await set({ R2: 0.75 })
  await visible('.penalty', /Jump start.*\+5 s/)
  await speed(8)
  assert.ok(await page.locator('.lamps .lit').count())
  await set({ R2: 0 })
  await tap('options')
  await moveTo('exit')
  await tap('cross')
  await focused('single')
  await gearbox(driver, false)
  console.log('Hard keeps both gearboxes, skips the guide and penalizes early R2 after a Cross tap')
}

async function enterCode({ page, tap, focused, set }, code) {
  await tap('down', 'cross', 'down')
  await focused('code')
  await tap('cross', 'options')
  await focused('A')
  await tap('cross', 'circle')
  await focused('code')
  assert.equal(await page.locator('#code').inputValue(), '')
  await tap('cross')
  await focused('A')
  await capture(page, 'keypad')
  let previous = 0
  for (const letter of code) {
    const key = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789'.indexOf(letter)
    const dx = (key % 6) - (previous % 6)
    const dy = Math.floor(key / 6) - Math.floor(previous / 6)
    for (let y = 0; y < Math.abs(dy); y++) await tap(dy < 0 ? 'up' : 'down')
    for (let x = 0; x < Math.abs(dx); x++) await tap(dx < 0 ? 'left' : 'right')
    await focused(letter)
    await tap('cross')
    previous = key
  }
  await focused('Done')
  await set({ cross: 1 }, 6)
  await focused('join')
  await set({ cross: 0 })
  assert.equal(await page.locator('#code').inputValue(), code)
  await tap('cross')
  await page.locator('.room').waitFor()
}

async function multiplayer(host) {
  let input
  host.page.on('websocket', (socket) =>
    socket.on('framesent', ({ payload }) => {
      const message = JSON.parse(payload)
      if (message.type === 'input') input = message
    }),
  )
  await host.tap('down', 'cross', 'cross')
  const code = await host.page.locator('.invite b').textContent()
  await host.set({})
  await host.focused('copy')
  await host.moveTo('fill')
  await host.tap('cross')
  await host.visible('.roomopts', /AI field · Off/)
  const guest = await open(true)
  await enterCode(guest, code)
  await host.page.locator('.roster > div:nth-child(2)').waitFor()
  await host.set({})
  await host.focused('fill')
  await guest.set({})
  await guest.moveTo('garage')
  await guest.tap('cross')
  await guest.focused('team')
  await guest.tap('right')
  await guest.moveTo('save')
  await guest.tap('cross')
  await host.visible('.roster > div', /RUS\s+Rocket/)
  await host.set({})
  await host.focused('fill')
  await capture(guest.page, 'phone-lobby')
  await capture(host.page, 'lobby')
  await guest.set({ R2: 1, options: 1 })
  await host.moveTo('start')
  await host.tap('cross')
  await guest.visible('#signal', /Release Cross and R2/)
  await guest.set({ R2: 0, options: 0 })
  await host.set({ R2: 0.6 })
  await host.visible('#signal', /Keep gas down.*Hold Cross/i)
  await host.visible('#signal b', 'GO')
  await guest.visible('#signal b', 'GO')
  assert.equal(await guest.page.locator('.penalty, #overlay button').count(), 0)
  await host.speed(0, 0)
  assert.equal(await host.page.locator('.penalty,#board .highlight strong').count(), 0)
  await host.set({ cross: 1 })
  await host.visible('#signal', /Release Cross/)
  await host.set({ cross: 0, x: -0.45 })
  await host.speed(15)
  assert.equal(input.steer, steeringAxis(-0.45))
  assert.equal(input.gas, (0.6 - 0.035) / 0.965)
  await host.set({ denied: true }, 6)
  assert.equal(input.gas, 0)
  assert.equal(input.steer, 0)
  await host.set({ denied: false }, 6)
  assert.equal(input.gas, 0)
  assert.equal(input.steer, 0)
  await host.set({ x: 0, R2: 0, L2: 0.75 }, 6)
  assert.equal(input.brake, (0.75 - 0.035) / 0.965)
  await host.set({ L2: 0 })
  await guest.page.setViewportSize({ width: 844, height: 390 })
  await guest.tap('options')
  await guest.visible('#overlay', /online session continues/i)
  await capture(guest.page, 'landscape-pause')
  for (const driver of [guest, host]) {
    if (driver === host) await driver.tap('options')
    await driver.moveTo('exit')
    await driver.tap('cross')
    await driver.focused('single')
  }
  await guest.page.close()
  console.log(
    'Controller code entry, live two-client lobby, guest seat, online start guard, analog packets, input loss and online menu passed',
  )
}

// Hold the trigger. Turn and unwind in 5% stick steps through the
// Gamepad API. Observe automatic braking and both steering directions on
// the server through to the chequered flag.
async function lap(driver) {
  const { page, tap, set, focused, visible } = driver
  let race,
    braked,
    left,
    right,
    stick = 0
  const corners = []
  const track = []
  const requested = new Set([0])
  const sent = new Set()
  page.on('websocket', (socket) => {
    socket.on('framesent', ({ payload }) => {
      const input = JSON.parse(payload)
      if (input.type === 'input' && input.gas === 1) sent.add(input.steer)
    })
    socket.on('framereceived', ({ payload }) => {
      const message = JSON.parse(payload)
      if (message.type !== 'race') return
      race = message
      const car = race.cars.find((c) => !c.bot)
      const x = race.tick > 0 ? stickTurn(car) : 0
      if (x !== stick) {
        stick = x
        requested.add(steeringAxis(x))
        page.evaluate((x) => window.controllerInput({ x }), x).catch(() => {})
      }
      braked ||= car.autoBrake && car.brake > 0.1
      if (message.tick % 30 < 3)
        track.push([Math.round(car.s), +car.d.toFixed(1), Math.round(car.v * 3.6), x, car.hits])
      const turn = TURNS.findIndex((t) => car.s >= t.s && car.s < t.end)
      if (turn >= 0) {
        const row = (corners[turn] ??= { name: TURNS[turn].name, kmh: Infinity, offset: 0, width: 0 })
        row.kmh = Math.min(row.kmh, Math.round(car.v * 3.6))
        if (Math.abs(car.d) > Math.abs(row.offset)) row.offset = Math.round(car.d * 10) / 10
        row.width = Math.round(sample(car.s).width * 10) / 10
      }
      left ||= car.steer < -0.01
      right ||= car.steer > 0.01
    })
  })
  await tap('down', 'cross', 'cross')
  await page.locator('.room').waitFor()
  await set({})
  await driver.moveTo('difficulty-intermediate')
  await tap('left')
  const chosen = page.locator('[data-a="difficulty-beginner"][aria-pressed="true"]')
  await chosen.waitFor()
  await set({})
  await focused('difficulty-beginner')
  await driver.moveTo('start')
  await tap('cross')
  await visible('#signal', /Hold Cross/)
  await set({ cross: 1 })
  await visible('#signal b', 'GO')
  await set({ cross: 0, R2: 1 })
  await page
    .locator('.results')
    .waitFor({ timeout: 240000 })
    .catch((error) => {
      const car = race?.cars.find((c) => !c.bot)
      console.log(
        'No results. Driver',
        car && { s: car.s, d: car.d, v: car.v, off: car.off, hits: car.hits, track: track.slice(-12) },
      )
      throw error
    })
  assert.ok(braked && left && right)
  assert.ok(sent.has(0) && [...sent].every((value) => requested.has(value)))
  for (const side of [-1, 1])
    assert.ok([...sent].filter((value) => side * value > 0 && Math.abs(value) < 1).length >= 5)
  console.log('Distinct mapped steering values at full trigger', sent.size)
  const human = race.cars.find((c) => !c.bot)
  assert.equal(race.difficulty, 'beginner')
  assert.ok(race.done && human.finish && !human.penalty)
  console.log('Controller lap', { time: human.finish, best: human.best, hits: human.hits })
  console.table(corners)
  assert.ok(human.best && !human.invalid)
  await set({ R2: 0 })
  await visible('.results', /Race results/i)
  await capture(page, 'results')
  await focused('again')
  await tap('cross')
  await page.locator('.room').waitFor()
  await chosen.waitFor()
  await set({})
  await focused('copy')
  await tap('circle')
  await focused('single')
  console.log('One-lap finish, classification, back to room and exit passed')
}

try {
  const menus = process.argv.includes('--menus')
  const driver = menus ? await open(false, 'EvoFox Elite X (XInput STANDARD GAMEPAD)', 'A') : await open()
  if (menus) {
    const { controllerMenus } = await import('./controller-menus.mjs')
    await controllerMenus(driver, open, capture)
  } else if (process.argv.includes('--weekend')) {
    const { weekend } = await import('./weekend.mjs')
    await weekend(driver, capture)
  } else {
    // Holding Cross can only move one slide. Circle goes back to the start.
    await driver.set({ cross: 1 }, 8)
    await driver.focused('briefing-next')
    await driver.visible('#brief-title', /Brake before/)
    await driver.visible('.pad-guide', /Back/)
    await driver.set({ cross: 0 })
    await driver.tap('circle')
    await driver.visible('#brief-title', /Launch at/)
    await driver.tap('up')
    await driver.focused('hint-pad')
    await driver.tap('left', 'cross')
    await driver.focused('hint-keys')
    assert.equal(await driver.page.locator('[data-hint="clutch"]').first().textContent(), 'Shift')
    await driver.tap('right', 'cross')
    await driver.focused('hint-pad')
    assert.equal(await driver.page.locator('[data-hint="gas"]').first().textContent(), 'R2')
    await driver.tap('up')
    await driver.focused('briefing-skip')
    await driver.tap('cross')
    await driver.focused('single')
    assert.equal(await driver.page.evaluate(() => localStorage.getItem('rgp1-briefing-v1')), 'skipped')
    assert.equal(await driver.page.evaluate(() => localStorage.getItem('rgp1-tutorial')), null)
    await driver.moveTo('slides')
    await driver.tap('cross')
    await driver.focused('briefing-next')
    await driver.tap('cross', 'cross', 'up')
    await driver.focused('tutorial')
    // The press that selects practice must not become a clutch press.
    await driver.set({ cross: 1 }, 6)
    await driver.focused('tutorial-clutch')
    const pedal = (name) => driver.page.locator('[data-pedal="' + name + '"]').getAttribute('aria-pressed')
    assert.equal(await pedal('clutch'), 'false')
    await driver.set({ R2: 1 })
    assert.equal(await pedal('gas'), 'false')
    await driver.set({ cross: 0, R2: 0 })
    await driver.tap('up', 'right')
    await driver.focused('hint-keys')
    await driver.visible('#lesson-note', /Shift holds/)
    await driver.tap('right')
    await driver.focused('hint-pad')
    await driver.visible('#lesson-note', /Cross ×.*R2 is the right trigger/)
    await driver.tap('circle')
    await driver.focused('single')
    await garage(driver)
    await manual(driver)
    await automatic(driver)
    await help(driver)
    await hardSettings(driver)
    await multiplayer(driver)
    if (process.env.FULL === '1') await lap(driver)
  }
  // Only after the controller-only checks, move between input devices.
  await driver.page.getByRole('button', { name: 'Single player', exact: true }).click()
  await driver.page.locator('.pad-guide').waitFor({ state: 'hidden' })
  await driver.page.keyboard.press('Escape')
  await driver.page.locator('.home').waitFor()
  await driver.tap('cross')
  await driver.focused('single')
  if (!menus && !process.argv.includes('--weekend')) {
    // An idle controller must not mask the keyboard hint. Once Cross holds
    // the clutch, name that button even though W is still down.
    const { page, visible, set, speed } = driver
    await page.locator('[data-a="single"]').click()
    await page.locator('[data-a="go"]').click()
    await visible('#signal b', 'GO')
    await page.keyboard.down('w')
    await visible('#signal', /Keep gas down.*Hold Shift/)
    await speed(0, 0)
    await set({ cross: 1 })
    await visible('#signal', /Release Cross.*RPM/)
    await set({ cross: 0 })
    await speed(8)
    await page.keyboard.up('w')
    assert.equal(await page.locator('#board .highlight strong').count(), 0)
    console.log('Keyboard throttle and controller clutch handoff passed')
  }
  assert.deepEqual(errors, [])
} catch (error) {
  for (const context of browser.contexts())
    for (const page of context.pages()) {
      console.error(
        await page
          .locator('#app')
          .innerText({ timeout: 1400 })
          .catch(() => ''),
        errors,
      )
      await capture(page, 'failure').catch(() => {})
    }
  throw error
} finally {
  await browser.close()
}
