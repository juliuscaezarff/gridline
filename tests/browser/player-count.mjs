import { returningDriver } from '../support/returning-driver.mjs'
import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { spawn, execFileSync } from 'node:child_process'
import { once } from 'node:events'
import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'

const dir = mkdtempSync(join(tmpdir(), 'rgp-browser-'))
const env = { ...process.env, PORT: '0', PLAYER_DATA_DIR: dir }
const count = () => Number(execFileSync(process.execPath, ['server/player-count.js'], { env }))
const server = spawn(process.execPath, ['server.js'], { env })
let browser
try {
  const [data] = await once(server.stdout, 'data', { signal: AbortSignal.timeout(5000) })
  const base = 'http://127.0.0.1:' + /listening on (\d+)/.exec(data)[1]
  browser = await chromium.launch({
    channel: process.env.CHANNEL || 'chrome',
    args: ['--enable-unsafe-swiftshader'],
  })
  const solo = await browser.newContext()
  const online = await browser.newContext()
  for (const [context, actions, start, before, after] of [
    [solo, ['single'], 'go', 0, 1],
    [solo, ['single'], 'practice', 1, 1],
    [online, ['multi', 'create'], 'start', 1, 2],
  ]) {
    const page = await context.newPage()
    page.setDefaultTimeout(12000)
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
    assert.equal(count(), before)
    const [response] = await Promise.all([page.waitForResponse('**/api/played'), click(start)])
    assert.equal(response.status(), 204)
    assert.equal(await response.request().headerValue('referer'), null)
    assert.equal(count(), after)
    await page.close()
  }
  console.log('Solo, repeat practice and private race counts passed')
} finally {
  await browser?.close()
  server.kill()
  rmSync(dir, { recursive: true, force: true })
}
