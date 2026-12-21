// Drive the production game through browser input. Simulate standard pads,
// touch devices and storage permissions without reaching into game state.
import assert from 'node:assert/strict'
import { chromium, webkit } from 'playwright'
import { gearInfo, revLightOn } from '../../src/sim/transmission.js'

const base = process.env.URL || 'http://localhost:5173'
const browser = process.env.WEBKIT
  ? await webkit.launch()
  : await chromium.launch({
      channel: process.env.CHANNEL || 'chrome',
      args: ['--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--disable-renderer-backgrounding'],
    })
const errors = []
let raceConnections = 0
const action = (p, a) => p.locator(`button[data-a="${a}"]`).first()
const click = (p, a) => action(p, a).click()
const cue = (p, text) => p.locator('.lesson-cue').filter({ hasText: text }).waitFor()
const held = async (p, clutch, gas) => {
  for (const [name, expected] of Object.entries({ clutch, gas }))
    assert.equal(await action(p, 'tutorial-' + name).getAttribute('aria-pressed'), String(expected), name)
}
const dark = async (p) => {
  assert.equal(await p.locator('.lesson-lights i').count(), 5)
  assert.equal(await p.locator('.lesson-lights .lit').count(), 0)
}
async function lightsOut(p) {
  await p.getByLabel('5 red lights').waitFor()
  await cue(p, /^GO!/)
  await dark(p)
}
const briefing = (p) => p.evaluate(() => localStorage.getItem('rgp1-briefing-v1'))
const status = (p) => p.evaluate(() => localStorage.getItem('rgp1-tutorial'))
const absent = async (p) =>
  assert.equal(await p.locator('[data-a^="tutorial"], [data-a^="briefing"]').count(), 0)
const preferences = (p) =>
  p.evaluate(() =>
    Object.fromEntries(
      Object.entries(localStorage).filter(([k]) => k.startsWith('rgp1-') && k !== 'rgp1-tutorial'),
    ),
  )

async function open({ mobile = false, code = '', block = [] } = {}) {
  const page = await browser.newPage({
    isMobile: mobile,
    hasTouch: mobile,
    viewport: mobile ? { width: 390, height: 844 } : { width: 1280, height: 760 },
  })
  page.setDefaultTimeout(35000)
  // Keep keyboard and touch runs independent of hardware on the test host.
  await page.addInitScript(() =>
    Object.defineProperty(navigator, 'getGamepads', { configurable: true, value: () => [] }),
  )
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('websocket', (ws) => {
    if (new URL(ws.url()).pathname === '/race') raceConnections++
  })
  if (block.length)
    await page.addInitScript((names) => {
      for (const name of names)
        Object.defineProperty(window, name, {
          get() {
            throw new DOMException('Blocked', 'SecurityError')
          },
        })
    }, block)
  await page.goto(base + (code ? '/?room=' + code : ''))
  await page.locator(code ? '#sheet' : '.briefing').waitFor()
  await page.evaluate(() => document.fonts.ready)
  return page
}

async function layout(p, step) {
  const { width, height } = p.viewportSize()
  const issues = await p.evaluate(() => {
    const problems = []
    const sheet = document.querySelector('#sheet')
    const inLesson = document.querySelector('.tutorial')
    const footer = document.querySelector('footer')?.getBoundingClientRect().top ?? innerHeight
    const header = document.querySelector('header').getBoundingClientRect().bottom
    if (inLesson && (sheet.scrollHeight > sheet.clientHeight || sheet.scrollWidth > sheet.clientWidth))
      problems.push('scrolling')
    for (const e of document.querySelectorAll(
      'button[data-a^="tutorial"], .hint-picker button, #sheet > *',
    )) {
      const b = e.getBoundingClientRect()
      const min = e.closest('header') ? 0 : header
      const guide = document.querySelector('.pad-guide:not([hidden])')?.getBoundingClientRect()
      if (
        guide &&
        b.left < guide.right &&
        b.right > guide.left &&
        b.top < guide.bottom &&
        b.bottom > guide.top
      )
        problems.push('under controller legend ' + e.dataset.a)
      if (!b.width || b.left < 0 || b.right > innerWidth || b.top < min || b.bottom > footer)
        problems.push(e.outerHTML.slice(0, 100))
      if (
        e.matches('button') &&
        !e.contains(document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2))
      )
        problems.push('covered ' + e.dataset.a)
    }
    return problems
  })
  assert.deepEqual(issues, [], step + ' at ' + width + 'x' + height)
  if (process.env.CAPTURE)
    await p.screenshot({
      path: `test-results/tutorial/${process.env.WEBKIT ? 'webkit-' : ''}${step}-${width}x${height}.jpg`,
      quality: 90,
    })
}

