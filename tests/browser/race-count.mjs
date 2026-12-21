import { returningDriver } from '../support/returning-driver.mjs'
import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { spawn, execFileSync } from 'node:child_process'
import { once } from 'node:events'
import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'

const dir = mkdtempSync(join(tmpdir(), 'rgp-races-browser-'))
const env = { ...process.env, PORT: '0', PLAYER_DATA_DIR: dir }
const report = () => execFileSync(process.execPath, ['server/race-count.js'], { env, encoding: 'utf8' })
const counted = () =>
  / since \S+ \S+ UTC \(counted: (\d+) solo, (\d+) multiplayer\)/.exec(report()).slice(1).map(Number)
const practice = () => Number(/^Practice sessions since then: (\d+)$/m.exec(report())[1])
const server = spawn(process.execPath, ['server.js'], { env })
let browser
try {
  const [data] = await once(server.stdout, 'data', { signal: AbortSignal.timeout(5000) })
  const base = 'http://127.0.0.1:' + /listening on (\d+)/.exec(data)[1]
  browser = await chromium.launch({
    channel: process.env.CHANNEL || 'chrome',
    args: ['--enable-unsafe-swiftshader'],
  })
  const context = await browser.newContext()
  async function open(actions, start) {
    const page = await context.newPage()
    page.setDefaultTimeout(12000)
    const reports = []
    page.on('request', (r) => r.url().endsWith('/api/raced') && reports.push(r))
    await returningDriver(page)
    await page.goto(base)
    const click = (action) =>
      page
        .locator('[data-a="' + action + '"]')
        .first()
        .click()
    for (const action of actions) await click(action)
    await page
      .locator('[data-a="' + start + '"]')
      .first()
      .waitFor()
    return { page, reports, click }
  }
  for (const [start, kind, after, sessions] of [
    ['go', 'solo', [1, 0], 0],
    ['practice', 'practice', [1, 0], 1],
  ]) {
    const { page, click } = await open(['single'], start)
    const [response] = await Promise.all([page.waitForResponse('**/api/raced'), click(start)])
    assert.equal(response.status(), 204)
    assert.equal(await response.request().headerValue('x-race'), kind)
    assert.equal(await response.request().headerValue('referer'), null)
    assert.deepEqual(counted(), after)
    assert.equal(practice(), sessions)
    await page.close()
  }
  const online = await open(['multi', 'create'], 'start')
  await Promise.all([online.page.waitForResponse('**/api/played'), online.click('start')])
  await online.page.waitForTimeout(1000)
  assert.equal(online.reports.length, 0, 'online races are counted by the server only')
  assert.deepEqual(counted(), [1, 1])
  await online.page.close()
  console.log('Solo race, practice and private room counts passed')
} finally {
  await browser?.close()
  server.kill()
  rmSync(dir, { recursive: true, force: true })
}
