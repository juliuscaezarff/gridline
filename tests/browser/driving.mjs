// Exercise the deployed UI as-is. Set URL to a dev or deployed game, and
// CAPTURE=1 for reference images in test-results/driver-check.
import { returningDriver } from '../support/returning-driver.mjs'
import { chromium } from 'playwright'
import assert from 'node:assert/strict'

const browser = await chromium.launch({
  channel: process.env.CHANNEL || 'chrome',
  args: ['--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--disable-renderer-backgrounding'],
})
const errors = []
const button = (p, name) => p.getByRole('button', { name: new RegExp('^' + name + '$', 'i') })
const visible = (p, selector, text) => p.locator(selector).filter({ hasText: text }).waitFor()
const gear = (p, number) => visible(p, '#gear', new RegExp('^' + number + '$'))
const speed = (p, min, max = Infinity) =>
  p.waitForFunction(
    ([min, max]) => {
      const v = Number(document.querySelector('#speed')?.textContent)
      return v >= min && v <= max
    },
    [min, max],
  )
const capture = async (p, name) => {
  if (process.env.CAPTURE === '1')
    await p.screenshot({ path: 'test-results/driver-check/' + name + '.jpg', quality: 90 })
}
async function open(mobile = false) {
  const p = await browser.newPage({
    viewport: mobile ? { width: 390, height: 844 } : { width: 1180, height: 680 },
    isMobile: mobile,
    hasTouch: mobile,
  })
  p.setDefaultTimeout(25000)
  p.on('pageerror', (e) => errors.push(e.message))
  await returningDriver(p)
  await p.goto(process.env.URL || 'http://localhost:5173')
  await button(p, 'Garage').waitFor()
  return p
}
async function setup(p, mode, race = false) {
  await button(p, 'Garage').click()
  await button(p, mode).click()
  assert.equal(await button(p, mode).getAttribute('aria-pressed'), 'true')
  await button(p, 'Confirm').click()
  await button(p, 'Single player').click()
  if (mode === 'Manual') await visible(p, '#sheet p', /manual gearbox/i)
  await button(p, race ? 'Race 7 opponents' : 'Free practice').click()
  await visible(p, '#gearbox', mode === 'Manual' ? 'MAN' : 'AUTO')
  await gear(p, race ? 'N' : 1)
}
async function leave(p) {
  await button(p, 'Leave race').click()
  await button(p, 'Single player').waitFor()
}
async function keyboard(p) {
  await setup(p, 'Manual')
  await p.keyboard.down('w')
  await visible(p, '#grip', 'Shift up')
  await gear(p, 1)
  await p.locator('.revs.limit').waitFor()
  await speed(p, 115, 125)
  // A held key must shift only once, and the gearbox should reject a
  // downshift that would over-rev the engine.
  await p.keyboard.down('e')
  await gear(p, 2)
  await speed(p, 145)
  await p.keyboard.up('e')
  await p.keyboard.press('q')
  await speed(p, 160)
  assert.equal(await p.locator('#gear').textContent(), '2')
  await capture(p, 'manual')
  await p.keyboard.up('w')
  await p.keyboard.down('s')
  await speed(p, 0, 90)
  await p.keyboard.press('q')
  await gear(p, 1)
  await speed(p, 0, 0)
  await p.keyboard.up('s')
  await p.keyboard.press('Escape')
  await leave(p)
  console.log('Keyboard manual shifts, limiter, over-rev protection and braking passed')
}