async function dash(p, gear, speed) {
  const rpm = gearInfo(speed, gear).rpm
  assert.deepEqual(
    await p.locator('.lesson-dash b').evaluateAll((nodes) => nodes.map((n) => Number(n.textContent))),
    [gear, Math.round(speed * 3.6), rpm],
  )
  assert.deepEqual(
    await p.locator('.lesson-revs i').evaluateAll((nodes) => nodes.map((n) => n.classList.contains('on'))),
    Array.from({ length: 15 }, (_, i) => revLightOn(rpm, i)),
  )
  assert.equal(await p.locator('#hud, #timer, .penalty').count(), 0)
}

async function keyboard(p) {
  await click(p, 'briefing-next')
  await click(p, 'briefing-next')
  const start = Date.now()
  await click(p, 'tutorial')
  await p.mouse.move(0, 0)
  await layout(p, 'start')
  assert.equal(await p.locator('[data-hint="clutch"]').innerText(), 'Shift')
  assert.equal(await p.locator('[data-hint="gas"]').innerText(), 'W')
  assert.equal(await briefing(p), 'seen')
  assert.equal(await status(p), null)
  assert.match(await p.locator('.lesson-note').innerText(), /Shift holds the clutch.*Q and E change gears/)
  await cue(p, /rev the engine/)
  await p.waitForTimeout(1200) // Longer than the grid's first lamp delay
  await dark(p)
  await p.keyboard.down('w')
  await cue(p, /Keep Gas on.*Hold Clutch \(Shift\)/)
  await held(p, false, true)
  await p.waitForTimeout(1100)
  await dark(p)
  assert.match(await p.locator('.lesson-note').innerText(), /Gas alone is safe, even after GO/)
  await p.keyboard.down('ShiftLeft')
  await held(p, true, true)
  await cue(p, /Hold both/)
  await p.keyboard.up('w')
  await cue(p, /Gas came off/)
  await p.keyboard.up('ShiftLeft')
  await held(p, false, false)
  await cue(p, /Gas came off/)
  await p.keyboard.down('ShiftRight')
  await cue(p, /Now hold Gas/)
  await p.waitForTimeout(1100)
  await dark(p)
  await p.keyboard.down('ArrowUp')
  await p.getByLabel('1 red lights').waitFor()
  await p.keyboard.up('ShiftRight')
  await cue(p, /Jump start!.*Keep Gas on/)
  assert.match(
    await p.locator('.lesson-note').innerText(),
    /moves the car and adds 5 seconds.*No penalty here/,
  )
  await dark(p)
  await layout(p, 'jump')
  await p.keyboard.down('ShiftRight') // Restart the signal with gas still held.
  await cue(p, /Hold both/)
  await held(p, true, true)
  await p.keyboard.up('ArrowUp')
  await cue(p, /Gas came off/)
  await p.keyboard.up('ShiftRight')
  await held(p, false, false)
  // A blur must cancel both held inputs, even if the keyups come later.
  // Repeated keydowns after focus returns are still stale.
  await p.keyboard.down('ShiftRight')
  await p.keyboard.down('ArrowUp')
  await p.evaluate(() => window.dispatchEvent(new Event('blur')))
  await p.evaluate(() => window.dispatchEvent(new Event('focus')))
  await p.keyboard.down('ShiftRight')
  await p.keyboard.down('ArrowUp')
  await cue(p, /Practice paused/)
  await held(p, false, false)
  await p.keyboard.up('ShiftRight')
  await p.keyboard.up('ArrowUp')
  await dark(p)
  // Drop capture while the mouse and keyboard overlap. A lost pointer
  // must abort rather than stand in for a deliberate clutch release.
  const clutch = action(p, 'tutorial-clutch')
  await clutch.evaluate((b) => {
    b.addEventListener('gotpointercapture', (e) => b.releasePointerCapture(e.pointerId), { once: true })
  })
  await clutch.hover()
  await p.mouse.down()
  await p.keyboard.down('w')
  await held(p, true, true)
  await p.mouse.move(30, 30, { steps: 3 })
  await cue(p, /Practice paused/)
  await held(p, false, false)
  await p.mouse.up()
  await p.keyboard.up('w')
  await p.keyboard.down('ShiftLeft')
  await p.keyboard.down('w')
  await cue(p, /Hold both/)
  for (let n = 1; n <= 5; n++) await p.getByLabel(n + ' red lights').waitFor()
  await cue(p, /^GO! Release only Clutch \(Shift\).*Keep holding Gas/)
  await dark(p)
  await p.keyboard.down('w')
  await p.keyboard.down('ShiftLeft')
  await cue(p, /^GO!/)
  await held(p, true, true)
  await layout(p, 'release')
  await p.keyboard.up('ShiftLeft')
  await cue(p, /^Clean start!/)
  await held(p, false, true)
  await p.keyboard.up('w')
  await layout(p, 'clean')
  await p.keyboard.press('w') // Gas cannot skip the confirmation.
  await click(p, 'tutorial-continue')
  await dash(p, 2, 42)
  await layout(p, 'up')
  assert.match(await p.locator('#sheet').innerText(), /Automatic shifts for you/)
  await p.keyboard.press('q')
  await cue(p, /near its limit/)
  await p.keyboard.press('e')
  await dash(p, 3, 42)
  await layout(p, 'brake')
  await p.keyboard.press('q')
  await cue(p, /slow down first/i)
  await p.keyboard.press('s')
  await dash(p, 3, 25)
  await layout(p, 'down')
  await p.keyboard.press('e')
  await cue(p, /slow enough/)
  await p.keyboard.press('q')
  await dash(p, 2, 25)
  await layout(p, 'finish')
  assert.match(await p.locator('.lesson-note b').innerText(), /Automatic/)
  await click(p, 'tutorial-finish')
  const elapsed = Date.now() - start
  assert.ok(elapsed < 60000)
  assert.equal(await status(p), 'completed')
  assert.deepEqual(await preferences(p), { 'rgp1-briefing-v1': 'seen' })
  await p.reload()
  await action(p, 'single').waitFor()
  await absent(p)
  console.log(
    'Fresh keyboard lesson, early and wrong inputs, feedback and persistence passed in',
    elapsed,
    'ms',
  )
}

