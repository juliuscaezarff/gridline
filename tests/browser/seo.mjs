// Production HTTP and browser checks. No real rooms are created or joined.
import { namedDriver } from '../support/returning-driver.mjs'
import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { menuCover } from '../support/menu-cover.mjs'

const base = new URL(process.env.URL || 'http://127.0.0.1:5173')
const origin = 'https://f1.ameeet.dev/'
const guide = 'how-to-play.html'
const url = (path = '') => new URL(path, base).href
const response = async (path) => {
  const res = await fetch(url(path), { signal: AbortSignal.timeout(15000) })
  assert.equal(res.status, 200, path)
  return res
}
const sitemap = await response('sitemap.xml')
assert.match(sitemap.headers.get('content-type'), /application\/xml/)
assert.deepEqual(
  Array.from((await sitemap.text()).matchAll(/<loc>([^<]+)<\/loc>/g), (m) => m[1]),
  [origin, origin + guide, origin + 'leaderboard'],
)
assert.ok((await (await response('robots.txt')).text()).includes('Sitemap: ' + origin + 'sitemap.xml'))
assert.equal((await fetch(url('missing-game-page'))).status, 404)
const browser = await chromium.launch({
  channel: process.env.CHANNEL || 'chrome',
  args: ['--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--disable-renderer-backgrounding'],
})
const errors = []
const create = async (options = {}) => {
  const page = await browser.newPage(options)
  await namedDriver(page)
  page.setDefaultTimeout(45000)
  page.on('pageerror', (error) => errors.push(error.message))
  return page
}
const click = (p, a) =>
  p
    .locator('[data-a="' + a + '"]')
    .first()
    .click()