// Inject only the browser controller interface. The page still has to read
// analog values, detect button edges and send rumble to this virtual pad.
async function connect(p) {
  await p.evaluate(() => {
    window.rumble = []
    const pad = {
      mapping: 'standard',
      connected: true,
      axes: [0, 0, 0, 0],
      buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })),
      vibrationActuator: {
        async playEffect(effect, params) {
          window.rumble.push({ effect, ...params })
        },
      },
    }
    Object.defineProperty(navigator, 'getGamepads', { value: () => [pad] })
  })
  return (values) =>
    p.evaluate((values) => {
      const buttons = navigator.getGamepads()[0].buttons
      const id = { cross: 0, square: 2, triangle: 3, L1: 4, R1: 5, L2: 6, R2: 7, options: 9 }
      for (const [key, value] of Object.entries(values)) buttons[id[key]] = { pressed: value > 0.5, value }
    }, values)
}
async function start(p, pad) {
  await setup(p, 'Manual', true)
  await visible(p, '#signal', /hold Cross/i)
  await pad({ cross: 1, R2: 0.7 })
  await visible(p, '.start-cue', /release at lights-out/i)
  await gear(p, 1)
  await p.getByLabel('5 red lights').waitFor()
  const rpm = parseInt(await p.locator('.start-cue small').textContent())
  assert.ok(rpm > 9700 && rpm < 10500, 'Partial R2 must build intermediate revs on the clutch')
  await capture(p, 'clutch')
  await visible(p, '#signal b', 'GO')
  assert.equal(await p.locator('#speed').textContent(), '0')
  await pad({ cross: 0, R2: 1 })
  await visible(p, '#signal', /reaction/i)
  assert.equal(await p.locator('.penalty, #board .highlight strong').count(), 0)
  await speed(p, 24)
  await pad({ R1: 1 })
  await gear(p, 2)
  await speed(p, 50)
  assert.equal(await p.locator('#gear').textContent(), '2')
  await pad({ R1: 0, L1: 1, R2: 0, L2: 0.75 })
  await gear(p, 1)
  await speed(p, 0, 30)
  await pad({ L1: 0, L2: 0, options: 1 })
  await visible(p, '#overlay', 'Paused')
  await pad({ options: 0 })
  await leave(p)
  console.log('Controller clutch, five red lights, clean launch at', rpm, 'RPM, paddles and triggers passed')
}