async function controller(p) {
  await p.evaluate(() => localStorage.setItem('rgp1-sepang-best', '95.123'))
  await p.reload()
  await click(p, 'single')
  await click(p, 'laps-3')
  await click(p, 'garage')
  for (const a of ['team-next', 'driver-next', 'setup-next', 'bias-next', 'transmission-manual'])
    await click(p, a)
  const draft = await p.locator('#sheet').innerText()
  const saved = await preferences(p)
  await click(p, 'help')
  await click(p, 'tutorial')
  await p.keyboard.down('Escape')
  await p.keyboard.down('Escape') // holding Back must not cancel the garage draft
  await p.keyboard.up('Escape')
  assert.equal(await p.locator('#sheet').innerText(), draft)
  assert.equal(await status(p), 'completed')
  await p.evaluate(() => {
    const pad = {
      index: 0,
      id: 'Test controller',
      mapping: 'standard',
      connected: true,
      axes: [0, 0, 0, 0],
      buttons: Array.from({ length: 17 }, (_, i) => ({ pressed: i === 7, value: Number(i === 7) })),
    }
    Object.defineProperty(navigator, 'getGamepads', { value: () => [pad] })
  })
  const pad = (pressed, connected = true, trigger = Number(pressed.includes(7))) =>
    p.evaluate(
      ([pressed, connected, trigger]) => {
        const pad = navigator.getGamepads()[0]
        pad.connected = connected
        pad.buttons = pad.buttons.map((_, i) => ({
          pressed: i === 7 ? trigger > 0.5 : pressed.includes(i),
          value: i === 7 ? trigger : Number(pressed.includes(i)),
        }))
        return new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())))
      },
      [pressed, connected, trigger],
    )
  await click(p, 'help')
  await click(p, 'tutorial')
  await cue(p, /Release Cross \/ A and R2 \/ RT/) // R2 was already held
  await pad([0, 7])
  await pad([0])
  // Cross holds the clutch in this step, so the guide names it.
  assert.equal(await p.locator('.pad-guide b').textContent(), 'Clutch')
  await held(p, false, false)
  await pad([])
  // Tap to hold only latches the on-screen pedals. Physical buttons still
  // have to be held, even after the pointer was the last active input.
  await click(p, 'tutorial-tap')
  await pad([])
  await pad([0])
  await cue(p, /Now hold Gas \(R2 \/ RT\)/)
  await pad([])
  await click(p, 'tutorial-tap')
  await pad([])
  await pad([0, 7]) // Both can arrive on the same sample.
  await cue(p, /Hold both/)
  await pad([])
  await cue(p, /Gas came off/)
  await pad([0])
  await pad([0], true, 0.06)
  await held(p, true, false)
  await pad([0], true, 0.25)
  await held(p, true, true)
  await lightsOut(p)
  await pad([], false)
  await cue(p, /Practice paused/)
  await pad([7])
  await cue(p, /Release Cross \/ A and R2 \/ RT/)
  await held(p, false, false)
  await pad([])
  // A partial squeeze doesn't necessarily wake digital menu navigation.
  // The pedal itself still supplies the relevant device for the Cross hint.
  await p.keyboard.press('a')
  await pad([], true, 0.31)
  await cue(p, /Keep Gas on.*Hold Clutch \(Cross × \/ A\)/)
  await held(p, false, true)
  await pad([0], true, 0.31)
  await lightsOut(p)
  await pad([], true, 0.31)
  await cue(p, /Clean start!/)
  await held(p, false, true)
  await pad([])
  await click(p, 'tutorial-continue')
  await dash(p, 2, 42)
  await pad([], false)
  await pad([5]) // R1 already held on reconnect
  await dash(p, 2, 42)
  await pad([])
  await pad([4, 5]) // contradictory simultaneous press
  await dash(p, 2, 42)
  await pad([])
  await pad([5])
  await dash(p, 3, 42)
  await pad([6])
  await dash(p, 3, 25)
  await pad([4])
  await dash(p, 2, 25)
  await pad([])
  assert.equal(await p.locator('.lesson-note b').innerText(), 'Manual')
  await click(p, 'tutorial-finish')
  assert.equal(await p.locator('#sheet').innerText(), draft)
  assert.deepEqual(await preferences(p), saved)
  await click(p, 'save')
  await p.locator('[data-a="laps-3"].active').waitFor()
  await p.getByText(/1:35\.123/).waitFor()
  await click(p, 'go')
  await p.locator('.name-prompt [value=skip]').click()
  await p.locator('#signal .lamps').waitFor()
  await absent(p)
  assert.equal(await p.locator('#gearbox').innerText(), 'MAN')
  assert.equal(await p.locator('#speed').innerText(), '0')
  assert.equal(await p.locator('#timer').innerText(), '–:––.–––')
  await p.keyboard.down('ShiftLeft')
  await p.keyboard.down('w')
  await p.getByLabel('5 red lights').waitFor()
  await p.locator('#signal b').waitFor()
  await p.keyboard.up('ShiftLeft')
  await p.waitForFunction(() => Number(document.querySelector('#speed')?.textContent) > 15)
  await p.keyboard.up('w')
  assert.equal(await p.locator('.penalty, #board .highlight strong').count(), 0)
  assert.equal((await preferences(p))['rgp1-sepang-best'], '95.123')
  await click(p, 'pause')
  await click(p, 'exit')
  console.log(
    'Standard R2/R1/L2/L1 edges, garage draft, PB, three laps and a clean manual race launch passed',
  )
}

