// Run against the local production server after npm run build. Observe the actual
// WebSocket traffic, without replacing the link, clock, simulation or renderer.
import assert from 'node:assert/strict'
import { once, EventEmitter } from 'node:events'
import { mkdir } from 'node:fs/promises'
import { chromium } from 'playwright'

const base = new URL(process.env.URL || 'http://127.0.0.1:5173')
assert.ok(['localhost', '127.0.0.1', '[::1]'].includes(base.hostname))
const out = 'test-results/trackday-race'
await mkdir(out, { recursive: true })
const browser = await chromium.launch({
  channel: process.env.CHANNEL || 'chrome',
  args: process.env.MESA
    ? [
        '--ignore-gpu-blocklist',
        '--use-gl=angle',
        '--use-angle=gl',
        '--disable-vulkan',
        '--ozone-platform=x11',
      ]
    : ['--ignore-gpu-blocklist', '--enable-unsafe-swiftshader'],
})
const errors = []
async function driver(name, car, code) {
  const page = await browser.newPage({
    viewport: { width: 900, height: 540 },
    hasTouch: true,
    deviceScaleFactor: Number(process.env.ROAD_SCALE || 1),
  })
  page.setDefaultTimeout(45000)
  const frames = []
  const events = new EventEmitter()
  async function snapshot(check) {
    const signal = AbortSignal.timeout(45000)
    while (!frames.some(check)) await once(events, 'frame', { signal })
  }
  const models = new Set()
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => {
    if (m.type() === 'error' || /GL_INVALID|Road car unavailable/.test(m.text())) errors.push(m.text())
  })
  page.on('response', (res) => {
    const path = new URL(res.url()).pathname
    if (path.startsWith('/api/') || res.status() >= 400) errors.push(path)
    if (path.startsWith('/models/trackday/') && res.status() === 200) models.add(path)
  })
  page.on('websocket', (socket) => {
    if (new URL(socket.url()).pathname !== '/trackday/race') errors.push(socket.url())
    socket.on('framereceived', ({ payload }) => {
      const message = JSON.parse(payload)
      if (message.type === 'race') {
        frames.push(message)
        events.emit('frame')
      }
    })
  })
  const click = (key) => page.locator('[data-do="' + key + '"]').click()
  const capture = (label) => page.screenshot({ path: out + '/' + label + '.png' })
  await page.goto(new URL('/trackday' + (code ? '?room=' + code : ''), base).href)
  await page.locator('script[src^="/assets/trackday-"]').waitFor({ state: 'attached' })
  assert.equal(await page.inputValue('#code'), code || '')
  await page.locator('[data-do="pick"][data-value="' + car + '"]').click()
  await page.fill('#name', name)
  await page.locator('#name').blur()
  await page.waitForFunction(
    (id) => performance.getEntriesByName(location.origin + '/models/trackday/' + id + '.glb').length,
    car,
  )
  await capture(car + '-garage')
  await click(code ? 'join' : 'create')
  await page.locator('.copy').waitFor()
  console.log(name, car, 'joined')
  return { page, frames, click, capture, models, snapshot }
}

try {
  const host = await driver('Pilot', 'i20')
  const code = await host.page.textContent('.copy strong')
  assert.match(code, /^[A-Z0-9]{5}$/)
  const guest = await driver('Racer', 'venue', code)
  await host.page.locator('.grid .row').nth(1).waitFor()
  assert.match(await guest.page.innerText('.waiting'), /1 lap · Intermediate/i)
  await host.click('start')
  await Promise.all(
    [host, guest].map(async ({ page }) => {
      await page.waitForFunction(() => document.querySelector('#gear')?.textContent === '1')
      await page.keyboard.down('w')
      await page.waitForFunction(() => Number(document.querySelector('#speed')?.textContent) >= 12)
      await page.keyboard.up('w')
    }),
  )
  console.log('Both drivers moved')
  await host.capture('cabin')
  await host.page.keyboard.press('h')
  await host.page.keyboard.press('c')
  await host.page.locator('[data-do="lights"][aria-pressed=true]').waitFor()
  await host.page.locator('[data-do="camera"][aria-pressed=true]').waitFor()
  await Promise.all([host, guest].map((driver) => driver.snapshot((s) => s.cars[0].headlights)))
  await host.capture('chase')
  for (const { page, models, frames } of [host, guest]) {
    const [grid] = frames
    assert.deepEqual(
      grid.cars.map((c) => [c.name, c.carId]),
      [
        ['Pilot', 'i20'],
        ['Racer', 'venue'],
      ],
    )
    assert.notEqual(grid.cars[0].id, grid.cars[1].id)
    assert.equal(grid.difficulty, 'intermediate')
    assert.ok(grid.cars.every((car) => car.start === 'away' && !car.manual && !car.bot))
    assert.ok(frames.every((s) => s.tick > 0 || s.cars.every((car) => car.v === 0)))
    const rival = page === host.page ? '2 · Racer' : '1 · Pilot'
    assert.equal(await page.getAttribute('#dots g', 'aria-label'), rival)
    assert.equal(await page.locator('#standings .timing-row').count(), 2)
    assert.ok(await page.isVisible('#map'))
    assert.match(await page.getAttribute('#self', 'transform'), /translate/)
    assert.match(await page.getAttribute('#stations g', 'transform'), /translate/)
    assert.equal(grid.tick, -180)
    assert.ok(frames.some((s) => s.tick === 0))
    assert.ok(frames.every((s, i) => s.frame === i * 3 && s.tick === s.frame - 180))
    for (const [i, car] of grid.cars.entries()) {
      assert.ok(models.has('/models/trackday/' + car.carId + '.glb'))
      assert.ok(
        frames.some(
          (s) => s.cars[i].throttle > 0 && s.cars[i].v > 0 && s.cars[i].s > car.s && s.cars[i].rpm > 850,
        ),
      )
    }
    assert.ok(
      await page.evaluate(() => Object.keys(localStorage).every((key) => key.startsWith('trackday-'))),
    )
  }
  const common = Math.min(host.frames.length, guest.frames.length)
  assert.deepEqual(host.frames.slice(0, common), guest.frames.slice(0, common))
  console.log(
    common,
    'matching snapshots',
    host.frames[common - 1].cars.map(({ carId, s, v }) => ({ carId, s, v })),
  )
  await guest.page.close()
  await host.snapshot((s) => s.cars[1].dnf && !s.done)
  await host.page.keyboard.press('Escape')
  assert.match(await host.page.innerText('.lap-ranking'), /public GP driver name/)
  assert.equal(await host.page.getAttribute('[data-do="line"]', 'aria-pressed'), 'true')
  await host.click('leave')
  await host.page.locator('#name').waitFor()
  await host.click('practice')
  await host.page.waitForFunction(() => document.querySelector('#place')?.textContent === 'Practice')
  await host.page.keyboard.down('w')
  await host.page.waitForFunction(() => Number(document.querySelector('#speed')?.textContent) > 0)
  await host.page.keyboard.up('w')
  assert.ok(await host.page.isVisible('#map'))
  await host.page.keyboard.press('r')
  await host.page.waitForFunction(() => document.querySelector('#validity')?.textContent === 'Invalid lap')
  await host.page.keyboard.press('Escape')
  assert.match(await host.page.innerText('.lap-ranking'), /This lap is invalid/)
  assert.deepEqual(errors, [])
  console.log('Departure and solo practice passed')
} finally {
  if (errors.length) console.log(errors)
  await browser.close()
}
