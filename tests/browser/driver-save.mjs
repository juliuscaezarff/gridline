// A local, single-host check for version skew and a full storage quota.
import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { NAME_KEY } from '../../src/net/driver-name.js'
import { returningDriver } from '../support/returning-driver.mjs'

const base = new URL(process.env.URL || 'http://127.0.0.1:5173')
assert.ok(['localhost', '127.0.0.1'].includes(base.hostname))
const browser = await chromium.launch({
  channel: process.env.CHANNEL || 'chrome',
  args: ['--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
})
try {
  const page = await browser.newPage({ viewport: { width: 960, height: 640 } })
  const errors = []
  page.on('pageerror', (error) => errors.push(error.message))
  const click = (action) => page.locator(`[data-a="${action}"]`).first().click()
  const stored = () => page.evaluate((key) => localStorage.getItem(key), NAME_KEY)
  await returningDriver(page, 'Original')
  await page.routeWebSocket('**/race', (client) => {
    const server = client.connectToServer()
    client.onMessage((raw) => {
      const request = JSON.parse(raw)
      // Reproduce older client validation. The server handles the real
      // choice and sends its ordinary fallback, with no simulated reply.
      if (request.type === 'choose' && request.name === 'Older Browser') request.name = '<invalid>'
      server.send(JSON.stringify(request))
    })
  })
  await page.goto(base.origin)
  await click('multi')
  await click('create')
  await page.locator('.roster').waitFor()
  await click('garage')
  await click('driver-next')
  await page.fill('#driver-name', 'Older Browser')
  await click('save')
  await page.locator('#toast').filter({ hasText: 'roster name' }).waitFor()
  assert.equal(await page.inputValue('#driver-name'), 'Older Browser')
  assert.equal(await page.locator('[data-a="save"]').isEnabled(), true)
  assert.equal(await stored(), 'Original')
  await click('back')
  await page.locator('[data-a="start"]:enabled').waitFor()
  assert.equal(await page.locator('.roster span').textContent(), 'Lewis Hamilton')

  await page.evaluate((key) => {
    const set = Storage.prototype.setItem
    Storage.prototype.setItem = function (k, v) {
      if (k === key) throw new DOMException('Full', 'QuotaExceededError')
      set.call(this, k, v)
    }
    window.restoreStorage = () => (Storage.prototype.setItem = set)
  }, NAME_KEY)
  await click('garage')
  await page.fill('#driver-name', 'New Racer')
  await click('save')
  await page.locator('#toast').filter({ hasText: 'this tab only' }).waitFor()
  assert.equal(await stored(), 'Original')
  assert.equal(await page.locator('.roster span').textContent(), 'New Racer')
  await page.evaluate(() => window.restoreStorage())
  await click('garage')
  assert.equal(await page.inputValue('#driver-name'), 'New Racer')
  await click('save')
  await page.locator('[data-a="start"]:enabled').waitFor()
  assert.equal(await stored(), 'New Racer')
  assert.deepEqual(errors, [])
  console.log('Roster fallback, host start, session-only rename and later save passed')
} finally {
  await browser.close()
}
