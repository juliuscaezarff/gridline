// The help tabs describe real inputs without changing the driver's profile.
import assert from 'node:assert/strict'
import { chromium, webkit } from 'playwright'
import { returningDriver } from '../support/returning-driver.mjs'

const base = process.env.URL || 'http://localhost:5173'
const engine = process.env.WEBKIT ? 'webkit' : 'chrome'
const browser = process.env.WEBKIT
  ? await webkit.launch()
  : await chromium.launch({ channel: process.env.CHANNEL || 'chrome' })
const errors = []
const button = (p, a) => p.locator(`button[data-a="${a}"]`).first()
const click = (p, a) => button(p, a).click()
const prefs = (p) => p.evaluate(() => Object.entries(localStorage).sort())
const rows = [
  ['Hold clutch', 'Shift', 'Cross / A'],
  ['Accelerate', 'W or Up arrow', 'R2 / RT'],
  ['Brake', 'S or Down arrow or Space', 'L2 / LT'],
  ['Steer', 'A D or Left arrow Right arrow', 'Left stick'],
  ['Shift down', 'Q', 'L1 / LB'],
  ['Shift up', 'E', 'R1 / RB'],
  ['Glance left', 'Z', 'Right stick Left arrow'],
  ['Glance right', 'X', 'Right stick Right arrow'],
  ['Wide mirror', 'C', 'Triangle / Y'],
  ['Toggle HUD', 'H', 'D-pad Up arrow'],
  ['Recover & repair', 'R', 'Square / X'],
  ['Race menu', 'Esc', 'Options / Menu / Start'],
]

async function verify(p, controller) {
  const name = controller ? 'Controller' : 'Keyboard'
  const tab = p.getByRole('tab', { selected: true })
  assert.equal(await p.getByRole('tab').count(), 2)
  assert.equal((await tab.textContent()).trim(), name)
  assert.ok(await tab.evaluate((el) => el === document.activeElement))
  const panel = p.getByRole('tabpanel', { name })
  const visible = await panel.locator('dl > div').evaluateAll((items) =>
    items.map((row) => {
      const keys = row.querySelector('dd').cloneNode(true)
      keys.querySelectorAll('svg').forEach((svg) => svg.replaceWith(svg.getAttribute('aria-label') || ''))
      return [
        row.querySelector('dt').innerText,
        [...keys.childNodes]
          .map((n) => n.textContent.trim())
          .filter(Boolean)
          .join(' '),
      ]
    }),
  )
  assert.deepEqual(
    visible,
    rows.map((r) => [r[0], r[controller ? 2 : 1]]),
  )
  const info = await panel.innerText()
  assert.equal(info.includes('D-pad or left stick'), controller)
  if (controller) {
    assert.match(info, /left or right to change it/)
    assert.match(info, /Options \/ Menu \/ Start confirms the Garage or starts the race or qualifying/)
    assert.match(info, /Cross \/ A to select and Circle \/ B to go back/)
  }
  assert.equal(info.includes('Tap a steering key'), !controller)
  assert.match(await p.locator('#sheet').innerText(), /With one finger.*mouse pedals/)
  assert.match(await p.locator('#sheet').innerText(), /On touch, slide a pedal/)
  assert.match(await p.locator('#sheet').innerText(), /Automatic or Manual in the Garage on any difficulty/)
}

