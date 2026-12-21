import assert from 'node:assert/strict'
import { chromium } from 'playwright'

const browser = await chromium.launch({
  channel: process.env.CHANNEL || 'chrome',
  args: ['--ignore-gpu-blocklist', '--enable-unsafe-swiftshader'],
})
try {
  const page = await browser.newPage({ viewport: { width: 800, height: 600 } })
  const errors = []
  page.on('pageerror', (error) => errors.push(error.message))
  page.on('console', (message) => {
    if (message.type() === 'error' || /GL_INVALID/.test(message.text())) console.log(message.text())
  })
  await page.route('**/__circuit-switch', (route) =>
    route.fulfill({ contentType: 'text/html', body: '<!doctype html><title>Circuit switch test</title>' }),
  )
  await page.goto((process.env.URL || 'http://localhost:5173') + '/__circuit-switch')
  const result = await page.evaluate(async () => {
    const { makeScene } = await import('/src/scene/scene.js')
    const { defaultCircuit } = await import('/src/circuits/registry.js')
    const canvas = document.createElement('canvas')
    canvas.style.cssText = 'width:640px;height:360px;display:block'
    document.body.append(canvas)
    const draw = { driver: 0, time: 0, dt: 0 }
    const first = await makeScene(canvas, defaultCircuit)
    first.draw(draw)
    const gl = canvas.getContext('webgl2')
    const before = gl.getError()
    first.dispose()
    const afterDispose = gl.getError()
    const second = await makeScene(canvas, defaultCircuit)
    const afterCreate = gl.getError()
    second.draw(draw)
    const error = gl.getError()
    second.dispose()
    canvas.remove()
    return { before, afterDispose, afterCreate, error }
  })
  assert.deepEqual(
    result,
    { before: 0, afterDispose: 0, afterCreate: 0, error: 0 },
    'WebGL stays usable after disposing and rebuilding the scene',
  )
  assert.deepEqual(errors, [])
  console.log('Circuit scene can be disposed and rebuilt on the same canvas')
} finally {
  await browser.close()
}
