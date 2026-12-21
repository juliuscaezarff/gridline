// Public UI only, so this also runs against the bundled Railway release.
import { returningDriver } from '../support/returning-driver.mjs'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { chromium } from 'playwright'
import { drivers } from '../../src/race/roster.js'
import { angles } from '../../src/scene/showroom.js'
const out = process.env.OUT || 'test-results/inspection'
fs.mkdirSync(out, { recursive: true })
const browser = await chromium.launch({
  channel: process.env.CHANNEL || 'chrome',
  args: ['--ignore-gpu-blocklist', '--enable-unsafe-swiftshader'],
})
const problems = []
async function review(mobile) {
  const name = mobile ? 'phone' : 'desk'
  const page = await browser.newPage({
    isMobile: mobile,
    hasTouch: mobile,
    viewport: mobile ? { width: 390, height: 844 } : { width: 1520, height: 850 },
  })
  page.on('pageerror', (e) => problems.push(e.message))
  page.on('console', (m) => {
    if (m.type() === 'error') problems.push(m.text().slice(0, 155))
  })
  page.setDefaultTimeout(12500)
  const button = (a) => page.locator('[data-a="' + a + '"]').first()
  const press = (a) => (mobile ? button(a).tap() : button(a).click())
  const capture = async (k, wait = 475) => {
    await page.waitForTimeout(wait)
    return page.screenshot({ path: out + '/' + name + '-' + k + '.jpg', quality: 95 })
  }
  await returningDriver(page)
  await page.goto(process.env.URL || 'http://localhost:5173')
  await button('garage').waitFor()
  await page.evaluate(() => document.fonts.ready)
  await capture('home', 180)
  await press('garage')
  await capture('garage', 180)
  await press('inspect')
  for (const angle of angles) {
    await press('view-' + angle)
    assert.equal(await button('view-' + angle).getAttribute('aria-pressed'), 'true')
    await capture(angle)
  }
  await press('reframe')
  await capture('reset')
  const centre = () =>
    page.screenshot({
      clip: mobile
        ? { x: 26, y: 280, width: 338, height: 270 }
        : { x: 190, y: 180, width: 1140, height: 520 },
    })
  const still = await centre()
  if (mobile) {
    // Returning to a parked car must keep pinch gestures in the inspector.
    await page.evaluate(() => {
      window.dispatchEvent(new Event('blur'))
      window.dispatchEvent(new Event('focus'))
    })
    assert.equal(await page.locator('#world').evaluate((el) => getComputedStyle(el).touchAction), 'none')
    assert.match(await page.locator('#world').getAttribute('aria-label'), /Pinch/)
    const input = await page.context().newCDPSession(page)
    const touch = (type, separation) =>
      input.send('Input.dispatchTouchEvent', {
        type,
        touchPoints: separation
          ? [
              { id: 1, x: 195 - separation, y: 407 },
              { id: 2, x: 195 + separation, y: 407 },
            ]
          : [],
      })
    await touch('touchStart', 65)
    await touch('touchMove', 102)
    await touch('touchEnd', 0)
  } else {
    await page.mouse.move(765, 435)
    await page.mouse.wheel(0, -194)
  }
  await capture('closer', 180)
  assert.ok(!still.equals(await centre()), 'Zoom did not move the camera')
  await press('zoomout')
  await press('zoomin')
  await press('reframe')
  if (mobile) await page.setViewportSize({ width: 844, height: 390 })
  const { width, height } = page.viewportSize()
  await page.waitForTimeout(435)
  await page.mouse.move(width * 0.63, height * 0.42)
  await page.mouse.down()
  await page.mouse.move(width * 0.48, height * 0.63, { steps: 5 })
  await page.mouse.up()
  await capture('orbit', 135)
  for (let i = 0; i < drivers.length; i += 2) {
    const text = await page.locator('.car-selection').innerText()
    assert.ok(text.toLowerCase().includes(drivers[i].team.toLowerCase()))
    if (i === 6 || i === 20) await capture('select' + i, 130)
    await press('team-next')
  }
  await press('team-next')
  if (mobile) await press('back')
  else {
    await page.waitForTimeout(150)
    const beforeKey = await centre()
    await page.keyboard.press('ArrowLeft')
    await page.waitForTimeout(130)
    assert.ok(!beforeKey.equals(await centre()), 'Arrow key did not rotate the car')
    await page.keyboard.press('Escape')
  }
  assert.match(await page.locator('#sheet').innerText(), /Mercedes/i)
  await press('save')
  assert.match(await page.locator('.driver').innerText(), /Mercedes/i)
  await press('single')
  await press('garage')
  await press('inspect')
  await press('view-Side')
  await press('team-next')
  await press('back')
  await press('back')
  assert.match(await page.locator('.driver').innerText(), /Mercedes/i)
  await press('practice')
  await page.locator('#speed').waitFor()
  assert.equal(await page.locator('.inspect-view').count(), 0)
  await capture('seat', 350)
  await page.close()
  console.log(name, 'all teams, all inspection angles, zoom, return, confirm, cancel and practice passed')
}
try {
  await review(false)
  await review(true)
  assert.deepEqual(problems, [])
} finally {
  await browser.close()
}