async function fit(p, controller, suffix = '') {
  await verify(p, controller)
  const { width, height } = p.viewportSize()
  const name = `${engine}-${width}x${height}-${controller ? 'controller' : 'keyboard'}${suffix}`
  await p.mouse.move(0, 0)
  // A touch release animates back from scale(.97). Measure the 44px
  // target after release, including on a busy rendering thread.
  await p.waitForFunction(() =>
    [...document.querySelectorAll('[role=tab]')].every((el) => getComputedStyle(el).transform === 'none'),
  )
  const issues = await p.evaluate(async () => {
    await document.fonts.ready
    await new Promise(requestAnimationFrame)
    const issues = []
    const sheet = document.querySelector('#sheet')
    if (sheet.scrollWidth > sheet.clientWidth || sheet.clientHeight < 85) issues.push('scroll area')
    const rect = sheet.getBoundingClientRect()
    const first = document.querySelector('.help-page').getBoundingClientRect()
    const guide = document.querySelector('.pad-guide:not([hidden])')?.getBoundingClientRect()
    if (guide) {
      for (const el of document.querySelectorAll('header button, h1, .lessons, .binding-tabs, #sheet')) {
        const r = el.getBoundingClientRect()
        if (r.left < guide.right && r.right > guide.left && r.top < guide.bottom && r.bottom > guide.top)
          issues.push('pad guide covers ' + (el.dataset.a || el.className))
      }
    }
    if (
      first.top < document.querySelector('header').getBoundingClientRect().bottom ||
      rect.bottom > innerHeight
    )
      issues.push('panel bounds')
    for (const el of document.querySelectorAll('.lessons button,[role=tab]')) {
      const r = el.getBoundingClientRect()
      // The slanted button background intentionally extends past the box.
      // Check the actual text and icons for clipping and wrapping.
      const label = document.createRange()
      label.selectNodeContents(el.querySelector('b') || el)
      const text = label.getBoundingClientRect()
      if (
        r.left < 0 ||
        r.right > innerWidth ||
        (r.right > rect.left && r.bottom > rect.top) ||
        r.height < 44 ||
        text.left < r.left ||
        text.right > r.right ||
        text.height > r.height * 0.8 ||
        !el.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2))
      )
        issues.push(el.textContent)
    }
    for (const row of document.querySelectorAll('dl > div')) {
      const a = row.querySelector('dt').getBoundingClientRect()
      const b = row.querySelector('dd').getBoundingClientRect()
      if (a.right >= b.left || a.height > 26 || b.height > 34 || b.right > rect.right)
        issues.push(row.textContent)
    }
    return issues
  })
  if (process.env.CAPTURE) await p.screenshot({ path: `test-results/briefing/${name}.png` })
  assert.deepEqual(issues, [], name)
}
async function test(touch) {
  const p = await browser.newPage({ hasTouch: touch, isMobile: touch })
  p.setDefaultTimeout(10000)
  p.on('pageerror', (error) => errors.push(error.message))
  await returningDriver(p)
  await p.addInitScript((withPad) => {
    localStorage.setItem('rgp1-input-mode', 'controller')
    localStorage.setItem('rgp1-key-steer', '1')
    const idle = {
      id: 'Standard pad',
      index: 0,
      connected: true,
      mapping: 'standard',
      axes: [0, 0, 0, 0],
      buttons: [],
    }
    Object.defineProperty(navigator, 'getGamepads', { value: () => (withPad ? [idle] : []) })
  }, touch)
  await p.goto(base)
  if (touch) await p.locator('.pad-guide').waitFor()
  const before = await prefs(p)
  const press = async (a) => button(p, a)[touch ? 'tap' : 'click']()
  await press('help')
  await verify(p, false)
  const sizes = touch
    ? [
        [320, 568],
        [390, 844],
        [568, 320],
        [740, 360],
        [768, 1024],
      ]
    : [
        [1152, 720],
        [1440, 900],
        [849, 818],
      ]
  for (const [width, height] of sizes) {
    await p.setViewportSize({ width, height })
    await press('help-keys')
    await fit(p, false)
    await press('help-pad')
    await fit(p, true)
  }
  await p.keyboard.press('ArrowLeft')
  await verify(p, false)
  await p.keyboard.press('ArrowRight')
  await verify(p, true)
  await p.keyboard.press('w')
  await verify(p, true)
  const sheet = p.locator('#sheet')
  await p.keyboard.press('ArrowDown')
  assert.ok(await sheet.evaluate((el) => el === document.activeElement))
  await p.keyboard.press('PageDown')
  await p.waitForFunction(() => document.querySelector('#sheet').scrollTop > 0)
  await press('help-keys')
  await verify(p, false)
  assert.ok(await sheet.evaluate((el) => el.scrollTop > 0))
  if (touch) {
    // Switching back to a connected controller must leave Keyboard selected.
    const position = await p.locator('.binding-tabs').boundingBox()
    await p.evaluate(async () => {
      const pad = navigator.getGamepads()[0]
      for (const pressed of [true, false]) {
        pad.buttons[0] = { pressed, value: Number(pressed) }
        await new Promise(requestAnimationFrame)
      }
    })
    await p.locator('.pad-guide').waitFor()
    await verify(p, false)
    assert.deepEqual(await p.locator('.binding-tabs').boundingBox(), position)
    await sheet.evaluate((el) => (el.scrollTop = 0))
    for (const [width, height] of sizes) {
      await p.setViewportSize({ width, height })
      await fit(p, false, '-pad')
    }
    // The pointerdown that hides the controller guide must not move the target.
    await p.setViewportSize({ width: 320, height: 568 })
    await press('help-pad')
    await verify(p, true)
  }
  await p.keyboard.press('Escape')
  await p.locator('.home #sheet').waitFor()
  await p.locator('.home [data-a="help"]:focus').waitFor()
  await p.keyboard.press('Enter')
  await verify(p, false)
  await button(p, 'back').press('Enter')
  await p.locator('.home [data-a="help"]:focus').waitFor()
  assert.deepEqual(await prefs(p), before)
  await click(p, 'multi')
  await p.locator('#code').fill('ABC34')
  await click(p, 'help')
  await click(p, 'help-pad')
  await click(p, 'back')
  assert.equal(await p.locator('#code').inputValue(), 'ABC34')
  await click(p, 'back')
  await click(p, 'single')
  await click(p, 'laps-3')
  await click(p, 'garage')
  await click(p, 'team-next')
  await click(p, 'transmission-manual')
  const draft = await sheet.innerText()
  await click(p, 'help')
  await click(p, 'help-pad')
  await click(p, 'briefing')
  await click(p, 'briefing-next')
  await p.keyboard.press('Escape')
  assert.equal(await sheet.innerText(), draft)
  await click(p, 'back')
  await p.locator('[data-a="laps-3"].active').waitFor()
  assert.deepEqual(await prefs(p), before)
  await p.close()
}

try {
  await test(false)
  await test(true)
  assert.deepEqual(errors, [])
  console.log(
    'Keyboard and Controller bindings, idle pad, tabs, scroll, input preferences, room and garage return passed',
  )
} finally {
  await browser.close()
}