async function crash(p, pad) {
  await setup(p, 'Automatic')
  await p.evaluate(() => {
    window.rumble.length = 0
  })
  await pad({ R2: 1 })
  await speed(p, 200)
  assert.ok(Number(await p.locator('#gear').textContent()) >= 4)
  // Straight ahead at 1180 × 680. The path bends to the left of the
  // nose before T1. Look for the red paint on that patch of road, below
  // the distant kerbs and above the car, in the actual WebGL frame.
  await p.waitForFunction(() => {
    const ctx = document.createElement('canvas').getContext('2d')
    ctx.drawImage(document.querySelector('#world'), 400, 323, 166, 28, 0, 0, 166, 28)
    const { data } = ctx.getImageData(0, 0, 166, 28)
    let red = 0
    for (let i = 0; i < data.length; i += 4)
      if (data[i] > 160 && data[i] > data[i + 1] + 75 && data[i] > data[i + 2] + 65) red++
    return red > 180
  })
  assert.equal(await p.locator('#routecue').textContent(), '')
  await capture(p, 'turn-one-braking')
  await visible(p, '#faults', /suspension broken/i)
  await pad({ R2: 0 })
  await speed(p, 0, 0)
  const damage = await p.locator('#faults').textContent()
  assert.match(damage, /stop/i)
  assert.match(damage, /Square \/ X.*Repair/)
  for (const [id, label] of [
    ['DualSense', 'Square'],
    ['EvoFox', 'X'],
  ]) {
    await p.evaluate((id) => {
      navigator.getGamepads()[0].id = id
    }, id)
    await visible(p, '#faults small', new RegExp('^' + label + '\\s+Repair'))
    assert.equal(
      await p.locator('[data-a="reset"]').getAttribute('aria-description'),
      'R on keyboard, ' + label + ' on controller',
    )
    await capture(p, id + '-repair')
  }
  // The readout fits three faults. Major impacts can push the front
  // wing and punctures below that cutoff, so check the diagram too.
  const diagram = p.locator('#faults svg')
  await diagram.waitFor()
  assert.equal(await diagram.locator('rect').count(), 4)
  assert.ok(await diagram.locator('rect[fill="#ff3f2d"]').count(), 'A failed tyre should be red')
  assert.ok(
    await diagram.locator('path[stroke-width="6"][stroke="#ff3f2d"]').count(),
    'A broken front wing should be red',
  )
  assert.ok(
    await p.evaluate(() => window.rumble.some((e) => e.effect === 'dual-rumble' && e.strongMagnitude > 0.7)),
  )
  await capture(p, 'impact')
  assert.equal(await p.locator('[data-a="cam"]').count(), 0)
  await pad({ triangle: 1 })
  await p.locator('#mirror').waitFor()
  await pad({ triangle: 0 })
  // Let the controller sampler observe the release even without a screenshot.
  await p.evaluate(() => new Promise(requestAnimationFrame))
  await capture(p, 'impact-mirror')
  await pad({ triangle: 1 })
  await p.locator('#mirror').waitFor({ state: 'hidden' })
  await pad({ triangle: 0 })
  await pad({ square: 1 })
  await visible(p, '#signal', /repairs\s+0\.\d s/i)
  await visible(p, '#faults', /servicing car/i)
  assert.equal(await p.locator('#speed').textContent(), '0')
  await pad({ square: 0 })
  await visible(p, '#grip', 'Rejoining')
  assert.equal(await p.locator('#faults').textContent(), '')
  await gear(p, 1)
  await capture(p, 'rejoined')
  await pad({ R2: 1 })
  await speed(p, 20)
  await pad({ R2: 0 })
  assert.equal(await p.locator('#faults').textContent(), '')
  console.log('Automatic upshifts, Turn 1 crash, visible damage, rumble, repair and rejoin passed')
}
async function touch(p) {
  await setup(p, 'Manual')
  await button(p, 'Upshift').tap()
  await gear(p, 2)
  await capture(p, 'portrait-paddles')
  await p.setViewportSize({ width: 844, height: 390 })
  // Let the sequential gearbox finish the first shift before the next tap.
  const now = await p.evaluate(() => performance.now())
  await p.waitForFunction((t) => performance.now() - t > 130, now)
  await button(p, 'Downshift').tap()
  await gear(p, 1)
  const cdp = await p.context().newCDPSession(p)
  async function flick(name, target) {
    const box = await button(p, name).boundingBox()
    assert.ok(box)
    const send = (type, up = 0) =>
      cdp.send('Input.dispatchTouchEvent', {
        type,
        touchPoints:
          type === 'touchEnd' ? [] : [{ x: box.x + box.width / 2, y: box.y + box.height / 2 - up }],
      })
    await send('touchStart')
    if (name === 'gas') await speed(p, 32)
    else await speed(p, 0, 15)
    await send('touchMove', 50)
    await gear(p, target)
    await send('touchEnd')
  }
  await flick('gas', 2)
  await flick('brake', 1)
  await speed(p, 0, 0)
  await capture(p, 'landscape-paddles')
  console.log('Touch paddles and upward gas and brake flicks passed')
}
try {
  const desktop = await open()
  await keyboard(desktop)
  const pad = await connect(desktop)
  await start(desktop, pad)
  await crash(desktop, pad)
  await desktop.close()
  const mobile = await open(true)
  await touch(mobile)
  assert.deepEqual(errors, [])
} catch (error) {
  for (const ctx of browser.contexts())
    for (const p of ctx.pages()) {
      console.error(
        'Visible game text on failure',
        await p
          .locator('#app')
          .innerText({ timeout: 1200 })
          .catch(() => 'unavailable'),
        errors,
      )
      await capture(p, 'failure').catch(() => {})
    }
  throw error
} finally {
  await browser.close()
}
