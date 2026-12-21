// Run against a local build. Never point seeded laps at a supplied URL.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium } from 'playwright'
import { menuCover } from '../support/menu-cover.mjs'
import { weekStart } from '../../src/net/leaderboard-week.js'
import { NAME_KEY } from '../../src/net/driver-name.js'

const shots = 'test-results/home-leaderboard/'
mkdirSync(shots, { recursive: true })
const dir = mkdtempSync(join(tmpdir(), 'rgp-home-'))
const server = spawn(process.execPath, ['server.js'], {
  env: { ...process.env, PORT: '0', PLAYER_DATA_DIR: dir, RAILWAY_VOLUME_MOUNT_PATH: '' },
  stdio: ['ignore', 'pipe', 'inherit'],
})
const desktop = { width: 1440, height: 900 }
const phone = { width: 390, height: 844 }
const errors = []
let browser
try {
  const [line] = await once(server.stdout, 'data', { signal: AbortSignal.timeout(5000) })
  const base = 'http://127.0.0.1:' + /listening on (\d+)/.exec(line)[1]
  const laps = [
    ['Jon Bell', 122060],
    ['Lina Park', 113172],
    ['Kai Nakamura', 115004],
    ['Alexandra Winter', 113172],
    ['Mei Li', 117300, 'hard'],
  ]
  for (const [nickname, ms, board = 'intermediate'] of laps) {
    const response = await fetch(base + '/api/leaderboard/laps', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Leaderboard-Token': crypto.randomUUID().replaceAll('-', ''),
      },
      body: JSON.stringify({ board, ms, nickname, invalid: false, input: 'keyboard', gearbox: 'automatic' }),
    })
    assert.equal(response.status, 200, await response.text())
  }
  browser = await chromium.launch({
    channel: process.env.CHANNEL || 'chrome',
    args: ['--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
  })
  const open = async (options = {}) => {
    const page = await browser.newPage({ viewport: desktop, ...options })
    page.on('pageerror', (e) => errors.push(e.message))
    page.setDefaultTimeout(12000)
    return page
  }
  const action = (page, name) => page.locator(`[data-a="${name}"]`)
  const full = (page) => page.getByRole('button', { name: 'View full leaderboard', exact: true })
  const capture = async (page, label) => {
    await menuCover(page)
    await page.screenshot({ path: shots + label + '.png' })
  }
  const board = async (page, difficulty) => {
    await page.locator(`[data-a="lb-${difficulty}"][aria-pressed=true]`).waitFor()
    await page.locator('[data-a="lb-all"][aria-pressed=true]').waitFor()
    assert.equal(await page.locator('.home-board, .name-prompt, #hud').count(), 0)
  }
  const fit = async (page) => {
    await menuCover(page)
    const issues = await page.evaluate(() => {
      const card = document.querySelector('.home-board').getBoundingClientRect()
      const problems = []
      const clocks = [...document.querySelectorAll('.home-lap strong')].map(
        (el) => el.getBoundingClientRect().right,
      )
      if (new Set(clocks).size !== 1) problems.push('lap alignment')
      if (card.right > innerWidth || card.left < 0 || card.bottom > innerHeight || card.top < 0)
        problems.push('panel bounds')
      for (const el of document.querySelectorAll(
        'header, .introduction, .mode, .home-guides, footer, .pad-guide:not([hidden])',
      )) {
        const r = el.getBoundingClientRect()
        if (r.bottom > card.top && r.top < card.bottom && r.right > card.left && r.left < card.right)
          problems.push(el.className || el.tagName)
      }
      // The skewed mode backgrounds extend beyond their buttons by design.
      for (const el of document.querySelectorAll(
        '.home-lap strong, .home-scope, #sheet button, .home-guides a',
      )) {
        const r = el.getBoundingClientRect()
        if (
          (!el.matches('.mode') && el.scrollWidth > el.clientWidth + 1) ||
          !el.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2))
        )
          problems.push(el.textContent)
      }
      return problems
    })
    assert.deepEqual(issues, [], JSON.stringify(page.viewportSize()))
  }
  const page = await open()
  const traffic = []
  page.on('request', (req) => {
    if (new URL(req.url()).pathname.startsWith('/api/'))
      traffic.push(req.method() + ' ' + req.url().slice(base.length))
  })
  await page.goto(base)
  await action(page, 'briefing-skip').click()
  const rows = page.locator('.home-lap')
  await rows.first().waitFor()
  assert.equal(await page.locator('[data-a="leaderboard"]').count(), 1)
  assert.match(await page.locator('.home-scope').textContent(), /Intermediate · All time/)
  const top = [
    ['1', 'Lina Park', '1:53.172'],
    ['2', 'Alexandra Winter', '1:53.172'],
    ['3', 'Kai Nakamura', '1:55.004'],
  ]
  assert.deepEqual(
    await rows.evaluateAll((els) => els.map((el) => [...el.children].map((c) => c.textContent))),
    top,
  )
  await fit(page)
  assert.ok((await page.locator('.home-board').boundingBox()).x > desktop.width / 2)
  await capture(page, 'desktop')
  await full(page).click()
  await board(page, 'intermediate')
  const table = page.locator('#board-rows tbody tr')
  await table.first().waitFor()
  assert.deepEqual(
    await table.evaluateAll((els) =>
      els.map((el) => [...el.querySelectorAll('.lb-pos, .lb-name span, .lb-time')].map((c) => c.textContent)),
    ),
    [...top, ['4', 'Jon Bell', '2:02.060']],
  )
  await capture(page, 'board')
  await action(page, 'back').click()
  // The app records one page visit before the briefing. Browsing the
  // standings must add only reads, never another visit or a lap report.
  assert.equal(traffic.shift(), 'POST /api/visit')
  assert.deepEqual(traffic, ['GET /api/leaderboard?board=intermediate&period=all'])
  assert.ok(await full(page).evaluate((el) => el === document.activeElement))
  await page.keyboard.press('ArrowUp')
  await page.keyboard.press('ArrowDown')
  const focus = async (p) => {
    assert.ok(
      await full(p).evaluate(
        (el) => el === document.activeElement && getComputedStyle(el).outlineColor === 'rgb(254, 199, 92)',
      ),
    )
  }
  await focus(page)
  await page.keyboard.press('Enter')
  await board(page, 'intermediate')
  await action(page, 'lb-hard').click()
  await action(page, 'lb-week').click()
  await table.first().waitFor()
  await page.keyboard.press('Escape')
  await rows.filter({ hasText: 'Mei Li' }).waitFor()
  assert.equal(await rows.count(), 1)
  assert.match(await page.locator('.home-scope').textContent(), /Hard · All time/)
  await full(page).click()
  await board(page, 'hard')
  await action(page, 'lb-beginner').click()
  await action(page, 'back').click()
  await page.getByText('No ranked laps yet').waitFor()
  assert.equal(await rows.count(), 0)
  await capture(page, 'empty')
  await full(page).click()
  await board(page, 'beginner')
  assert.ok(traffic.every((entry) => entry.startsWith('GET /api/leaderboard?')))
  assert.equal(await page.evaluate(() => localStorage.getItem('rgp1-leaderboard-token')), null)
  await page.close()
  console.log(
    'Top three, tie, fourth on full board, keyboard focus, difficulty, period, one and zero entries passed',
  )

  const mobile = await open({ viewport: phone, isMobile: true, hasTouch: true })
  await mobile.goto(base)
  await action(mobile, 'briefing-skip').tap()
  await mobile.locator('.home-lap').first().waitFor()
  for (const [width, height] of [
    [390, 844],
    [375, 667],
    [320, 568],
    [812, 375],
    [568, 320],
    [480, 320],
    [600, 610],
    [768, 1024],
    [1024, 768],
    [1280, 720],
  ]) {
    await mobile.setViewportSize({ width, height })
    await capture(mobile, width + 'x' + height)
    await fit(mobile)
    if (width === 390 || width === 568) {
      await full(mobile).tap()
      await board(mobile, 'intermediate')
      await action(mobile, 'back').tap()
      await mobile.locator('.home-lap').first().waitFor()
    }
  }
  await mobile.close()
  console.log('Touch emulation, portrait, short landscape, tablet and desktop bounds passed')

  const pad = await open()
  await pad.addInitScript(() => {
    sessionStorage.setItem('rgp1-briefing-v1', 'seen')
    const buttons = Array.from({ length: 18 }, () => ({ pressed: false, value: 0 }))
    const device = {
      index: 0,
      id: 'DualSense',
      mapping: 'standard',
      connected: true,
      axes: [0, 0, 0, 0],
      buttons,
    }
    Object.defineProperty(navigator, 'getGamepads', { value: () => [device] })
  })
  const press = (...ids) =>
    pad.evaluate(async (ids) => {
      for (const id of ids) {
        const buttons = navigator.getGamepads()[0].buttons
        buttons[id] = { pressed: true, value: 1 }
        await new Promise(requestAnimationFrame)
        buttons[id] = { pressed: false, value: 0 }
        await new Promise(requestAnimationFrame)
        await new Promise(requestAnimationFrame)
      }
    }, ids)
  await pad.goto(base)
  await pad.locator('[data-a=single]:focus').waitFor()
  await press(13, 13, 13, 13)
  await focus(pad)
  await press(0)
  await board(pad, 'intermediate')
  await pad.locator('.leaderboard :focus').waitFor()
  await press(1)
  await focus(pad)
  await pad.setViewportSize({ width: 568, height: 320 })
  await fit(pad)
  await capture(pad, 'controller')
  // Switching away from a controller hides its guide on pointerdown.
  // The target must still be under the mouse when the button is released.
  for (const viewport of [{ width: 320, height: 568 }, phone]) {
    await pad.setViewportSize(viewport)
    await fit(pad)
    const guide = await pad.locator('.pad-guide').boundingBox()
    const footer = await pad.locator('footer').boundingBox()
    assert.ok(guide.y >= footer.y + footer.height && guide.y + guide.height <= viewport.height)
  }
  await capture(pad, 'controller-portrait')
  const card = pad.locator('.home-board')
  const bounds = await card.boundingBox()
  const target = await full(pad).boundingBox()
  await pad.mouse.move(target.x + target.width / 2, target.y + target.height / 2)
  await pad.mouse.down()
  await pad.locator('.pad-guide').waitFor({ state: 'hidden' })
  assert.deepEqual(await card.boundingBox(), bounds)
  await pad.mouse.up()
  await board(pad, 'intermediate')
  await pad.close()
  console.log('Simulated standard controller D-pad, Cross, Circle and handoff to mouse passed')

  const slow = await open()
  await slow.addInitScript(() => sessionStorage.setItem('rgp1-briefing-v1', 'seen'))
  const gate = Promise.withResolvers()
  let reads = 0
  await slow.route('**/api/leaderboard?*', async (route) => {
    if (++reads === 1) {
      await gate.promise
      return route.continue()
    }
    await route.fulfill({ status: 503, json: {} })
  })
  await slow.goto(base)
  await slow.getByText('Loading lap times…').waitFor()
  await full(slow).click()
  await board(slow, 'intermediate')
  await action(slow, 'lb-hard').click()
  await action(slow, 'back').click()
  await slow.getByText('Lap times unavailable right now.').waitFor()
  const delivered = slow.waitForResponse('**/api/leaderboard?board=intermediate*')
  gate.resolve()
  await (await delivered).finished()
  await capture(slow, 'unavailable')
  assert.equal(await slow.locator('.home-lap').count(), 0)
  await full(slow).click()
  await slow.locator('#board-rows').filter({ hasText: 'unavailable right now' }).waitFor()
  assert.equal(reads, 2)
  await action(slow, 'back').click()
  await action(slow, 'single').click()
  await slow.locator('.single #sheet').waitFor()
  assert.equal(await slow.locator('.home-board').count(), 0)
  await slow.close()
  console.log('Slow stale response, failure, no duplicate reads and Single player passed')

  // Only an explicit board open retries an already saved lap. Exercise
  // the existing recovery path with the original on-disk pending format.
  const saved = await open()
  await saved.addInitScript(
    ({ key, week }) => {
      sessionStorage.setItem('rgp1-briefing-v1', 'seen')
      localStorage.setItem(key, 'Nia Lane')
      localStorage.setItem(
        'rgp1-board-pending',
        JSON.stringify({
          intermediate: { week, ms: 110005, input: 'keyboard', gearbox: 'automatic' },
        }),
      )
    },
    { key: NAME_KEY, week: weekStart(Date.now()) },
  )
  let submissions = 0
  saved.on('request', (req) => {
    if (req.url().endsWith('/api/leaderboard/laps')) submissions++
  })
  await saved.goto(base)
  await saved.locator('.home-lap').first().waitFor()
  await action(saved, 'help').click()
  await action(saved, 'back').first().click()
  await saved.locator('.home-lap').first().waitFor()
  assert.equal(submissions, 0)
  await saved.route('**/api/leaderboard/laps', (route) => route.fulfill({ status: 503, json: {} }), {
    times: 1,
  })
  await full(saved).click()
  await saved.locator('#board-own [data-a="board-retry"]').waitFor()
  await action(saved, 'back').click()
  await saved.locator('.home-lap').first().waitFor()
  assert.equal(submissions, 1)
  assert.ok(await saved.evaluate(() => localStorage.getItem('rgp1-board-pending-intermediate')))
  await full(saved).click()
  await saved.locator('#board-rows tr.you').filter({ hasText: 'Nia Lane' }).waitFor()
  await action(saved, 'back').click()
  await saved.locator('.home-lap').first().filter({ hasText: 'Nia Lane' }).waitFor()
  assert.equal(submissions, 2)
  assert.equal(await saved.evaluate(() => localStorage.getItem('rgp1-board-pending-intermediate')), null)
  // The keyboard Play shortcut works while a read is still outstanding.
  const held = Promise.withResolvers()
  await saved.route('**/api/leaderboard?*', async (route) => {
    await held.promise
    await route.continue()
  })
  await saved.reload()
  await saved.getByText('Loading lap times…').waitFor()
  await saved.keyboard.press('Enter')
  await saved.locator('.single #sheet').waitFor()
  const finish = saved.waitForResponse('**/api/leaderboard?*')
  held.resolve()
  await (await finish).finished()
  assert.equal(await saved.locator('.home-board, .name-prompt').count(), 0)
  await saved.close()
  console.log('Passive Home and Back never submit, explicit open still recovers an authorized lap')
  assert.deepEqual(errors, [])
} finally {
  await browser?.close()
  server.kill()
  rmSync(dir, { recursive: true, force: true })
}