async function sizes(p, step) {
  for (const [width, height] of [
    [390, 844],
    [844, 390],
    [568, 320],
    [320, 568],
  ]) {
    await p.setViewportSize({ width, height })
    await p.evaluate(
      () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))),
    )
    await layout(p, step)
  }
}

async function onePointer(p, input) {
  const tap = (a) => action(p, 'tutorial-' + a)[input]()
  await tap('tap')
  await cue(p, /Tap Clutch/)
  await tap('gas')
  await cue(p, /Keep Gas on.*Tap Clutch/)
  await held(p, false, true)
  await tap('clutch')
  await held(p, true, true)
  await tap('clutch')
  await cue(p, /Jump start!.*Tap Clutch again/)
  await held(p, false, true)
  await tap('clutch')
  await held(p, true, true)
  await lightsOut(p)
  // Lose gas after GO and release the unpowered clutch. A new gas press
  // alone cannot rescue the old attempt or issue a jump penalty.
  await tap('gas')
  await held(p, true, false)
  await tap('clutch')
  await held(p, false, false)
  await cue(p, /Gas came off/)
  await tap('gas')
  await held(p, false, true)
  await cue(p, /Keep Gas on.*Tap Clutch/)
  await dark(p)
  await tap('clutch')
  await lightsOut(p)
  await cue(p, /Tap only Clutch/)
  await tap('clutch')
  await held(p, false, true)
  await cue(p, /Clean start!/)
  await tap('gas')
  await action(p, 'tutorial-continue').waitFor()
}

