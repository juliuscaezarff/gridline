// Run after npm run build. All requests go to a temporary loopback server.
import assert from 'node:assert/strict'
import { existsSync, mkdirSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { chromium } from 'playwright'
import { ownerOf } from '../../server/leaderboard.js'
import { openStore } from '../../server/leaderboard-store.js'
import { lapTime } from '../../src/ui/leaderboard-view.js'
import { fixture, listing, password, secret, seed, visibility } from '../support/admin-leaderboard.mjs'

const shots = 'test-results/admin-leaderboard'
mkdirSync(shots, { recursive: true })
const local = fixture()
const errors = []
const desktop = { width: 1280, height: 900 }
const phone = { width: 390, height: 844 }
const panel = (page) => page.locator('#panel-leaderboard')
const action = (page, verb) =>
  panel(page).getByRole('button', { name: new RegExp(`^${verb} Mira Vale, Intermediate,`) })
const watch = (page) => {
  page.on('pageerror', (e) => errors.push(e.message))
  page.setDefaultTimeout(15000)
  return page
}
async function signIn(page, base) {
  const login = await page.goto(base + '/admin')
  assert.equal(login.status(), 401)
  assert.equal(await panel(page).count(), 0)
  await page.fill('#password', password)
  await page.getByRole('button', { name: 'Sign in' }).click()
  await page.locator('#panel-leaderboard[data-state=ready]').waitFor()
}
async function capture(page, label) {
  for (const scheme of ['light', 'dark']) {
    await page.emulateMedia({ colorScheme: scheme })
    await page.evaluate(() => document.fonts.ready)
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), page.viewportSize().width)
    assert.ok(await panel(page).evaluate((el) => el.scrollWidth <= el.clientWidth))
    await panel(page).screenshot({ path: `${shots}/${label}-${page.viewportSize().width}-${scheme}.png` })
  }
}

