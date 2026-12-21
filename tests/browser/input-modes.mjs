// Real app, real key events. Read the steering values a room client sends,
// so the check covers exactly what the server and prediction receive.
import assert from 'node:assert/strict'
import { namedDriver } from '../support/returning-driver.mjs'
import { chromium } from 'playwright'

const base = process.env.URL || 'http://localhost:5173'
const browser = await chromium.launch({
  channel: process.env.CHANNEL || 'chrome',
  args: ['--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--disable-renderer-backgrounding'],
})
const errors = []

async function open({ idlePad = false, blockStorage = false } = {}) {
  const context = await browser.newContext({ viewport: { width: 1180, height: 680 } })
  const page = await context.newPage()
  page.on('pageerror', (e) => errors.push(e.message))
  page.setDefaultTimeout(30000)
  await page.addInitScript(
    ([idlePad, blockStorage]) => {
      if (blockStorage)
        Object.defineProperty(window, 'localStorage', {
          get() {
            throw new DOMException('Storage disabled', 'SecurityError')
          },
        })
      if (idlePad) {
        // A connected standard pad that nobody touches.
        const pad = {
          id: 'Idle (STANDARD GAMEPAD)',
          index: 0,
          mapping: 'standard',
          connected: true,
          axes: [0.02, -0.03, 0, 0],
          buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })),
        }
        Object.defineProperty(navigator, 'getGamepads', { value: () => [pad] })
      }
    },
    [idlePad, blockStorage],
  )
  const sent = []
  page.on('websocket', (socket) =>
    socket.on('framesent', ({ payload }) => {
      const m = JSON.parse(payload)
      if (m.type === 'input') sent.push({ at: Date.now(), steer: m.steer, gas: m.gas })
    }),
  )
  if (!blockStorage) await namedDriver(page)
  await page.goto(base)
  await page.locator('[data-a="briefing-skip"]').click()
  return { page, context, sent }
}
const click = (page, a) => page.locator(`button[data-a="${a}"]`).first().click()

async function cockpit(page) {
  // Escape cancels the loading dialog until the cockpit is ready.
  await page.locator('#speed').waitFor()
  await page.keyboard.press('Escape')
  await click(page, 'controls')
  return page.locator('.controls-panel')
}
async function launchRoom({ page }) {
  await click(page, 'multi')
  await click(page, 'create')
  await click(page, 'start')
  await page.locator('#signal').waitFor()
  await page.keyboard.down('w')
  await page.keyboard.down('Shift')
  await page.locator('#signal b').filter({ hasText: 'GO' }).waitFor()
  await page.keyboard.up('Shift')
  await page.waitForFunction(() => Number(document.querySelector('#speed')?.textContent) > 30)
}
// Hold a key and return what was sent while it was held and just after.
async function hold({ page, sent }, key, ms) {
  await page.waitForTimeout(200)
  sent.length = 0
  await page.keyboard.down(key)
  await page.waitForTimeout(ms)
  await page.keyboard.up(key)
  const released = sent.length
  await page.waitForTimeout(400)
  return { held: sent.slice(0, released), after: sent.slice(released) }
}

// Auto, with an idle controller connected: keys ramp and the HUD names keys.
const auto = await open({ idlePad: true })
await launchRoom(auto)
const tap = await hold(auto, 'd', 100)
const tapPeak = Math.max(...tap.held.map((s) => s.steer))
assert.ok(tapPeak > 0.05 && tapPeak < 0.4, 'a 100 ms tap sends a partial turn, got ' + tapPeak)
const turn = await hold(auto, 'a', 700)
const first = turn.held.find((s) => s.steer)
assert.ok(first.steer > -0.4, 'the first sample of a hold is partial, got ' + first.steer)
assert.equal(Math.min(...turn.held.map((s) => s.steer)), -1)
assert.equal(turn.after.at(-1).steer, 0)
const centred = turn.after.findIndex((s) => s.steer === 0)
assert.ok(centred >= 0 && turn.after[centred].at - turn.after[0].at < 250)
console.log(
  `Auto with an idle pad: 100 ms tap sent ${tapPeak.toFixed(3)}, a hold reached full and released to 0`,
)

// Controller override: keys are instant again. The choice survives a reload.
// Key steering only applies to the keyboard profile, so Controller shows it
// as unused with both buttons disabled, and keeps the saved choice.
const steering = (panel, text, disabled) =>
  Promise.all([
    panel.locator('.stepper', { hasText: 'Key steering' }).locator('b', { hasText: text }).waitFor(),
    ...['steering-prev', 'steering-next'].map(async (a) =>
      assert.equal(await panel.locator(`[data-a="${a}"]`).isDisabled(), disabled, a),
    ),
  ])
let panel = await cockpit(auto.page)
await panel.getByText('Auto · Keyboard').waitFor()
await steering(panel, 'Standard', false)
await click(auto.page, 'steering-next')
await steering(panel, 'Quick', false)
await click(auto.page, 'input-prev')
await panel.getByText('Controller', { exact: true }).waitFor()
await steering(panel, 'Not used', true)
await click(auto.page, 'resume')
const direct = await hold(auto, 'a', 100)
assert.equal(direct.held.find((s) => s.steer).steer, -1)
assert.deepEqual(
  await auto.page.evaluate(() => [
    localStorage.getItem('rgp1-input-mode'),
    localStorage.getItem('rgp1-key-steer'),
  ]),
  ['controller', '1'],
)
await auto.page.reload()
await click(auto.page, 'single')
await click(auto.page, 'practice')
panel = await cockpit(auto.page)
await panel.getByText('Controller', { exact: true }).waitFor()
await steering(panel, 'Not used', true)
await click(auto.page, 'input-next')
await panel.getByText(/Auto · /).waitFor()
await steering(panel, 'Quick', false)
await auto.context.close()
console.log('Controller override sent an instant full turn; mode and sensitivity survived a reload')

// Blocked storage falls back to Auto and still lets the player choose.
const blocked = await open({ blockStorage: true })
await click(blocked.page, 'single')
await click(blocked.page, 'practice')
panel = await cockpit(blocked.page)
await panel.getByText('Auto · Keyboard').waitFor()
await click(blocked.page, 'input-next')
await panel.getByText('Keyboard', { exact: true }).waitFor()
await click(blocked.page, 'steering-prev')
await panel.getByText('Gentle', { exact: true }).waitFor()
await blocked.context.close()
console.log('Blocked storage defaults to Auto and accepts a session-only override')

await browser.close()
assert.deepEqual(errors, [])