async function fingers(p) {
  const cdp = await p.context().newCDPSession(p)
  const point = async (name, id) => {
    const r = await action(p, 'tutorial-' + name).boundingBox()
    return { x: r.x + r.width / 2, y: r.y + r.height / 2, id }
  }
  const touch = (type, ...touchPoints) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints })
  const clutch = await point('clutch', 1)
  const gas = await point('gas', 2)
  const hold = async () => {
    await touch('touchStart', clutch)
    await held(p, true, false)
    await touch('touchStart', clutch, gas)
    await held(p, true, true)
  }
  await hold()
  await touch('touchCancel')
  await held(p, false, false)
  await cue(p, /Practice paused/)
  await hold()
  // CDP's touchEnd takes the finger to lift. An empty list lifts all.
  await touch('touchEnd', gas)
  await held(p, true, false)
  await cue(p, /Gas came off/)
  await touch('touchEnd')
  await touch('touchStart', gas)
  await held(p, false, true)
  await cue(p, /Keep Gas on.*Hold Clutch/)
  await touch('touchStart', gas, clutch)
  await held(p, true, true)
  await p.getByLabel('4 red lights').waitFor()
  await layout(p, 'hold')
  await cue(p, /GO! Release only Clutch/)
  await layout(p, 'release')
  await touch('touchEnd', clutch)
  await held(p, false, true)
  await cue(p, /Clean start!/)
  await touch('touchEnd')
  await action(p, 'tutorial-continue').waitFor()
  await cdp.detach()
}

