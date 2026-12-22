// Run against a local development server. Check both the real GLB and the
// procedural fallback when the download is unavailable.
import assert from 'node:assert/strict'
import { chromium } from 'playwright'

const base = process.env.URL || 'http://localhost:5173'
const browser = await chromium.launch({
  channel: process.env.CHANNEL || 'chrome',
  args: ['--enable-unsafe-swiftshader'],
})
try {
  for (const unavailable of [false, true]) {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 } })
    await page.route('**/__steering-wheel-test', (route) =>
      route.fulfill({ contentType: 'text/html', body: '<!doctype html><title>Steering wheel</title>' }),
    )
    if (unavailable) await page.route('**/models/f1_steering_wheel_w11.glb', (route) => route.abort())
    await page.goto(base + '/__steering-wheel-test')
    await page.evaluate(async () => {
      const { createCar } = await import('/src/car/car.js')
      const { makeCar } = await import('/src/sim/sim.js')
      window.testCar = createCar('#00a19b', 63)
      window.testState = Object.assign(makeCar(0), { start: 'away', driver: 0, v: 42, lap: 2 })
      window.testCar.userData.setCockpit(true, 1)
    })
    if (!unavailable) {
      await page.waitForFunction(() => window.testCar.getObjectByName('Imported steering wheel'))
      const result = await page.evaluate(() => {
        const wheel = window.testCar.getObjectByName('Imported steering wheel')
        const rig = wheel.parent
        const before = rig.quaternion.clone()
        window.testState.steer = 0.515
        window.testCar.userData.update(window.testState, 1 / 60)
        const right = before.angleTo(rig.quaternion)
        window.testState.steer = -0.515
        window.testCar.userData.update(window.testState, 1 / 60)
        const left = before.angleTo(rig.quaternion)
        return {
          originalVisible: window.testCar.getObjectByName('steering').visible,
          mountedAboveCockpit: rig.position.y >= 0.62 && rig.position.z > -0.32,
          turnsBothWays: right > 0.7 && left > 0.7,
          withinVisualLimit: right < 1.15 && left < 1.15,
          dashboardVisible: window.testCar.getObjectByName('Steering display').visible,
        }
      })
      assert.deepEqual(result, {
        originalVisible: false,
        mountedAboveCockpit: true,
        turnsBothWays: true,
        withinVisualLimit: true,
        dashboardVisible: true,
      })
    } else {
      await page.waitForTimeout(500)
      assert.equal(await page.evaluate(() => window.testCar.getObjectByName('steering').visible), true)
    }
    await page.evaluate(() => window.testCar.userData.dispose())
    await page.close()
  }
  console.log('Imported steering, dashboard and fallback passed')
} finally {
  await browser.close()
}
