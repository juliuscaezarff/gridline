// Drive the local or deployed game using its visible cues. No simulation
// state is injected. The same exercise uses physical keys or touch targets.
import { returningDriver } from '../support/returning-driver.mjs'
import { chromium } from 'playwright'
import assert from 'node:assert/strict'
const browser = await chromium.launch({
  channel: process.env.CHANNEL || 'chrome',
  args: ['--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--disable-renderer-backgrounding'],
})
try {
  for (const touch of process.env.TOUCH ? [true] : [false, true]) {
    const page = await browser.newPage({
      viewport: touch ? { width: 640, height: 360 } : { width: 1380, height: 788 },
      isMobile: touch,
      hasTouch: touch,
      deviceScaleFactor: touch ? 2 : 1,
    })
    page.setDefaultTimeout(40000)
    const faults = []
    page.on('pageerror', (e) => faults.push(e.message))
    const capture = async (name) => {
      if (process.env.CAPTURE)
        await page.screenshot({
          path: 'test-results/box/' + (touch ? 'phone' : 'desktop') + '-' + name + '.jpg',
          quality: 94,
        })
    }
    // Read the actual LCD text without touching the simulation. Each
    // sample must agree with the countdown visible above the cockpit.
    await page.addInitScript(() => {
      const fillText = CanvasRenderingContext2D.prototype.fillText
      CanvasRenderingContext2D.prototype.fillText = function (value, ...args) {
        if (this.canvas.width === 512 && this.canvas.height === 288 && args[0] === 76 && args[1] === 166)
          window.stopClock = String(value)
        fillText.call(this, value, ...args)
      }
    })
    await returningDriver(page)
    await page.goto(process.env.URL || 'http://localhost:5173')
    const click = (name) =>
      page
        .locator('[data-a="' + name + '"]')
        .first()
        .click()
    if (touch) {
      await click('garage')
      await click('team-next')
      await click('save')
    }
    const cue = page.locator('#routecue')
    const wait = (hasText) => cue.filter({ hasText }).waitFor()
    const speed = async () => Number(await page.locator('#speed').textContent())
    async function checkClock() {
      const [wheel, hud] = await cue.evaluate((el) => [window.stopClock, el.querySelector('b').textContent])
      assert.match(wheel, /^\d\.\d{2}$/)
      assert.equal(hud, wheel + ' s')
      return Number(wheel)
    }
    async function checkCue() {
      assert.ok(
        await cue.evaluate((el) => {
          const rect = el.getBoundingClientRect()
          return (
            rect.x >= 0 &&
            rect.right <= innerWidth &&
            rect.bottom <= innerHeight &&
            el.scrollWidth <= el.clientWidth + 1
          )
        }),
        await cue.textContent(),
      )
    }
    const cdp = await page.context().newCDPSession(page)
    const points = new Map()
    const keys = { gas: 'w', right: 'd', brake: 's' }
    const press = async (name, down) => {
      if (!touch) return page.keyboard[down ? 'down' : 'up'](keys[name])
      if (down) {
        const r = await page.locator('[data-key="' + name + '"]').boundingBox()
        points.set(name, {
          x: r.x + r.width / 2,
          y: r.y + r.height / 2,
          id: Object.keys(keys).indexOf(name) + 1,
        })
      }
      // End only the lifted contact. Releasing the remaining points here
      // would also let go of the accelerator before the handover.
      await cdp.send('Input.dispatchTouchEvent', {
        type: down ? 'touchStart' : 'touchEnd',
        touchPoints: down ? [...points.values()] : [points.get(name)],
      })
      if (!down) points.delete(name)
      assert.equal(await page.locator('[data-key].pressed').count(), points.size)
    }
    for (const [difficulty, manual] of [
      ['beginner', false],
      ['intermediate', false],
      ['hard', false],
      ['hard', true],
    ]) {
      if (manual) {
        await click('garage')
        await click('transmission-manual')
        await click('save')
      }
      await click('single')
      await click('difficulty-' + difficulty)
      if (difficulty === 'hard') await capture('menu')
      await click('pit-drill')
      await wait(/Auto pit.*65 m.*80 km\/h/)
      assert.match(await page.locator('#faults').textContent(), /Left front wing lost/)
      assert.equal(await page.locator('#gearbox').textContent(), manual ? 'MAN' : 'AUTO')
      assert.ok(await page.locator('[data-a="reset"]').isDisabled())
      await checkCue()
      if (!manual) await capture('start')
      // Leave Automatic untouched. In Hard Manual hold both pedals and
      // steer against the path, including the stationary part of the stop.
      if (manual) {
        await press('gas', true)
        await press('right', true)
        await press('brake', true)
      }
      await wait(/Auto stop/)
      if (!manual) await capture('approach')
      await wait(/Hold.*Tyres \+ front wing/)
      const start = performance.now()
      assert.equal(await speed(), 0)
      await checkCue()
      await page.waitForTimeout(730)
      const first = await checkClock()
      if (!manual) await capture('wheels')
      if (manual) {
        await page.keyboard.press('r')
        await page.keyboard.press('e')
      }
      await page.waitForTimeout(3000)
      assert.match(await cue.textContent(), /Hold/)
      assert.ok((await checkClock()) < first)
      assert.equal(await speed(), 0)
      if (!manual) await capture('wing')
      await wait(/Auto · Go/)
      const service = (performance.now() - start) / 1000
      assert.ok(service > 6.8 && service < 12, service)
      if (!manual) await capture('go')
      assert.equal(await page.locator('#faults').textContent(), '')
      if (manual) {
        await press('brake', false)
        await press('right', false)
        if (touch) await page.locator('[data-key="gas"].pressed').waitFor()
      }
      await wait(/Auto exit/)
      await page.waitForFunction(() => Number(document.querySelector('#speed').textContent) >= 79)
      assert.ok((await speed()) <= 80)
      await wait(/Take over in/)
      await checkCue()
      assert.doesNotMatch(
        await page.locator('#hud').textContent(),
        /box missed|full stop|under 30|speeding|repairs|shift up/i,
      )
      if (!manual) await capture('ready')
      await wait(/You drive.*Steer \+ use pedals/)
      await checkCue()
      assert.ok(await page.locator('[data-a="reset"]').isEnabled())
      assert.equal(await page.locator('#gear').textContent(), '1')
      if (!manual) await capture('handover')
      if (manual) {
        await page.waitForFunction(() => Number(document.querySelector('#speed').textContent) > 83)
        await press('gas', false)
        if (touch) await page.locator('[data-key="upshift"]').tap()
        else await page.keyboard.press('e')
        await page.waitForFunction(() => document.querySelector('#gear').textContent === '2')
      } else if (difficulty === 'hard') {
        assert.ok(await page.locator('#paddles').isHidden())
        await press('gas', true)
        await page.waitForFunction(() => document.querySelector('#gear').textContent === '2')
        await press('gas', false)
      }
      await click('pause')
      await click('restart')
      await wait(/Auto pit.*65 m/)
      assert.equal(await page.locator('#gearbox').textContent(), manual ? 'MAN' : 'AUTO')
      assert.match(await page.locator('#faults').textContent(), /Left front wing lost/)
      await wait(/Hold.*Tyres \+ front wing/)
      assert.equal(await speed(), 0)
      await click('pause')
      await click('exit')
      await page.locator('[data-a="single"]').waitFor()
      assert.deepEqual(faults, [])
      console.log(
        touch ? 'Touch' : 'Keyboard',
        difficulty,
        manual ? 'Manual' : 'Automatic',
        'automatic stop, exit, handover and restart passed. Observed service',
        service,
        's',
      )
    }
    await page.close()
  }
} finally {
  await browser.close()
}