async function phone() {
  const p = await open({ mobile: true })
  await action(p, 'briefing-skip').tap()
  await sizes(p, 'home')
  await action(p, 'help').tap()
  await action(p, 'tutorial').tap()
  await sizes(p, 'clutch')
  if (process.env.WEBKIT) await onePointer(p, 'tap')
  else await fingers(p)
  await sizes(p, 'clean')
  await action(p, 'tutorial-continue').tap()
  for (const step of ['up', 'brake', 'down', 'finish']) {
    await sizes(p, step)
    await action(p, 'tutorial-' + step).tap()
  }
  assert.equal(await status(p), 'completed')
  await absent(p)
  if (!process.env.WEBKIT) {
    await action(p, 'help').tap()
    await action(p, 'tutorial').tap()
    await p.setViewportSize({ width: 568, height: 320 })
    await fingers(p)
    await action(p, 'tutorial-skip').tap()
  }
  await p.close()
  console.log('Touch lesson, clutch release and layouts at four portrait and landscape phone sizes passed')
}

async function keyboardReplay(p, gasFirst) {
  if (gasFirst) {
    await p.keyboard.down('ArrowUp')
    await cue(p, /Keep Gas on.*Hold Clutch/)
  }
  await p.keyboard.down('ShiftRight')
  await p.keyboard.down('ShiftLeft')
  await p.keyboard.up('ShiftLeft')
  await held(p, true, gasFirst)
  if (!gasFirst) await p.keyboard.down('ArrowUp')
  await lightsOut(p)
  await p.keyboard.up('ShiftRight')
  await cue(p, /Clean start!/)
  await p.keyboard.up('ArrowUp')
  await action(p, 'tutorial-continue').waitFor()
}

// A controller preview stays useful without a connected pad. Switching
// devices while a key is down must leave the actual controls untouched.
async function preview() {
  const p = await open()
  for (const step of ['hint-pad', 'briefing-next', 'briefing-next', 'tutorial']) await click(p, step)
  const labels = async (...expected) => {
    assert.equal(await p.locator('.hint-picker [aria-pressed=true]').innerText(), 'Controller')
    assert.deepEqual(await p.locator('[data-hint]').allTextContents(), expected)
  }
  await labels('Cross / A', 'R2 / RT')
  await layout(p, 'controller')
  await click(p, 'hint-touch')
  await click(p, 'tutorial-tap')
  await cue(p, /Tap Clutch first/)
  await click(p, 'hint-pad')
  await cue(p, /Hold Cross .*R2.*release only Cross/)
  assert.equal(await action(p, 'tutorial-tap').getAttribute('aria-pressed'), 'true')
  // Enter on a pedal latches it too. Changing hints must neither release
  // that pedal nor tell the driver to tap a physical trigger.
  await action(p, 'tutorial-clutch').press('Enter')
  await click(p, 'hint-touch')
  await click(p, 'hint-pad')
  await held(p, true, false)
  await cue(p, /Clutch is held on screen.*hold Gas \(R2 \/ RT\)/)
  await action(p, 'tutorial-clutch').press('Enter')
  await held(p, false, false)
  await cue(p, /Hold Cross .*R2.*release only Cross/)
  await click(p, 'tutorial-gas')
  await cue(p, /Gas is held on screen.*Hold Clutch .*Cross/)
  await click(p, 'tutorial-gas')
  await held(p, false, false)
  await p.keyboard.down('ShiftLeft')
  await cue(p, /Now hold Gas \(R2 \/ RT\)/)
  await click(p, 'hint-touch')
  await held(p, true, false)
  await click(p, 'hint-pad')
  await held(p, true, false)
  await p.keyboard.down('w')
  await lightsOut(p)
  await cue(p, /Release only Clutch \(Cross × \/ A\)/)
  await p.keyboard.up('ShiftLeft')
  await cue(p, /Clean start!/)
  await p.keyboard.up('w')
  await click(p, 'tutorial-continue')
  await labels('L1 / LB', 'R1 / RB')
  await layout(p, 'controller-up')
  await p.keyboard.press('e')
  await labels('L2 / LT')
  await layout(p, 'controller-brake')
  await p.keyboard.press('s')
  await labels('L1 / LB', 'R1 / RB')
  await p.keyboard.press('q')
  await labels('Left stick')
  await click(p, 'tutorial-finish')
  assert.equal(await status(p), 'completed')
  await p.close()
}

