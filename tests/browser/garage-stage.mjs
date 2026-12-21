// Development-server regression checks. Observe the real UI and renderer only
// in this intercepted test page; the production build has no inspection hooks.
import { returningDriver } from '../support/returning-driver.mjs'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { chromium } from 'playwright'

const base = process.env.URL || 'http://localhost:5173'
const out = process.env.OUT || 'test-results/garage-stage'
fs.mkdirSync(out, { recursive: true })
const browser = await chromium.launch({
  channel: process.env.CHANNEL || 'chrome',
  args: ['--ignore-gpu-blocklist', '--enable-unsafe-swiftshader'],
})

async function review(mobile) {
  const name = mobile ? 'phone' : 'desk'
  const page = await browser.newPage({
    isMobile: mobile,
    hasTouch: mobile,
    viewport: mobile ? { width: 390, height: 844 } : { width: 1520, height: 850 },
  })
  page.setDefaultTimeout(20000)
  const errors = []
  let requests = 0,
    firstRequest,
    releaseFirst,
    firstRouteStarted
  const held = new Promise((resolve) => (releaseFirst = resolve))
  const started = new Promise((resolve) => (firstRouteStarted = resolve))
  page.on('pageerror', (error) => errors.push(error.message))
  page.on('console', (message) => {
    if (message.type() !== 'error') return
    // The first model request deliberately fails. No other error is expected.
    if (message.text() === 'Failed to load resource: net::ERR_FAILED') return
    errors.push(message.text())
  })
  await page.route('**/models/garage-bay.glb', async (route) => {
    requests++
    if (requests === 1) {
      firstRequest = route.request()
      firstRouteStarted()
      await held
      await route.abort('failed')
    } else await route.continue()
  })
  await page.route('**/src/scene/scene.js*', async (route) => {
    const response = await route.fetch()
    const original = await response.text()
    const source = original.replace(
      /return\s*\{\s*draw,?\s*}/,
      `
      const probe = window.garageProbe = {
        frames: 0, garageFrames: 0, inDraw: false, scene: '', failures: [], baseline: null,
      }
      const fail = (text) => {
        if (!probe.failures.includes(text)) probe.failures.push(text)
      }
      const snapshot = () => {
        const maps = {}
        player.traverse((object) => {
          const materials = Array.isArray(object.material) ? object.material : [object.material]
          for (const material of materials) {
            if (material?.isMeshStandardMaterial) maps[material.uuid] = material.envMap?.uuid || null
          }
        })
        return {
          position: player.position.toArray(), quaternion: player.quaternion.toArray(),
          scale: player.scale.toArray(), maps, childIndex: scene.children.indexOf(player),
        }
      }
      // Call the actual stage outside the animation callback. Its renderer
      // throws after binding another target, so finally must restore both the
      // car and GPU target without leaving an uncaught animation-loop error.
      probe.injectRenderFailure = () => {
        const sibling = new T.Group()
        scene.add(sibling)
        const before = snapshot()
        const order = scene.children.slice()
        const renderTarget = renderer.getRenderTarget()
        const failedTarget = new T.WebGLRenderTarget(4, 4)
        let reflection, caught = null
        player.traverse((object) => {
          const material = object.material
          if (material?.isMeshStandardMaterial && material.envMap) reflection = material.envMap
        })
        const error = new Error('Expected garage render failure')
        try {
          garage.render(player, camera, probe.lastInspection, canvas.clientWidth, canvas.clientHeight,
            { render() { renderer.setRenderTarget(failedTarget); throw error } }, 0, reflection)
        } catch (problem) {
          caught = problem
        }
        const after = snapshot()
        const result = {
          caught: caught === error,
          parent: player.parent === scene,
          childOrder: order.every((child, index) => scene.children[index] === child),
          state: JSON.stringify(before) === JSON.stringify(after),
          renderTarget: renderer.getRenderTarget() === renderTarget,
        }
        renderer.setRenderTarget(renderTarget)
        scene.remove(sibling)
        failedTarget.dispose()
        return result
      }
      const originalRender = renderer.render.bind(renderer)
      renderer.render = (rendered, camera, ...args) => {
        if (probe.inDraw && rendered.isScene) {
          probe.scene = rendered === scene ? 'circuit' : rendered.name
          if (rendered.name === 'Garage inspection bay') {
            probe.garageFrames++
            if (player.parent !== rendered) fail('Garage render did not contain the player')
            if (player.position.distanceTo(new T.Vector3(0, 0.006, 0)) > 1e-7)
              fail('Garage player was not at its floor contact position')
            if (player.quaternion.angleTo(new T.Quaternion()) > 1e-7)
              fail('Garage player retained the circuit rotation')
          }
        }
        return originalRender(rendered, camera, ...args)
      }
      return { draw: (options) => {
        if (options.inspection) probe.lastInspection = options.inspection
        probe.inDraw = true
        try { draw(options) } finally { probe.inDraw = false }
        probe.frames++
        if (player.parent !== scene) fail('Player parent was not restored to the circuit')
        const current = snapshot()
        if (!options.car && !options.inspection) probe.baseline = current
        if (options.inspection && probe.baseline) {
          if (current.childIndex !== probe.baseline.childIndex)
            fail('Inspection changed the circuit player child order')
          for (const key of ['position', 'quaternion', 'scale']) {
            if (current[key].some((value, i) => Math.abs(value - probe.baseline[key][i]) > 1e-7))
              fail('Inspection changed the circuit player ' + key)
          }
          for (const [material, map] of Object.entries(current.maps)) {
            if (map !== probe.baseline.maps[material]) fail('Inspection leaked its reflection map')
          }
        }
      } }
      `,
    )
    assert.notEqual(source, original, 'Could not instrument scene.js for this development test')
    await route.fulfill({ response, body: source })
  })
  const button = (action) => page.locator('[data-a="' + action + '"]').first()
  const press = (action) => (mobile ? button(action).tap() : button(action).click())
  const frames = async (count = 3) => {
    const before = await page.evaluate(() => window.garageProbe.frames)
    await page.waitForFunction((frame) => window.garageProbe.frames >= frame, before + count)
  }
  const checkScene = async (scene) => {
    await page.waitForFunction((expected) => window.garageProbe.scene === expected, scene)
    assert.deepEqual(await page.evaluate(() => window.garageProbe.failures), [])
  }
  try {
    await returningDriver(page)
    await page.goto(base)
    await button('garage').waitFor()
    await page.locator('#world').click({ position: { x: 12, y: 12 } })
    await page.waitForFunction(() => window.garageProbe?.frames > 0)
    await frames()
    await checkScene('circuit')
    assert.equal(requests, 0, 'Home fetched an inspection-only model')
    await press('garage')
    await frames()
    assert.equal(requests, 0, 'Setup fetched an inspection-only model')

    await press('inspect')
    let routeTimeout
    try {
      await Promise.race([
        started,
        new Promise((_, reject) => {
          routeTimeout = setTimeout(() => reject(new Error('Garage model was not requested')), 20000)
        }),
      ])
    } finally {
      clearTimeout(routeTimeout)
    }
    assert.equal(requests, 1)
    await frames()
    await checkScene('circuit')
    await press('view-Nose')
    assert.equal(await button('view-Nose').getAttribute('aria-pressed'), 'true')
    await frames()
    await checkScene('circuit')

    const failed = page.waitForEvent('requestfailed', {
      predicate: (request) => request === firstRequest,
    })
    releaseFirst()
    await failed
    await frames(5)
    assert.equal(requests, 1, 'A failed model retried on every frame')
    await checkScene('circuit')
    await page.screenshot({ path: out + '/' + name + '-fallback.jpg', quality: 92 })

    await press('back')
    await frames()
    await press('inspect')
    await checkScene('Garage inspection bay')
    assert.equal(requests, 2, 'Re-entering inspection did not retry the failed model')
    assert.deepEqual(await page.evaluate(() => window.garageProbe.injectRenderFailure()), {
      caught: true,
      parent: true,
      childOrder: true,
      state: true,
      renderTarget: true,
    })
    await frames()
    await checkScene('Garage inspection bay')
    await press('team-next')
    await frames(3)
    await checkScene('Garage inspection bay')
    assert.equal(requests, 2, 'Changing teams downloaded another garage')
    await page.screenshot({ path: out + '/' + name + '-garage.jpg', quality: 95 })

    await press('back')
    await frames()
    await checkScene('circuit')
    await press('inspect')
    await checkScene('Garage inspection bay')
    assert.equal(requests, 2, 'Re-entering a loaded garage downloaded it again')
    await press('back')
    await press('save')
    await frames()
    await checkScene('circuit')
    await press('single')
    await press('practice')
    await page.locator('#speed').waitFor()
    await frames()
    await checkScene('circuit')
    assert.equal(await page.locator('.inspect-view').count(), 0)
    await page.screenshot({ path: out + '/' + name + '-cockpit.jpg', quality: 92 })
    assert.ok(await page.evaluate(() => window.garageProbe.garageFrames > 0))
    assert.deepEqual(errors, [])
    console.log(name, 'lazy load, delayed/failed fallback, retry, reuse and circuit restoration passed')
  } finally {
    releaseFirst()
    await page.close()
  }
}

try {
  await review(false)
  await review(true)
} finally {
  await browser.close()
}