const home = async (page) => {
  assert.equal(await page.locator('h1').count(), 1)
  assert.equal(await page.locator('main h1').textContent(), 'Gridline')
  assert.match(await page.locator('main').textContent(), /Race Formula cars at Sepang.*seven friends/)
  assert.equal(await page.locator('link[rel="canonical"]').getAttribute('href'), origin)
  assert.equal(
    JSON.parse(await page.locator('script[type="application/ld+json"]').textContent())['@type'],
    'VideoGame',
  )
  assert.doesNotMatch(
    await page.locator('meta[name=viewport]').getAttribute('content'),
    /user-scalable|maximum-scale/,
  )
}
try {
  const raw = await create({ javaScriptEnabled: false, viewport: { width: 320, height: 568 } })
  await raw.goto(url())
  await home(raw)
  await raw.getByRole('link', { name: 'How to play' }).click()
  await raw.waitForURL(url(guide))
  assert.equal(await raw.locator('link[rel="canonical"]').getAttribute('href'), origin + guide)
  assert.match(await raw.locator('h1').textContent(), /How to play Gridline/)
  const guideText = await raw.locator('main').innerText()
  assert.match(guideText, /Stops are optional, even in a race/)
  assert.match(guideText, /2.65 seconds, or 7.65 seconds/)
  assert.match(guideText, /You drive/)
  assert.match(guideText, /Garage on any difficulty\. Automatic shifts for you by default\. In Manual/)
  assert.match(guideText, /Even an automatic car needs the clutch/)
  assert.match(guideText, /Controller layout.*Race menu → Controls.*Auto-detect/s)
  assert.match(guideText, /Options on PlayStation or Menu \/ Start on Xbox or EvoFox to confirm/)
  assert.match(guideText, /Cross \(×\) \+ R2.*A \+ RT.*release only A/s)
  assert.doesNotMatch(guideText, /stop in your numbered box/)
  await raw.evaluate(() => document.fonts.ready)
  assert.equal(await raw.evaluate(() => document.documentElement.scrollWidth), 320)
  const splitLabels = await raw.locator('th').evaluateAll((labels) => {
    const line = document.createRange()
    return labels
      .filter((label) => {
        line.selectNodeContents(label)
        return line.getClientRects().length > 1
      })
      .map((label) => label.textContent)
  })
  assert.deepEqual(splitLabels, [], 'Control names must fit without splitting words')
  await raw.getByRole('link', { name: /Play now/i }).click()
  await raw.waitForURL(url())
  await raw.close()
  console.log('Public HTML, guide, robots and sitemap work without JavaScript.')

  const page = await create()
  const paths = []
  page.on('request', (req) => paths.push(new URL(req.url()).pathname))
  await page.goto(url('?utm_source=seo_check'))
  await page.getByRole('heading', { name: /Launch at lights out/i }).waitFor()
  await click(page, 'briefing-skip')
  await page.locator('#sheet').waitFor()
  await home(page)
  await page.getByRole('button', { name: 'Quick tutorial' }).waitFor()
  await page.getByRole('link', { name: 'How to play' }).waitFor()
  await page.getByRole('button', { name: /Charles Leclerc.*Ferrari/i }).waitFor()
  for (const [width, height] of [
    [1440, 900],
    [1024, 768],
    [812, 375],
    [568, 320],
    [480, 320],
    [390, 844],
    [320, 568],
    [768, 1024],
  ]) {
    await page.setViewportSize({ width, height })
    await menuCover(page)
    const problems = await page.evaluate(() => {
      const top = document.querySelector('header').getBoundingClientRect().bottom
      const bottom = document.querySelector('footer').getBoundingClientRect().top
      return [...document.querySelectorAll('#sheet button, .home-guides a')]
        .filter((el) => {
          const b = el.getBoundingClientRect()
          return (
            b.top < top ||
            b.left < 0 ||
            b.right > innerWidth ||
            b.bottom > bottom ||
            !el.contains(document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2))
          )
        })
        .map((el) => el.textContent)
    })
    if (process.env.CAPTURE)
      await page.screenshot({ path: 'test-results/seo/' + width + 'x' + height + '.jpg', quality: 90 })
    assert.deepEqual(problems, [], width + 'x' + height)
  }
  await click(page, 'help')
  await page.getByRole('heading', { name: 'Controls' }).waitFor()
  await click(page, 'back')
  assert.deepEqual(
    paths.filter((path) => /\.(jpg|webp)$/.test(path) && !path.startsWith('/menu/')),
    [],
  )
  assert.equal(
    paths.some((path) => /\/assets\/(scene|webgl|geometry)-/.test(path)),
    false,
  )
  console.log('Menu controls, copy, cover and guide fit eight viewport sizes without loading the circuit.')

  // Hold one essential dependency and lose an optional one. Menu settings
  // must remain usable and a cancelled launch must not spring back to life.
  const gate = Promise.withResolvers()
  const started = page.waitForRequest('**/sky.jpg')
  await page.route('**/sky.jpg', async (route) => {
    await gate.promise
    await route.continue()
  })
  await page.route('**/track-crew.webp', (route) => route.abort())
  const trees = Promise.withResolvers()
  await page.route('**/trees.webp', async (route) => {
    await trees.promise
    await route.continue()
  })
  await click(page, 'single')
  await started
  await click(page, 'laps-3')
  await click(page, 'practice')
  await page.locator('dialog[open]').waitFor()
  await page.keyboard.press('Escape')
  await page.locator('dialog').waitFor({ state: 'detached' })
  gate.resolve()
  await page.locator('#cover').waitFor({ state: 'detached' })
  assert.equal(await page.locator('#hud').count(), 0)
  assert.equal(await page.locator('[data-a="laps-3"].active').count(), 1)
  await click(page, 'practice')
  await page.locator('#speed').waitFor()
  assert.equal(paths.filter((p) => p === '/sky.jpg').length, 1)
  assert.ok(paths.includes('/trees.webp'))
  const delivered = page.waitForResponse('**/trees.webp')
  trees.resolve()
  assert.ok((await delivered).ok())
  await page.close()
  console.log('Cancelled launch stayed cancelled. Practice started with missing crew and slow trees.')

  const fallback = await create({ viewport: { width: 568, height: 320 } })
  await fallback.addInitScript(() => {
    const context = HTMLCanvasElement.prototype.getContext
    HTMLCanvasElement.prototype.getContext = function (type, ...args) {
      return type === 'webgl2' ? null : context.call(this, type, ...args)
    }
  })
  await fallback.goto(url())
  await click(fallback, 'briefing-next')
  await click(fallback, 'briefing-next')
  await click(fallback, 'briefing-finish')
  await home(fallback)
  await click(fallback, 'single')
  await click(fallback, 'go')
  const help = fallback.getByRole('dialog', { name: 'Gridline' })
  await help.getByText(/enable WebGL 2/).waitFor()
  await help.getByRole('link', { name: 'How to play' }).waitFor()
  await help.getByRole('button', { name: 'Retry' }).click()
  await fallback.locator('.home #sheet').waitFor()
  await home(fallback)
  await fallback.close()
  console.log('WebGL 2 failure kept the game description, guide and a working retry.')

  const guest = await create({ isMobile: true, hasTouch: true, viewport: { width: 390, height: 844 } })
  const sockets = []
  guest.on('websocket', (ws) => sockets.push(ws.url()))
  const failed = Promise.withResolvers()
  const road = guest.waitForRequest('**/asphalt.jpg')
  await guest.route('**/asphalt.jpg', async (route) => {
    await failed.promise
    await route.abort()
  })
  // Joining must be usable while the deliberately held image is pending.
  await guest.goto(url('?room=TEST0'), { waitUntil: 'domcontentloaded' })
  await guest.locator('#code').waitFor()
  assert.equal(await guest.locator('#code').inputValue(), 'TEST0')
  assert.equal(await guest.locator('meta[name="robots"]').getAttribute('content'), 'noindex')
  assert.equal(await guest.locator('script[type="application/ld+json"]').count(), 0)
  await guest.locator('[data-a="join"]').tap()
  await guest.getByRole('button', { name: 'Cancel' }).tap()
  await guest.locator('dialog').waitFor({ state: 'detached' })
  assert.equal(await guest.locator('#code').inputValue(), 'TEST0')
  assert.equal(await (await road).headerValue('referer'), url())
  failed.resolve()
  await guest
    .locator('#toast')
    .filter({ hasText: /Circuit unavailable/ })
    .waitFor()
  await guest.locator('[data-a="join"]').tap()
  await guest.getByRole('button', { name: 'Retry' }).waitFor()
  await guest.locator('dialog [data-pad-back]').tap()
  assert.equal(await guest.locator('#code').inputValue(), 'TEST0')
  await click(guest, 'back')
  // An in-app Back keeps the invitation's noindex head until navigation.
  assert.equal(await guest.locator('main h1').textContent(), 'Gridline')
  assert.ok(await guest.getByRole('link', { name: 'How to play' }).isVisible())
  assert.equal(await guest.locator('meta[name="robots"]').getAttribute('content'), 'noindex')
  const visit = guest.waitForRequest(url(guide))
  await guest.getByRole('link', { name: 'How to play' }).tap()
  assert.equal(await (await visit).headerValue('referer'), url())
  await guest.waitForURL(url(guide))
  await guest.goBack()
  await guest.waitForURL(url('?room=TEST0'))
  assert.deepEqual(sockets, [])
  assert.deepEqual(errors, [])
  console.log('Failed circuit load preserved the invitation and did not open a race socket.')
} finally {
  await browser.close()
}