async function hardReplay() {
  const p = await open()
  for (const step of ['briefing-skip', 'garage', 'transmission-auto', 'save', 'single', 'difficulty-hard'])
    await click(p, step)
  const before = await preferences(p)
  assert.equal(before['rgp1-manual'], '0')
  assert.equal(before['rgp1-briefing-v1'], 'skipped')
  for (const step of ['help', 'briefing', 'briefing-next', 'briefing-next', 'tutorial']) await click(p, step)
  await keyboardReplay(p, false)
  await click(p, 'tutorial-continue')
  for (const key of ['e', 's', 'q']) await p.keyboard.press(key)
  assert.match(await p.locator('.lesson-note').innerText(), /Garage setting is Automatic.*every difficulty/)
  await click(p, 'tutorial-finish')
  await p.locator('[data-a="difficulty-hard"][aria-pressed="true"]').waitFor()
  assert.deepEqual(await preferences(p), { ...before, 'rgp1-briefing-v1': 'seen' })
  await click(p, 'practice')
  await p.locator('.name-prompt [value=skip]').click()
  await p.locator('#gearbox').filter({ hasText: 'AUTO' }).waitFor()
  await p.keyboard.down('w')
  await p.locator('#gear').filter({ hasText: /^2$/ }).waitFor()
  await p.keyboard.up('w')
  await p.close()
  console.log('Hard replay preserved Automatic and shifted up in practice')
}

async function raceHandoff() {
  const p = await open()
  await click(p, 'briefing-next')
  await click(p, 'briefing-next')
  await click(p, 'tutorial')
  await p.keyboard.down('ShiftLeft')
  await p.keyboard.down('w')
  await held(p, true, true)
  await click(p, 'tutorial-skip')
  await click(p, 'single')
  await click(p, 'go')
  await p.locator('.name-prompt [value=skip]').click()
  await p.locator('#signal .lamps').waitFor()
  await p.keyboard.down('w') // Repeating a lesson key cannot start the car.
  await p.keyboard.up('w')
  await p.keyboard.up('ShiftLeft')
  await p.keyboard.down('ShiftRight')
  await p.keyboard.down('ArrowUp')
  await p.getByLabel('5 red lights').waitFor()
  assert.equal(await p.locator('#speed').innerText(), '0')
  await p.locator('#signal b').waitFor()
  await p.keyboard.up('ShiftRight')
  await p.waitForFunction(() => Number(document.querySelector('#speed')?.textContent) > 15)
  await p.keyboard.up('ArrowUp')
  assert.equal(await p.locator('.penalty, #board .highlight strong').count(), 0)
  await click(p, 'pause')
  await click(p, 'restart')
  await p.getByLabel('1 red lights').waitFor()
  await p.keyboard.down('ShiftLeft')
  await p.keyboard.down('w')
  await p.keyboard.up('ShiftLeft')
  await p
    .locator('.penalty')
    .filter({ hasText: /Jump start.*\+5 s/ })
    .waitFor()
  await p.keyboard.up('w')
  await p.close()
  console.log('Held keys on skip, clean Shift + Up race launch and a deliberate +5 s jump start passed')
}

