import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three'
import { orderScenery, viewSize } from '../../src/scene/optics.js'
import { frameStats } from '../support/frame-timing.mjs'

test('Repeated draws reuse the drawing buffer, even across a capped DPR change', () => {
  const calls = []
  const resize = viewSize({ setDrawingBufferSize: (...args) => calls.push(args) }, true)
  assert.ok(resize(844, 390, 2))
  for (let i = 0; i < 180; i++) assert.equal(resize(844, 390, 2), false)
  assert.equal(resize(844, 390, 3), false)
  assert.ok(resize(390, 844, 3))
  assert.ok(resize(390, 844, 1))
  const cap = Math.sqrt(1.25e6 / (844 * 390))
  assert.deepEqual(calls, [
    [844, 390, cap],
    [390, 844, cap],
    [390, 844, 1],
  ])
})

test('The desktop viewport follows device density without exceeding its original pixel budget', () => {
  const scales = []
  const resize = viewSize({ setDrawingBufferSize: (w, h, scale) => scales.push(scale) }, false)
  resize(1024, 600, 1)
  resize(1024, 600, 3)
  resize(1920, 1080, 2)
  assert.deepEqual(scales, [1, 1.8, Math.sqrt(2.6e6 / (1920 * 1080))])
})

test('Performance scales the driving buffer at the current layout and restores full quality on a cut', () => {
  for (const [w, h, dpr, mobile, fast] of [
    [1920, 1080, 1, false, [1280, 720]],
    [1280, 720, 1, false, [960, 540]],
    [844, 390, 2, true, [1233, 570]],
    [390, 844, 3, true, [570, 1233]],
  ]) {
    const sizes = []
    const resize = viewSize(
      {
        setDrawingBufferSize: (width, height, scale) =>
          sizes.push([Math.floor(width * scale), Math.floor(height * scale)]),
      },
      mobile,
    )
    assert.ok(resize(w, h, dpr))
    assert.ok(resize(w, h, dpr, true))
    assert.equal(resize(w, h, dpr, true), false)
    assert.ok(resize(w, h, dpr, false))
    assert.equal(sizes.length, 3)
    assert.deepEqual(sizes[1], fast)
    assert.deepEqual(sizes[0], sizes[2])
  }
})

test('Opaque scenery follows the cars, the sky draws last and transparent ordering stays intact', () => {
  const scene = new T.Scene()
  const sky = new T.Mesh(),
    road = new T.Mesh(),
    fence = new T.Mesh()
  fence.material.transparent = true
  fence.renderOrder = 3
  scene.add(sky, road, fence, new T.HemisphereLight())
  orderScenery(scene, sky)
  const car = new T.Mesh()
  scene.add(car)
  assert.ok(car.renderOrder < road.renderOrder)
  assert.ok(road.renderOrder < sky.renderOrder)
  assert.equal(fence.renderOrder, 3)
  assert.equal(scene.children.length, 5)
})

test('Frame summaries retain stalls and count the complete frame, including mirror passes', () => {
  const samples = Array.from({ length: 20 }, (_, i) => ({
    intervalMs: i === 8 ? 80 : i + 2,
    submitMs: i + 1,
    calls: i % 2 ? 120 : 230,
    triangles: i % 2 ? 50000 : 97000,
  }))
  const stats = frameStats(samples)
  assert.deepEqual(stats.intervalMs, { median: 12.5, p95: 21 })
  assert.equal(stats.over20ms, 2)
  assert.equal(stats.over30HzBudget, 1)
  assert.equal(stats.meanCalls, 175)
  assert.equal(stats.meanTriangles, 73500)
  assert.equal(stats.gpuMs, null)
  for (const s of samples) s.gpuMs = 2
  assert.deepEqual(frameStats(samples).gpuMs, { median: 2, p95: 2 })
  samples[0].gpuMs = 0
  assert.equal(frameStats(samples).gpuMs, null)
})