// Compare whole anonymous responses across the round trip, including the
// unaffected difficulty. Use a fresh browser context for each public check.
let browser
try {
  const base = await local.start()
  browser = await chromium.launch({ channel: process.env.CHANNEL || 'chrome' })
  const admin = watch(await browser.newPage({ viewport: desktop }))
  await signIn(admin, base)
  await panel(admin).getByText('No laps have been submitted yet.').waitFor()
  const rows = seed(local.file)
  const target = rows.find((e) => e.board === 'intermediate' && e.nickname === 'Mira Vale')
  const id = target.id
  await panel(admin).getByRole('button', { name: 'Refresh entries' }).click()
  await action(admin, 'Hide').waitFor()
  assert.equal(await panel(admin).getByRole('listitem').count(), 4)
  assert.equal(
    await panel(admin)
      .getByRole('button', { name: /^Restore Night Shift/ })
      .count(),
    1,
  )
  assert.equal(await panel(admin).getByText('1:52.345').count(), 1)
  const privateValues = [secret, ownerOf(secret).toString('hex'), password]
  const html = await admin.content()
  for (const value of privateValues) assert.ok(!html.includes(value))
  await capture(admin, 'entries')

  const mobile = watch(await browser.newPage({ viewport: phone, isMobile: true, hasTouch: true }))
  await signIn(mobile, base)
  await capture(mobile, 'entries')
  await panel(mobile).getByRole('combobox').selectOption('beginner')
  await panel(mobile).getByText('No matching entries.').waitFor()
  await panel(mobile).getByRole('combobox').selectOption('intermediate')
  await panel(mobile).getByRole('button', { name: 'Hidden', exact: true }).tap()
  assert.deepEqual(await panel(mobile).locator('bdi').allTextContents(), ['Night Shift'])

  const hasPreview = existsSync(new URL('../../src/ui/home-leaderboard.js', import.meta.url))
  const home = hasPreview && watch(await browser.newPage({ viewport: desktop }))
  if (home) await home.addInitScript(() => sessionStorage.setItem('rgp1-briefing-v1', 'seen'))
  async function checkPublic(stage) {
    const hidden = stage === 'hidden'
    const fresh = watch(await browser.newPage({ viewport: hidden ? phone : desktop }))
    const views = {}
    for (const board of ['intermediate', 'hard']) {
      for (const period of ['all', 'week']) {
        const query = `?board=${board}&period=${period}`
        const expected =
          board === 'hard'
            ? [['Mira Vale', 119322]]
            : [
                ...(hidden ? [] : [['Mira Vale', period === 'week' ? 114678 : 112345]]),
                ["Finn O'Neil", 118765],
              ]
        const result = await fetch(base + '/api/leaderboard' + query)
        assert.equal(result.status, 200)
        assert.equal(result.headers.get('cache-control'), 'no-store')
        const view = await result.json()
        views[query] = view
        assert.equal(view.you, null)
        assert.equal(view.total, expected.length)
        assert.deepEqual(
          view.entries.map((e) => [e.rank, e.nickname, e.ms]),
          expected.map((e, i) => [i + 1, ...e]),
        )
        for (const entry of view.entries)
          assert.deepEqual(Object.keys(entry).sort(), ['date', 'gearbox', 'input', 'ms', 'nickname', 'rank'])
        const response = await fresh.goto(base + '/leaderboard' + query)
        assert.equal(response.status(), 200)
        const rendered = await fresh
          .locator('.lb-table tbody tr')
          .evaluateAll((els) =>
            els.map((el) =>
              [...el.querySelectorAll('.lb-pos, .lb-name span, .lb-time')].map((cell) => cell.textContent),
            ),
          )
        assert.deepEqual(
          rendered,
          expected.map(([name, ms], i) => [String(i + 1), name, lapTime(ms)]),
        )
        const output = JSON.stringify(view) + (await fresh.content())
        for (const value of [...privateValues, ...rows.map((r) => r.id), 'Night Shift'])
          assert.ok(!output.includes(value), 'private fields stay out of public views')
        if (board === 'intermediate') {
          if (hidden) assert.ok(!output.includes('Mira Vale'))
          await fresh.screenshot({ path: `${shots}/public-${period}-${stage}.png`, fullPage: true })
          if (home && period === 'all') {
            if (stage === 'initial') await home.goto(base)
            else await home.reload()
            await home.locator('.home-lap').first().waitFor()
            assert.deepEqual(
              await home
                .locator('.home-lap')
                .evaluateAll((els) => els.map((el) => [...el.children].map((cell) => cell.textContent))),
              rendered,
            )
            await home.locator('.home-board').screenshot({ path: `${shots}/home-${stage}.png` })
          }
        }
      }
    }
    await fresh.close()
    console.log(
      `${stage} · anonymous API and fresh HTML agree on both periods and both difficulties${home ? ' and Home matches' : ''}`,
    )
    return views
  }
  const initial = await checkPublic('initial')

  // A real SQLite write lock must not yield a false success.
  const db = new DatabaseSync(local.file)
  try {
    db.exec('BEGIN IMMEDIATE')
    await action(admin, 'Hide').click()
    await panel(admin).getByRole('alert').waitFor()
    await capture(admin, 'locked')
  } finally {
    db.close()
  }
  await panel(admin).getByRole('button', { name: 'Refresh entries' }).click()
  await action(admin, 'Hide').waitFor()
  async function change(page, hidden) {
    const button = action(page, hidden ? 'Hide' : 'Restore')
    const result = page.waitForResponse((response) => response.url() === base + visibility)
    if (hidden) await button.press('Enter')
    else await button.tap()
    const response = await result
    assert.equal(response.status(), 204)
    assert.equal(response.headers()['cache-control'], 'no-store')
    assert.deepEqual(response.request().postDataJSON(), { id, hidden })
    await action(page, hidden ? 'Restore' : 'Hide').waitFor()
    await panel(page)
      .getByRole('status')
      .filter({ hasText: hidden ? 'Hidden · Mira' : 'Restored · Mira' })
      .waitFor()
  }
  await change(admin, true)
  assert.ok(await action(admin, 'Restore').evaluate((el) => el === document.activeElement))
  const hidden = await checkPublic('hidden')
  for (const period of ['all', 'week']) {
    const key = '?board=hard&period=' + period
    assert.deepEqual(hidden[key], initial[key])
  }
  await admin.reload()
  await action(admin, 'Restore').waitFor()
  await capture(admin, 'hidden')
  await mobile.getByRole('button', { name: 'Refresh all panels' }).tap()
  await action(mobile, 'Restore').waitFor()
  assert.deepEqual(await panel(mobile).locator('bdi').allTextContents(), ['Night Shift', 'Mira Vale'])
  await panel(mobile).getByRole('button', { name: 'All', exact: true }).tap()
  await capture(mobile, 'hidden')
  await change(mobile, false)
  assert.deepEqual(await checkPublic('restored'), initial)
  await mobile.reload()
  await action(mobile, 'Hide').waitFor()
  await capture(mobile, 'restored')

  // Corrupt local fixture bypassing name validation. It must remain text.
  const extra = openStore(local.file)
  try {
    for (let i = 0; i < 10; i++)
      extra.submit(ownerOf(String(i)), {
        ...target,
        ms: 120000 + i,
        nickname: i ? 'Mira Vale' : '<img src=x>',
      })
  } finally {
    extra.close()
  }
  await mobile.reload()
  await panel(mobile).getByRole('button', { name: 'Next' }).tap()
  assert.equal(await panel(mobile).getByRole('listitem').count(), 4)
  await panel(mobile).getByRole('button', { name: 'Previous' }).tap()
  assert.equal(await panel(mobile).getByText('<img src=x>').count(), 1)
  assert.equal(await panel(mobile).locator('img').count(), 0)
  await panel(mobile).getByRole('searchbox').fill(id)
  assert.equal(await panel(mobile).getByRole('listitem').count(), 1)
  await action(mobile, 'Hide').waitFor()
  await mobile.context().clearCookies()
  await action(mobile, 'Hide').tap()
  await mobile.locator('#password').waitFor()
  assert.equal((await mobile.request.get(base + listing)).status(), 401)
  for (const value of [...privateValues, id, 'Mira Vale', 'Night Shift'])
    assert.ok(!local.logs().includes(value))
  const offline = await local.start({ storage: false })
  const unavailable = watch(await browser.newPage({ viewport: phone, isMobile: true, hasTouch: true }))
  await signIn(unavailable, offline)
  await panel(unavailable)
    .getByText(/leaderboard is unavailable/)
    .waitFor()
  await capture(unavailable, 'unavailable')
  assert.deepEqual(errors, [])
  console.log(`Leaderboard moderation passed. Screenshots in ${shots}/`)
} finally {
  await browser?.close()
  await local.close()
}