async function skipping() {
  const p = await open()
  await click(p, 'briefing-skip')
  await layout(p, 'home')
  await absent(p)
  assert.equal(await status(p), null)
  assert.equal(await briefing(p), 'skipped')
  await p.reload()
  await action(p, 'single').waitFor()
  await absent(p)
  await click(p, 'multi')
  await p.locator('.name-prompt [value=save]').click()
  await p.locator('#code').fill('AB234')
  const path = ['clutch', 'continue', 'up', 'brake', 'down']
  for (let n = 0; n < path.length; n++) {
    await click(p, 'help')
    await click(p, 'tutorial')
    for (const a of path.slice(0, n)) {
      if (a === 'clutch') {
        if (n === 1) await onePointer(p, 'click')
        else await keyboardReplay(p, n === 2)
        continue
      }
      await click(p, 'tutorial-' + a)
    }
    await action(p, 'tutorial-' + path[n]).waitFor()
    if (n === 0) {
      await p.keyboard.down('ShiftLeft')
      await p.keyboard.down('w')
      await held(p, true, true)
    }
    await click(p, 'tutorial-skip')
    if (n === 0) {
      await p.keyboard.up('ShiftLeft')
      await p.keyboard.up('w')
    }
    assert.equal(await p.locator('#code').inputValue(), 'AB234')
    assert.equal(await status(p), 'skipped')
  }
  await click(p, 'back')
  await absent(p)
  await p.close()
  for (const block of [['localStorage'], ['localStorage', 'sessionStorage']]) {
    const p = await open({ block })
    await click(p, 'briefing-skip')
    await click(p, 'help')
    await click(p, 'tutorial')
    await click(p, 'tutorial-skip')
    if (block.length === 1) {
      assert.equal(await p.evaluate(() => sessionStorage.getItem('rgp1-tutorial')), 'skipped')
      assert.equal(await p.evaluate(() => sessionStorage.getItem('rgp1-briefing-v1')), 'skipped')
      await p.reload()
      await action(p, 'single').waitFor()
      await absent(p)
    }
    await click(p, 'single')
    await click(p, 'back')
    await absent(p)
    await p.close()
  }
  console.log('Immediate skip and every step, room-code return, tab storage and no-storage fallback passed')
}

async function online() {
  const host = await open()
  await click(host, 'briefing-skip')
  await click(host, 'multi')
  await host.locator('.name-prompt [value=save]').click()
  await click(host, 'create')
  const code = await host.locator('.invite b').innerText()
  const guest = await open({ mobile: true, code })
  assert.equal(await guest.locator('#code').inputValue(), code)
  await absent(guest)
  assert.equal(await status(guest), null)
  assert.equal(await briefing(guest), null)
  await click(guest, 'join')
  await guest.locator('.name-prompt [value=save]').click()
  await host.locator('.roster div:nth-child(2)').waitFor()
  await guest.locator('.roster').waitFor()
  const requestSlides = async (p) => {
    await p.evaluate(() => (location.hash = 'tutorial'))
    await p.waitForFunction(() => !location.hash)
    await absent(p)
  }
  await requestSlides(guest)
  await guest.locator('.roster').waitFor()
  await click(guest, 'help')
  await absent(guest)
  await click(host, 'start')
  for (const p of [host, guest]) {
    await p.locator('#signal .lamps').waitFor()
    await requestSlides(p)
    await p.locator('#hud').waitFor()
    await absent(p)
    assert.equal(await p.locator('.penalty').count(), 0)
  }
  assert.equal(await status(guest), null)
  assert.equal(await briefing(guest), null)
  console.log('Fresh host, direct room invitation, lobby Controls and two-player grid passed')
}

try {
  const p = await open()
  await keyboard(p)
  await controller(p)
  await p.close()
  await phone()
  await skipping()
  await preview()
  await hardReplay()
  await raceHandoff()
  assert.equal(raceConnections, 0)
  await online()
  assert.equal(raceConnections, 2)
  assert.deepEqual(errors, [])
} catch (error) {
  for (const context of browser.contexts())
    for (const page of context.pages()) {
      console.error(
        await page
          .locator('#app')
          .innerText({ timeout: 1000 })
          .catch(() => ''),
      )
      await page.screenshot({ path: 'test-results/tutorial/failure.jpg' }).catch(() => {})
    }
  if (errors.length) console.error('Browser errors', errors)
  throw error
} finally {
  await browser.close()
}
